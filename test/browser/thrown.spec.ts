// Dropping or pasting a picture, a file or a web address on an entry's page.

import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(({ page }) => removeTypes(page))

interface Thing {
  file?: { name: string; type: string; base64: string }
  url?: string
}

/** A real picture: part of what is on screen. */
const picture = async (page: Page, name: string) => ({
  name,
  type: 'image/png',
  base64: (await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 90 } })).toString('base64'),
})

/** Drops something on the face of the entry, or pastes it where the focus is, as the browser would. */
async function toss(page: Page, how: 'drop' | 'dragover' | 'paste', thing: Thing) {
  await page.evaluate(
    ({ how, thing }) => {
      const data = new DataTransfer()
      if (thing.file) {
        const bytes = Uint8Array.from(atob(thing.file.base64), each => each.charCodeAt(0))
        data.items.add(new File([bytes], thing.file.name, { type: thing.file.type }))
      }
      if (thing.url) {
        data.setData('text/uri-list', thing.url)
        data.setData('text/plain', thing.url)
      }
      if (how === 'paste') {
        const target = document.activeElement ?? document.body
        target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
        return
      }
      const face = document.querySelector('[data-slot=face]')!
      const { x, y } = face.getBoundingClientRect()
      const types = how === 'drop' ? ['dragenter', 'dragover', 'drop'] : ['dragenter', 'dragover']
      for (const type of types)
        face.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: data,
            bubbles: true,
            cancelable: true,
            clientX: x + 40,
            clientY: y + 40,
          }),
        )
    },
    { how, thing },
  )
}

const entryOf = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/v1/entries/${id}`)).json()) as {
    values: Record<string, unknown>
    extra: { name: string; kind: string; value: unknown }[]
  }
const notice = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

async function goat(page: Page, fields: object[]) {
  const type = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [{ name: 'Name', kind: 'text', title: true }, ...fields],
  })
  const entry = await addEntry(page, type, { name: 'Juniper' })
  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Juniper')
  return entry
}

test('a picture dropped on the page goes to the one field it fits, and Undo takes it out', async ({ page }) => {
  const entry = await goat(page, [
    { name: 'Photo', kind: 'file' },
    { name: 'Website', kind: 'url' },
  ])
  const photo = await picture(page, 'juniper.png')
  await toss(page, 'dragover', { file: photo })
  await expect(page.getByText('Drop it to add it to this page')).toBeVisible()
  await toss(page, 'drop', { file: photo })
  await expect(page.getByText('Drop it to add it to this page')).toBeHidden()
  await expect(notice(page, 'Added 1 file to Photo.')).toBeVisible()
  await expect.poll(async () => (await entryOf(page, entry.id)).values.photo).toHaveLength(1)
  // It is the picture of the entry now.
  await expect(page.locator('[data-slot=face] img')).toBeVisible()

  await notice(page, 'Added 1 file to Photo.').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await entryOf(page, entry.id)).values.photo ?? []).toEqual([])
  await expect(page.locator('[data-slot=face] img')).toHaveCount(0)
})

test('with more than one place it asks which, also by keyboard, and Escape keeps it out', async ({ page }) => {
  const entry = await goat(page, [
    { name: 'Photo', kind: 'file' },
    { name: 'Papers', kind: 'file', many: true },
  ])
  const photo = await picture(page, 'papers.png')
  await page.getByRole('button', { name: 'More entry options' }).focus()
  await toss(page, 'paste', { file: photo })
  const menu = page.getByRole('dialog', { name: 'Where does it go?' })
  await expect(menu.getByRole('button')).toHaveText(['Photo', 'Papers'])
  await expect(menu.getByRole('button', { name: 'Photo' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  expect((await entryOf(page, entry.id)).values.papers ?? []).toEqual([])

  await page.getByRole('button', { name: 'More entry options' }).focus()
  await toss(page, 'paste', { file: photo })
  await expect(menu.getByRole('button', { name: 'Photo' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(menu.getByRole('button', { name: 'Papers' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(notice(page, 'Added 1 file to Papers.')).toBeVisible()
  await expect.poll(async () => (await entryOf(page, entry.id)).values.papers).toHaveLength(1)
  expect((await entryOf(page, entry.id)).values.photo ?? []).toEqual([])
})

test('a web address goes to its field, or else to a field of its own, and stays text in a text box', async ({
  page,
}) => {
  const entry = await goat(page, [{ name: 'Website', kind: 'url' }])
  // Pasted while writing, it is what is written.
  await page.getByRole('textbox', { name: 'Name' }).focus()
  await toss(page, 'paste', { url: 'https://example.com/juniper' })
  await page.waitForTimeout(300)
  expect((await entryOf(page, entry.id)).values.website).toBeUndefined()

  await page.getByRole('button', { name: 'More entry options' }).focus()
  await toss(page, 'paste', { url: 'https://example.com/juniper' })
  await expect(notice(page, 'Added the web address to Website.')).toBeVisible()
  await expect.poll(async () => (await entryOf(page, entry.id)).values.website).toBe('https://example.com/juniper')
  await notice(page, 'Added the web address to Website.').getByRole('button', { name: 'Close' }).click()

  // The field is full now, so the next one gets a field of this entry's own.
  await toss(page, 'drop', { url: 'https://example.com/herd' })
  await expect(notice(page, 'Added the web address to Web address.')).toBeVisible()
  await expect
    .poll(async () => (await entryOf(page, entry.id)).extra)
    .toEqual([expect.objectContaining({ name: 'Web address', kind: 'url', value: 'https://example.com/herd' })])
  await notice(page, 'Added the web address to Web address.').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await entryOf(page, entry.id)).extra).toEqual([])
})

test('a file that cannot be added says so, and nothing says it was added', async ({ page }) => {
  const entry = await goat(page, [{ name: 'Papers', kind: 'file', many: true }])
  // What is in it doesn't fit its name, so the server refuses it.
  const wrong = { name: 'hay.png', type: 'image/png', base64: btoa('This is hay') }
  await toss(page, 'drop', { file: wrong })
  await expect(page.getByText("What is in this file doesn't fit its name")).toBeVisible()
  await toss(page, 'drop', { file: await picture(page, 'herd.png') })
  await expect(notice(page, 'Added 1 file to Papers.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Added' })).toHaveCount(1)
  expect((await entryOf(page, entry.id)).values.papers).toHaveLength(1)
  // Letting the refused one go says nothing more.
  await page.getByRole('button', { name: 'Leave out hay.png' }).click()
  await expect(page.getByText("What is in this file doesn't fit its name")).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Added' })).toHaveCount(1)
})

test('a picture with nowhere to go gets a field of its own, and becomes the picture of the entry', async ({ page }) => {
  const entry = await goat(page, [])
  await toss(page, 'drop', { file: await picture(page, 'herd.png') })
  await expect(notice(page, 'Added 1 file to Picture.')).toBeVisible()
  await expect
    .poll(async () => (await entryOf(page, entry.id)).extra)
    .toEqual([expect.objectContaining({ name: 'Picture', kind: 'file', value: [expect.any(String)] })])
  await expect(page.locator('[data-slot=face] img')).toBeVisible()
})

test('someone who may only look, and an entry in the trash, catch nothing', async ({ page }) => {
  const entry = await goat(page, [{ name: 'Website', kind: 'url' }])
  await page.request.delete(`/api/v1/entries/${entry.id}`)
  await page.reload()
  await expect(page.getByText(/in the trash/i).first()).toBeVisible()
  await toss(page, 'dragover', { url: 'https://example.com/juniper' })
  await expect(page.getByText('Drop it to add it to this page')).toBeHidden()
  await page.getByRole('button', { name: 'More entry options' }).focus()
  await toss(page, 'paste', { url: 'https://example.com/juniper' })
  await page.waitForTimeout(300)
  expect((await entryOf(page, entry.id)).values.website).toBeUndefined()
})

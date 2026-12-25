// An entry as a file: Download as a file and Update from a file in its "⋯" menu, and a file dropped on its page, with
// the preview of what it would change and Undo once it is saved.

import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, openSection, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
})

async function goat(page: Page) {
  const type = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Weight', kind: 'number', unit: 'kg' },
      { name: 'Paddock', kind: 'text' },
    ],
  })
  const entry = await addEntry(page, type, { name: 'Juniper', weight: 13.1, paddock: 'Top' })
  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Juniper')
  return { type, entry }
}

/** Downloads the entry from its menu, and gives the name and what the file says. */
async function download(page: Page) {
  await page.getByRole('button', { name: 'More' }).click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download as a file' }).click(),
  ])
  return { name: file.suggestedFilename(), text: readFileSync((await file.path())!, 'utf8') }
}

/** Chooses a file with Update from a file, as the computer's own window would. */
async function update(page: Page, name: string, text: string) {
  await page.getByRole('button', { name: 'More' }).click()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'Update from a file…' }).click(),
  ])
  await chooser.setFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
}

/** Drops a file on the face of the entry, as the browser would. */
async function drop(page: Page, name: string, text: string, how: 'drop' | 'dragover' = 'drop') {
  await page.evaluate(
    ({ name, text, how }) => {
      const data = new DataTransfer()
      data.items.add(new File([text], name, { type: 'text/markdown' }))
      const face = document.querySelector('[data-slot=face]')!
      for (const type of how === 'drop' ? ['dragenter', 'dragover', 'drop'] : ['dragenter', 'dragover'])
        face.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
    },
    { name, text, how },
  )
}

const notice = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
/** The line of a field on the page, which shows its value. */
const line = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} `) })

test('downloads the entry, shows what a changed file would change, saves it, and Undo takes it back', async ({
  page,
}) => {
  await goat(page)
  const { name, text } = await download(page)
  expect(name).toBe('juniper.md')
  expect(text).toContain('name: Juniper\nweight: 13.1\npaddock: Top\n')

  await update(page, name, text.replace('weight: 13.1', 'weight: 13.4').replace('paddock: Top', 'paddock: Orchard'))
  const preview = page.getByRole('dialog', { name: 'What juniper.md would change' })
  await expect(preview).toBeVisible()
  await expect(preview).toContainText('Downloaded by you')
  await expect(preview.getByRole('listitem')).toHaveText([/Weight13\.1 kg.*13\.4 kg/, /Paddock.*Orchard/])
  await expect(preview).toContainText('Nothing is saved until you choose.')
  await preview.getByRole('button', { name: 'Save 2 changes' }).click()
  await expect(preview).toBeHidden()
  await expect(notice(page, 'Saved 2 changes from juniper.md.')).toBeVisible()
  await expect(line(page, 'Weight')).toHaveText('13.4 kg')

  await notice(page, 'Saved 2 changes').getByRole('button', { name: 'Undo' }).click()
  await expect(line(page, 'Weight')).toHaveText('13.1 kg')
  await expect(line(page, 'Paddock')).toHaveText('Top')
})

test('a file dropped on the page shows what it would change, and one with mistakes names each', async ({ page }) => {
  await goat(page)
  const { text } = await download(page)
  await drop(page, 'juniper.md', text, 'dragover')
  await expect(page.locator('[data-slot=drop-area]')).toContainText('Drop the file to see what it would change')
  await page.mouse.move(1, 1)

  await drop(
    page,
    'juniper.md',
    text.replace('weight: 13.1', 'weight: heavy').replace('paddock: Top', 'paddock: [a, b]'),
  )
  const refused = page.getByRole('dialog', { name: 'juniper.md can’t be used' })
  await expect(refused).toContainText('It has 2 mistakes. Nothing was saved.')
  await expect(refused.getByRole('listitem')).toHaveText([/^Line 6.*Weight/, /^Line 7.*Paddock/])
  await refused.getByRole('button', { name: 'Close' }).first().click()
  await expect(refused).toBeHidden()

  await drop(page, 'juniper.md', text)
  const same = page.getByRole('dialog', { name: 'juniper.md changes nothing' })
  await expect(same).toContainText('It is the same as what is here.')
  await same.getByRole('button', { name: 'Close' }).first().click()
})

test('a clash waits for a choice, and a name the type does not know can be kept', async ({ page }) => {
  const { entry } = await goat(page)
  const { text } = await download(page)
  const now = await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()
  await page.request.patch(`/api/v1/entries/${entry.id}`, { data: { marker: now.marker, values: { paddock: 'Barn' } } })
  await page.reload()
  await expect(line(page, 'Paddock')).toHaveText('Barn')

  await drop(
    page,
    'juniper.md',
    text.replace('paddock: Top', 'paddock: Orchard').replace('_version:', 'diet: Hay\n_version:'),
  )
  const preview = page.getByRole('dialog', { name: 'What juniper.md would change' })
  await expect(preview).toContainText('Changed in both')
  const save = preview.getByRole('button', { name: /^Save/ })
  await expect(save).toBeDisabled()
  await expect(preview).toContainText('Choose which Paddock to keep, and then save.')
  await expect(preview).toContainText('Not in Goats')
  await expect(preview.getByRole('radio', { name: /Keep it on Juniper only/ })).toBeChecked()
  await preview.getByRole('radio', { name: /The file’s/ }).check()
  await expect(save).toHaveText('Save 2 changes')
  await save.click()
  await expect(notice(page, 'Saved 2 changes from juniper.md.')).toBeVisible()
  await expect(line(page, 'Paddock')).toHaveText('Orchard')
  const after = await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()
  expect(after.extra.map((each: { name: string; value: unknown }) => [each.name, each.value])).toEqual([
    ['diet', 'Hay'],
  ])
})

test('someone who may only look can download, but not update from a file', async ({ page, browser }) => {
  const { entry } = await goat(page)
  const viewer = await invite(page, browser, 'Ola', { role: 'viewer', usual: 'view' })
  await viewer.goto(`/entries/${entry.id}`)
  await expect(viewer.getByRole('heading', { level: 1 })).toContainText('Juniper')
  await viewer.getByRole('button', { name: 'More' }).click()
  await expect(viewer.getByRole('menuitem', { name: 'Download as a file' })).toBeVisible()
  await expect(viewer.getByRole('menuitem', { name: 'Update from a file…' })).toHaveCount(0)
  await viewer.keyboard.press('Escape')
  const { name } = await download(viewer)
  expect(name).toBe('juniper.md')
  await viewer.close()
})

test('a type with languages chooses how its files hold them, and a file with every language changes each', async ({
  page,
}) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    languages: true,
    fields: [
      { name: 'Title', kind: 'text', title: true, perLanguage: true },
      { name: 'Body', kind: 'rich_text', perLanguage: true },
    ],
  })
  const entry = await addEntry(page, type, { title: 'Why we moved', body: 'We had outgrown it.' })
  await page.goto(`/types/${type.id}`)
  await openSection(page, 'Written in several languages')
  const files = page.getByRole('radiogroup', { name: 'Files' })
  await expect(files.getByRole('radio', { name: /One file for each language/ })).toBeChecked()
  await files.getByRole('radio', { name: /Every language in one file/ }).check()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/types/${type.id}`)).json()).languageFiles)
    .toBe('first_language_first')

  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Why we moved')
  const { name, text } = await download(page)
  expect(name).toBe('why-we-moved.md')
  // French has its place already, empty.
  expect(text).toMatch(/\nfr:\n_version: .*\n---\n\nWe had outgrown it\.\n\n<!-- language: fr -->\n$/)
  const french = text
    .replace('\nfr:\n', '\nfr:\n  title: Pourquoi nous avons déménagé\n')
    .replace('<!-- language: fr -->\n', '<!-- language: fr -->\n\nNous étions à l’étroit.\n')
  await drop(page, name, french)
  const preview = page.getByRole('dialog', { name: 'What why-we-moved.md would change' })
  await expect(preview.getByRole('listitem')).toHaveText([/Title\s*French.*Pourquoi/, /Body\s*French.*étroit/])
  await preview.getByRole('button', { name: 'Save 2 changes' }).click()
  await expect(notice(page, 'Saved 2 changes')).toBeVisible()
  const fr = await (await page.request.get(`/api/v1/entries/${entry.id}?language=fr`)).json()
  expect([fr.values.title, fr.values.body]).toEqual(['Pourquoi nous avons déménagé', 'Nous étions à l’étroit.'])
})

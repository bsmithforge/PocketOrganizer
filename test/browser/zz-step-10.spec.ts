import { expect, test } from '@playwright/test'
import { addChannel, addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
})

test('the builder keeps each switch to one line that says how it stands', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const channel = await addChannel(page, { name: 'Quick Blog' })
  const type = await addType(page, {
    name: 'Article',
    plural: 'Articles',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: channel.id }],
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Body', kind: 'long_text', shared: true },
      { name: 'Contact', kind: 'email', shared: false },
      { name: 'Notes', kind: 'text', shared: false },
    ],
  })
  await page.goto(`/types/${type.id}`)
  // Closed, each is a heading with how it stands, and its switch beside it.
  const languages = page.getByRole('button', { name: /^Written in several languages/ })
  await expect(languages).toHaveText('Written in several languagesEnglish and French')
  await expect(languages).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('heading', { name: 'Written in several languages' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).toBeChecked()
  await expect(page.getByLabel('Written first in')).toBeHidden()
  await languages.click()
  await expect(page.getByLabel('Written first in')).toBeVisible()
  await expect(languages).toHaveText('Written in several languages')
  await expect(page.getByText('Written in several languages')).toHaveCount(1)

  const calendar = page.getByRole('switch', { name: 'On the calendar' })
  await expect(calendar).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'On the calendar', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await calendar.click()
  await expect(page.getByText('Add a field with a date first')).toBeVisible()

  const names = page.getByRole('button', { name: /^In other languages Names in French: 0 of/ })
  await names.click()
  await expect(page.getByLabel('Name in French')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'In other languages' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Sent somewhere Quick Blog' })).toBeVisible()

  // A field says only what is not as usual for it: here, what goes out and what doesn't.
  const notes = page.locator('[data-field]')
  await expect(notes.nth(1)).toContainText('Long text · Varies by language')
  await expect(notes.nth(1)).not.toContainText('Goes out')
  await expect(notes.nth(2)).not.toContainText('Not sent')
  await expect(notes.nth(3)).toContainText('Short text · Not sent')
})

test('a type with one language says nothing about languages on its fields', async ({ page }) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    languages: true,
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Story', kind: 'long_text' },
    ],
  })
  await page.goto(`/types/${type.id}`)
  await expect(page.locator('[data-field]').nth(1)).toContainText('Long text')
  await expect(page.getByText('Varies by language')).toHaveCount(0)
})

test('a type with entries says in its menu why it cannot be deleted yet, and Try the form opens a new one', async ({
  page,
}) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Watered', kind: 'date', default: 'now' },
    ],
  })
  await addEntry(page, type, { name: 'Fern' })
  await page.goto(`/types/${type.id}`)
  await page.getByRole('button', { name: 'More type actions' }).click()
  const item = page.getByRole('menuitem', { name: /Delete this type/ })
  await expect(item).toHaveText('Delete this typeThere is still 1 entry. Delete it for good first.')
  await expect(item).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Try the form' }).click()
  await expect(page).toHaveURL(/\/entries\/new\?type=plant/)
  const watered = page.getByLabel('Watered', { exact: true })
  await expect(watered).not.toHaveValue('')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Change Plants' })).toBeVisible()
  expect((await (await page.request.get(`/api/v1/entries?type=${type.id}`)).json()).items).toHaveLength(1)
})

test('where an entry goes is text in a list until someone reaches for it', async ({ page }) => {
  const channel = await addChannel(page, { name: 'Quick Blog' })
  const type = await addType(page, {
    name: 'Article',
    plural: 'Articles',
    sending: true,
    channels: [{ id: channel.id }],
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  const entry = await addEntry(page, type, { name: 'Winter hours' })
  await page.goto('/t/article')
  const row = page.getByRole('row').filter({ hasText: 'Winter hours' })
  await expect(row.getByRole('combobox')).toHaveCount(0)
  const cell = row.getByRole('button', { name: 'Change Quick Blog, now To do' })
  await cell.click()
  await row.getByRole('combobox', { name: 'Quick Blog' }).selectOption({ label: 'Not going' })
  await expect(row.getByRole('button', { name: 'Change Quick Blog, now Not going' })).toBeFocused()
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${entry.id}/releases`)).json()).releases)
    .toMatchObject([{ channel: channel.id, going: false }])

  // Escape leaves it as it was.
  await page.keyboard.press('Enter')
  await expect(row.getByRole('combobox', { name: 'Quick Blog' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(row.getByRole('button', { name: 'Change Quick Blog, now Not going' })).toBeFocused()

  // On a phone, the state names its channel.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(row.getByText('Quick Blog:')).toBeVisible()
})

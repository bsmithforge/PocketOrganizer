import { expect, test } from '@playwright/test'
import { addChannel, addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
})

test('summarizes the builder switches and translated names when they are closed', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const channel = await addChannel(page, { name: 'Quick Blog' })
  const type = await addType(page, {
    name: 'Article',
    plural: 'Articles',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: channel.id }],
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto(`/types/${type.id}`)
  const languages = page.getByRole('button', { name: /Written in several languages.*English and French/ })
  await expect(languages).toBeVisible()
  await languages.click()
  await expect(languages).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).toHaveCount(0)
  const names = page.getByRole('button', { name: /In other languages.*Names in French: 0 of/ })
  await names.click()
  await expect(names).toHaveAttribute('aria-expanded', 'false')
  await names.click()
  await expect(page.getByLabel('Name in French')).toBeVisible()
  const sending = page.getByRole('button', { name: /Sent somewhere.*Quick Blog/ })
  await expect(sending).toBeVisible()
  await sending.click()
  await expect(page.getByRole('switch', { name: 'Sent somewhere' })).toHaveCount(0)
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

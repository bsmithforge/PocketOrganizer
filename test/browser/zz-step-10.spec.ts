import { expect, test } from '@playwright/test'
import { addChannel, addType, openAsOwner, removeTypes } from './people.ts'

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

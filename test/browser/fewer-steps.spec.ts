import { expect, test } from '@playwright/test'
import type { EntryType } from '../../src/shared/types.ts'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
})

test('adds names from a list and keeps the line ready for the next one', async ({ page }) => {
  await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto('/t/plant')
  const add = page.getByLabel('Add a Plant')
  await add.fill('Juniper')
  await add.press('Enter')
  await expect(page.getByRole('link', { name: 'Juniper' })).toBeVisible()
  await expect(add).toHaveValue('')
  await expect(add).toBeFocused()
  await add.fill('Willow')
  await add.press('Enter')
  await expect(page.getByRole('link', { name: 'Willow' })).toBeVisible()
})

test('adds a name from a home list', async ({ page }) => {
  await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto('/')
  const widget = page.locator('[data-widget="list"]').filter({ has: page.getByRole('heading', { name: 'Plants' }) })
  const add = widget.getByLabel('Add a Plant')
  await add.fill('Aloe')
  await add.press('Enter')
  await expect(widget.getByRole('link', { name: 'Aloe' })).toBeVisible()
  await expect(add).toBeFocused()
})

test('offers to make a missing entry while choosing a link', async ({ page }) => {
  const person = await addType(page, {
    name: 'Person',
    plural: 'People',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  const goat = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Keeper', kind: 'link', to: [person.id] },
    ],
  })
  const entry = await addEntry(page, goat, { name: 'Juniper' })
  await page.goto(`/entries/${entry.id}`)
  await page.getByRole('combobox', { name: /Keeper Link to something/ }).click()
  const search = page.getByRole('combobox', { name: 'Find something to link to' })
  await search.fill('Ada')
  await expect(page.getByRole('option', { name: 'New person: Ada' })).toBeVisible()
  await search.press('Enter')
  await expect(page.getByText('Ada', { exact: true })).toBeVisible()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries?type=${person.id}`)).json()).items.length)
    .toBe(1)
})

test('changes a list value where it shows', async ({ page }) => {
  const type = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Finished' }], inList: true },
    ],
  })
  const entry = await addEntry(page, type, { name: 'Harbour lights', stage: 'Idea' })
  const stageField = (type as EntryType).fields.find(each => each.name === 'Stage')!
  const idea = stageField.options!.find(each => each.name === 'Idea')!.id
  const finished = stageField.options!.find(each => each.name === 'Finished')!.id
  await page.goto('/t/song')
  const stage = page.getByLabel('Change Stage')
  await expect(stage).toHaveValue(idea)
  await stage.selectOption({ label: 'Finished' })
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()).values.stage)
    .toBe(finished)
})

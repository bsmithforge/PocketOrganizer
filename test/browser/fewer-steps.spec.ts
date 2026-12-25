import { expect, type Page, test } from '@playwright/test'
import type { EntryType } from '../../src/shared/types.ts'
import { line, reach } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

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
  const add = page.getByLabel('New plant…')
  // One quiet line, with nothing to press until there is a name.
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0)
  await add.fill('Juniper')
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await add.press('Enter')
  await expect(page.getByRole('link', { name: 'Juniper' })).toBeVisible()
  await expect(add).toHaveValue('')
  await expect(add).toBeFocused()
  await add.fill('Willow')
  await add.press('Enter')
  await expect(page.getByRole('link', { name: 'Willow' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Added “Willow”' })).toBeVisible()

  // Names typed one after the other, without waiting, are all added.
  await page.keyboard.type('Aloe')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fern')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Aloe' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Fern' })).toBeVisible()
  await expect(add).toHaveValue('')
})

test('a name that could not be added comes back to the line', async ({ page }) => {
  await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto('/t/plant')
  await page.route('**/api/v1/entries', route =>
    route.request().method() === 'POST' ? route.abort('connectionfailed') : route.fallback(),
  )
  const add = page.getByLabel('New plant…')
  await add.fill('Juniper')
  await add.press('Enter')
  await expect(add).toHaveValue('Juniper')
  await expect(add).toBeFocused()
})

test('adds a name from a home list', async ({ page }) => {
  await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto('/')
  const widget = page.locator('[data-widget="list"]').filter({ has: page.getByRole('heading', { name: 'Plants' }) })
  const add = widget.getByLabel('New plant…')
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
  await addEntry(page, person, { name: 'Ada Lovelace' })
  await page.goto(`/entries/${entry.id}`)
  await reach(page, 'Keeper')
  const search = page.getByRole('combobox', { name: 'Find something to link to' })
  await search.fill('Ada')
  // Beside what matches, since this Ada may be someone else, and in the words of a sentence.
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['Ada Lovelace', 'New person: Ada'])
  await page.getByRole('option', { name: 'New person: Ada' }).click()
  await expect(line(page, 'Keeper')).toContainText(/^Keeper\s*Ada\b(?! Lovelace)/)
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()).values.keeper)
    .toHaveLength(1)
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries?type=${person.id}`)).json()).items.length)
    .toBe(2)
})

/** A song with a stage, a day and whether it is finished, shown as a table. */
async function songs(page: Page) {
  const type: EntryType = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Finished' }], inList: true },
      { name: 'Due', kind: 'date', inList: true },
      { name: 'Live', kind: 'toggle', inList: true },
    ],
  })
  const entry = await addEntry(page, type, { name: 'Harbour lights', stage: 'Idea' })
  const option = (name: string) =>
    type.fields.find(each => each.name === 'Stage')!.options!.find(each => each.name === name)!.id
  const values = async () => (await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()).values
  await page.goto('/t/song')
  return { type, entry, option, values, row: page.getByRole('row').filter({ hasText: 'Harbour lights' }) }
}

test('a value in a list is text until someone reaches for it, and saves when it is picked', async ({ page }) => {
  const { option, values, row } = await songs(page)
  // At rest there are no boxes, only what the table says, and an empty value is a name to add.
  await expect(row.getByRole('combobox')).toHaveCount(0)
  await expect(row.locator('input')).toHaveCount(1)
  const stage = row.getByRole('button', { name: 'Change Stage, now Idea' })
  await expect(stage).toHaveText('Idea')
  await expect(row.getByRole('button', { name: 'Add Due' })).toBeVisible()

  // An empty value takes its whole cell, so a click anywhere in it adds one, rather than opening the entry.
  const empty = (await row
    .getByRole('cell')
    .filter({ has: page.getByRole('button', { name: 'Add Due' }) })
    .boundingBox())!
  await page.mouse.click(empty.x + empty.width / 2, empty.y + empty.height / 2)
  await expect(row.locator('[data-editing]')).toBeVisible()
  await expect(page).toHaveURL(/\/t\/song$/)
  await page.keyboard.press('Escape')
  await expect(row.locator('[data-editing]')).toHaveCount(0)

  await stage.click()
  const select = row.getByRole('combobox', { name: 'Stage' })
  await expect(select).toBeFocused()
  await select.selectOption({ label: 'Finished' })
  await expect(row.getByRole('combobox')).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Change Stage, now Finished' })).toBeFocused()
  await expect.poll(async () => (await values()).stage).toBe(option('Finished'))

  // A toggle flips with one click and saves at once, and clicking again puts it back. Saving is slow and the list
  // loads again in the meantime, so that the list shows what was saved before the change just made.
  const wait = (time: number) => new Promise(done => setTimeout(done, time))
  await page.route(/\/api\/v1\/entries\b/, async route => {
    const { method, url } = { method: route.request().method(), url: new URL(route.request().url()) }
    if (method === 'PATCH') await wait(700)
    else if (method === 'GET' && url.pathname === '/api/v1/entries') await wait(400)
    await route.continue().catch(() => {})
  })
  const live = row.getByRole('switch', { name: 'Live' })
  await expect(live).toHaveAttribute('aria-checked', 'false')
  await live.click()
  await expect(live).toHaveAttribute('aria-checked', 'true')
  await expect(live).toHaveText('Yes', { useInnerText: true })
  await expect(live).toBeFocused()
  // Sooner than the pause after writing something.
  const soon = { timeout: 1500 }
  await expect.poll(async () => (await values()).live, soon).toBe(true)
  await page.keyboard.press('Space')
  await expect(live).toHaveText('No', { useInnerText: true })
  await expect(live).toHaveAttribute('aria-checked', 'false')
  await expect.poll(async () => (await values()).live, soon).toBe(false)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await values()).live, soon).toBe(true)
  await expect(live).toBeFocused()
  // On a phone, where a row is lines, it says what it is.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(live).toHaveText('Live: Yes', { useInnerText: true })
})

test('a value in a list changes by keyboard: Enter saves it and Escape puts it back', async ({ page }) => {
  const { values, row } = await songs(page)
  const due = row.getByRole('button', { name: 'Add Due' })
  await due.focus()
  await page.keyboard.press('Enter')
  const box = row.getByLabel('Due', { exact: true })
  await expect(box).toBeFocused()
  await box.fill('2026-12-24')
  await page.keyboard.press('Escape')
  await expect(due).toBeFocused()
  await expect(row.getByLabel('Due', { exact: true })).toHaveCount(0)
  expect((await values()).due).toBeUndefined()

  await page.keyboard.press('Enter')
  await row.getByLabel('Due', { exact: true }).fill('2026-12-24')
  await page.keyboard.press('Enter')
  const saved = row.getByRole('button', { name: /^Change Due, now / })
  await expect(saved).toBeFocused()
  await expect(saved).toHaveText(/24/)
  await expect.poll(async () => (await values()).due).toBe('2026-12-24')

  // Leaving saves too.
  await page.keyboard.press('Enter')
  await row.getByLabel('Due', { exact: true }).fill('2026-12-31')
  await page.getByRole('heading', { name: 'Songs' }).click()
  await expect(row.getByLabel('Due', { exact: true })).toHaveCount(0)
  await expect.poll(async () => (await values()).due).toBe('2026-12-31')
})

test('a value changed in a list by two people at once asks which to keep, as on the page', async ({
  page,
  browser,
}) => {
  const { entry, option, values, row } = await songs(page)
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await row.getByRole('button', { name: 'Change Stage, now Idea' }).click()
  const theirs = await jo.request.patch(`/api/v1/entries/${entry.id}`, {
    data: { marker: entry.marker, values: { stage: option('Finished') } },
  })
  expect(theirs.status(), await theirs.text()).toBe(200)
  await row.getByRole('combobox', { name: 'Stage' }).selectOption({ label: 'Idea' })
  // Nothing changes when what was picked is what it was.
  await expect(row.getByRole('combobox')).toHaveCount(0)
  await row.getByRole('button', { name: 'Change Stage, now Idea' }).click()
  await row.getByRole('combobox', { name: 'Stage' }).selectOption({ label: 'Nothing chosen' })
  await expect(row.getByRole('alert')).toContainText('Jo changed this too, to: Finished')
  // What was picked stays until someone decides.
  await expect(row.getByRole('combobox', { name: 'Stage' })).toHaveValue('')
  expect((await values()).stage).toBe(option('Finished'))
  await row.getByRole('button', { name: 'Keep mine' }).click()
  await expect(row.getByRole('alert')).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Add Stage' })).toBeFocused()
  await expect.poll(async () => (await values()).stage).toBeUndefined()

  // The same for a toggle, which saves at once.
  const now = await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()
  await jo.request.patch(`/api/v1/entries/${entry.id}`, { data: { marker: now.marker, values: { live: false } } })
  const live = row.getByRole('switch', { name: 'Live' })
  await live.click()
  await expect(row.getByRole('alert')).toContainText('Jo changed this too, to: No')
  await expect(live).toHaveAttribute('aria-checked', 'true')
  await row.getByRole('button', { name: 'Keep mine' }).click()
  await expect(row.getByRole('alert')).toHaveCount(0)
  await expect.poll(async () => (await values()).live).toBe(true)
  await removeOthers(page)
})

test('someone who may only look sees the same text, with nothing to change', async ({ page, browser }) => {
  await songs(page)
  const viewer = await invite(page, browser, 'Ola', { role: 'viewer', usual: 'view' })
  await viewer.goto('/t/song')
  const row = viewer.getByRole('row').filter({ hasText: 'Harbour lights' })
  await expect(row.getByRole('cell').filter({ hasText: 'Idea' })).toBeVisible()
  await expect(row.getByRole('button')).toHaveCount(0)
  await removeOthers(page)
})

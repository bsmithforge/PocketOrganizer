import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.setViewportSize({ width: 1280, height: 900 })
})

test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
})

const title = { name: 'Name', kind: 'text', title: true }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tiles = (page: Page) => page.locator('[data-card="tile"]')
const chosen = (page: Page, name: string) => page.getByRole('checkbox', { name: `Choose ${name}`, exact: true })
const peek = (page: Page) => page.locator('[data-card="peek"]')

test('a switch keeps groups, order, columns, both pages and their selection, also after Back', async ({
  page,
  browser,
}) => {
  const type = await addType(page, {
    name: 'Scene',
    plural: 'Scenes',
    fields: [
      title,
      { name: 'Act', kind: 'text', inList: true },
      { name: 'Place', kind: 'text' },
      { name: 'Length', kind: 'number', required: true },
    ],
  })
  for (let i = 1; i <= 52; i++)
    await addEntry(page, type, {
      name: `Scene ${String(i).padStart(2, '0')}`,
      act: i <= 26 ? 'First' : 'Second',
      place: 'Quay',
    })
  await addEntry(page, type, { name: 'Interval', act: 'First' })
  const shape = {
    conditions: [{ field: 'name', is: 'starts_with', value: 'Scene' }],
    group: { field: 'act' },
    sort: [{ field: 'name' }],
    columns: ['place'],
  }
  const made = await page.request.post('/api/v1/views', {
    data: { type: type.id, shared: true, name: 'Script', shape },
  })
  expect(made.status(), await made.text()).toBe(201)
  const { id } = await made.json()
  const address = `/t/scene?view=${id}`
  await page.goto(address)
  const rows = page.getByRole('table').getByRole('link')
  await expect(rows).toHaveCount(50)
  await chosen(page, 'Scene 01').check()
  await button(page, 'Show more').click()
  await expect(rows).toHaveCount(52)
  let requests = 0
  page.on('request', request => {
    if (request.url().includes('/api/v1/entries?')) requests++
  })
  await button(page, 'Cards').click()
  await expect(button(page, 'Cards')).toHaveAttribute('aria-pressed', 'true')
  await expect(tiles(page)).toHaveCount(52)
  const list = page.getByRole('list', { name: 'Script' })
  await expect(list.getByRole('heading')).toHaveText(['First 26', 'Second 26'])
  const first = tiles(page).first()
  await expect(first.getByRole('link')).toHaveText('Scene 01')
  await expect(first.locator('[data-slot="card-summary"]')).toHaveText('Quay')
  await expect(first.locator('[data-slot="next"]')).toContainText('Length is needed')
  await expect(chosen(page, 'Scene 01')).toBeChecked()
  await chosen(page, 'Scene 52').check()
  await expect(page.getByText('2 chosen')).toBeVisible()
  await button(page, 'Table').click()
  await expect(rows).toHaveCount(52)
  await expect(chosen(page, 'Scene 52')).toBeChecked()
  await button(page, 'Cards').click()
  await expect(tiles(page)).toHaveCount(52)
  expect(requests).toBe(0)
  const shared = page.url()
  expect(JSON.parse(new URL(shared).searchParams.get('shape')!).display).toBe('cards')
  const last = tiles(page).last().getByRole('link')
  await last.focus()
  const top = (await last.boundingBox())!.y
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/entries\//)
  await page.goBack()
  await expect(page).toHaveURL(shared)
  await expect(last).toBeFocused()
  await expect.poll(async () => (await last.boundingBox())!.y).toBeCloseTo(top, 0)
  await expect(page.getByText('2 chosen')).toBeVisible()

  const al = await invite(page, browser, 'Al', { role: 'viewer', usual: 'view' })
  await al.goto(shared)
  await expect(tiles(al)).toHaveCount(50)
  await expect(tiles(al).getByRole('checkbox')).toHaveCount(0)
  await expect(button(al, 'Save changes')).toHaveCount(0)
  await button(page, 'Save changes').click()
  await expect(button(page, 'Save changes')).toHaveCount(0)
  await al.goto(address)
  await expect(tiles(al)).toHaveCount(50)
  await expect(tiles(al).first().getByRole('link')).toHaveText('Scene 01')
})

test('only a plain list remembers the display, by type, with two cards across on a phone', async ({ page }) => {
  const type = await addType(page, { name: 'Song', plural: 'Songs', fields: [title] })
  const other = await addType(page, { name: 'Place', plural: 'Places', fields: [title] })
  await addEntry(page, other, { name: 'The quay' })
  for (const end of ['A', 'B']) await addEntry(page, type, { name: `Harbour lights, take ${end}` })
  const view = await page.request.post('/api/v1/views', { data: { type: type.id, name: 'Older' } })
  const { id } = await view.json()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/t/song')
  await button(page, 'Cards').click()
  await expect(tiles(page)).toHaveCount(2)
  const [a, b] = await Promise.all([tiles(page).first().boundingBox(), tiles(page).last().boundingBox()])
  expect(a!.y).toBe(b!.y)
  expect(a!.width).toBeGreaterThan(150)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await chosen(page, 'Harbour lights, take B').focus()
  await page.keyboard.press('Space')
  await expect(chosen(page, 'Harbour lights, take B')).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(tiles(page).first().getByRole('link')).toBeFocused()
  await expect(peek(page)).toContainText('Harbour lights, take B')
  await page.keyboard.press('Escape')
  await page.goto(`/t/song?view=${id}`)
  await expect(page.getByRole('table', { name: 'Older' })).toBeVisible()
  await page.goto('/t/place')
  await expect(page.getByRole('table')).toBeVisible()
  await page.goto('/t/song')
  await expect(tiles(page)).toHaveCount(2)
  await button(page, 'Table').click()
  await expect(page.getByRole('table')).toBeVisible()
  await page.goto('/t/song')
  await expect(page.getByRole('table')).toBeVisible()
})

test('a long name takes two lines on its card before it is cut short', async ({ page }) => {
  const type = await addType(page, { name: 'Song', plural: 'Songs', fields: [title] })
  await addEntry(page, type, { name: 'Tide' })
  await addEntry(page, type, { name: 'A song about the harbour lights at night, and the boats that come home late' })
  await page.goto('/t/song')
  await button(page, 'Cards').click()
  const names = tiles(page).locator('[data-slot=card-title]')
  await expect(names).toHaveCount(2)
  const [long, short] = await names.evaluateAll(all =>
    all
      .toSorted((one, other) => (other.textContent?.length ?? 0) - (one.textContent?.length ?? 0))
      .map(each => ({ height: each.clientHeight, cut: each.scrollHeight > each.clientHeight })),
  )
  expect(long!.height).toBeGreaterThan(short!.height * 1.5)
  expect(long!.height).toBeLessThan(short!.height * 2.5)
  expect(long!.cut).toBe(true)
  expect(short!.cut).toBe(false)
})

test('a list with a picture in it starts as cards, until someone chooses the table', async ({ page }) => {
  const photo = { name: 'Photo', kind: 'file', inList: true }
  const type = await addType(page, { name: 'Goat', plural: 'Goats', fields: [title, photo] })
  // A picture that isn't shown in the list leaves it a table.
  const other = await addType(page, { name: 'Hen', plural: 'Hens', fields: [title, { ...photo, inList: false }] })
  await addEntry(page, type, { name: 'Juniper' })
  await addEntry(page, other, { name: 'Marigold' })
  const view = await page.request.post('/api/v1/views', { data: { type: type.id, name: 'Older' } })
  const { id } = await view.json()
  await page.goto('/t/goat')
  await expect(tiles(page)).toHaveCount(1)
  await expect(button(page, 'Cards')).toHaveAttribute('aria-pressed', 'true')
  // How it starts, or what this device keeps, is nothing to undo or save as a view.
  await expect(button(page, 'Undo changes')).toHaveCount(0)
  await expect(button(page, 'Save as a new view')).toHaveCount(0)
  await page.goto('/t/hen')
  await expect(page.getByRole('table')).toBeVisible()
  // A saved view keeps its own.
  await page.goto(`/t/goat?view=${id}`)
  await expect(page.getByRole('table', { name: 'Older' })).toBeVisible()
  await page.goto('/t/goat')
  await button(page, 'Table').click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(button(page, 'Undo changes')).toHaveCount(0)
  await page.goto('/t/goat')
  await expect(page.getByRole('table')).toBeVisible()
  await expect(button(page, 'Undo changes')).toHaveCount(0)
})

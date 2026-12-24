// A date and time as someone fills it in: a day first, a time only when it has one, with its time zone beside it.
// Where it ends begins at its start, moves with it, and can't come before it.

import { expect, type Page, test } from '@playwright/test'
import { line, reach } from './lines.ts'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

// The browser reads the same clock as the place, so that today is the same day for both at any hour.
test.use({ timezoneId: 'Europe/Paris' })

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  // The install may have been set up in another zone. Times are worked out in Paris.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(({ page }) => removeTypes(page))

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const eventType = (page: Page) =>
  addType(page, {
    name: 'Event',
    plural: 'Events',
    calendar: true,
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Start', kind: 'date_time', inList: true },
      { name: 'End', kind: 'date_time', inList: true },
    ],
    dates: [{ field: 'Start', end: 'End' }],
  })
const valuesOf = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/v1/entries/${id}`)).json()).values as Record<string, unknown>
const paris = (at: string) => ({ at, zone: 'Europe/Paris' })
/** Well before what is typed is saved by itself, two seconds after the last change. */
const soon = { timeout: 1500 }
/** Today by the clock of whoever is looking, here the computer the tests run on. */
const here = (plus = 0) => new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() + plus * 86_400_000))

test('a day alone is the whole day, and a time comes with its zone, which saves as soon as it is chosen', async ({
  page,
}) => {
  const type = await eventType(page)
  const party = await addEntry(page, type, { name: 'Party' })
  await page.goto(`/entries/${party.id}`)
  await reach(page, 'Start')
  const day = page.getByLabel('Start', { exact: true }).and(page.locator('input'))
  // Until there is a day, a time has nowhere to go.
  await expect(button(page, 'Add time')).toHaveCount(0)
  await expect(page.getByLabel('Time zone of Start', { exact: true })).toHaveCount(0)
  await day.fill('2026-12-30')
  // Enter saves at once, rather than when what is typed would be.
  await day.press('Enter')
  await expect.poll(async () => (await valuesOf(page, party.id)).start, soon).toBe('2026-12-30')
  await expect(line(page, 'Start')).toContainText('Dec 30, 2026')

  // By keyboard: through the parts of the day to Add time, which opens the time.
  await reach(page, 'Start')
  await expect(day).toBeFocused()
  const add = button(page, 'Add time')
  for (let i = 0; i < 4 && !(await add.evaluate(each => each === document.activeElement)); i++)
    await page.keyboard.press('Tab')
  await expect(add).toBeFocused()
  await page.keyboard.press('Enter')
  const time = page.getByLabel('Time of Start', { exact: true })
  await expect(time).toBeFocused()
  // Taken away again before anything was typed, it is the day alone.
  await button(page, 'Remove the time of Start').click()
  await expect(time).toHaveCount(0)
  await add.click()
  await time.fill('19:00')
  const zone = page.getByLabel('Time zone of Start', { exact: true })
  await expect(zone.locator('option:checked')).toHaveText('Paris time')
  await zone.selectOption('Asia/Tokyo')
  // Saved at once, well before what is typed would be. The clock stays as it was written.
  await expect
    .poll(async () => (await valuesOf(page, party.id)).start, soon)
    .toEqual({ at: '2026-12-30T10:00:00.000Z', zone: 'Asia/Tokyo' })
  await expect(time).toHaveValue('19:00')
  await expect(zone.locator('option:checked')).toHaveText('Tokyo time')
  // Leaving saves at once too.
  await time.fill('20:00')
  await page.locator('[data-slot=face]').click({ position: { x: 5, y: 5 } })
  await expect
    .poll(async () => (await valuesOf(page, party.id)).start, soon)
    .toEqual({ at: '2026-12-30T11:00:00.000Z', zone: 'Asia/Tokyo' })
  await reach(page, 'Start')

  // Taking the time away takes its zone with it.
  await button(page, 'Remove the time of Start').click()
  await expect(zone).toHaveCount(0)
  await expect(day).toBeFocused()
  await day.press('Enter')
  await expect.poll(async () => (await valuesOf(page, party.id)).start).toBe('2026-12-30')
})

test('an empty day offers today, which saves at once', async ({ page }) => {
  const type = await addType(page, {
    name: 'Animal',
    plural: 'Animals',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Arrived', kind: 'date' },
      { name: 'Seen', kind: 'date_time' },
    ],
  })
  const goat = await addEntry(page, type, { name: 'Juniper' })
  await page.goto(`/entries/${goat.id}`)
  await reach(page, 'Arrived')
  await button(page, 'Today').click()
  await expect.poll(async () => (await valuesOf(page, goat.id)).arrived, soon).toBe(here())
  await expect(line(page, 'Arrived')).not.toContainText('Today')

  // By keyboard, where a time can follow.
  await reach(page, 'Seen')
  const day = page.getByLabel('Seen', { exact: true }).and(page.locator('input'))
  await expect(day).toBeFocused()
  const now = button(page, 'Today')
  for (let i = 0; i < 4 && !(await now.evaluate(each => each === document.activeElement)); i++)
    await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await valuesOf(page, goat.id)).seen, soon).toBe(here())
  await expect(day).toBeFocused()
  await expect(button(page, 'Today')).toHaveCount(0)
  await expect(button(page, 'Add time')).toBeVisible()
})

test('an end begins at its start, moves with it, and is refused before it', async ({ page }) => {
  const type = await eventType(page)
  const party = await addEntry(page, type, { name: 'Party', start: paris('2026-12-30T18:00:00.000Z') })
  await page.goto(`/entries/${party.id}`)

  // Escape takes it away again, without saving anything.
  await reach(page, 'End')
  await expect(page.getByLabel('End', { exact: true }).and(page.locator('input'))).toHaveValue('2026-12-30')
  await expect(page.getByLabel('Time of End', { exact: true })).toHaveValue('19:00')
  await page.keyboard.press('Escape')
  await expect(line(page, 'End')).toContainText('Empty')
  expect((await valuesOf(page, party.id)).end).toBeUndefined()

  await reach(page, 'End')
  await page.getByLabel('Time of End', { exact: true }).fill('23:30')
  await page.getByLabel('Time of End', { exact: true }).press('Enter')
  await expect.poll(async () => (await valuesOf(page, party.id)).end).toEqual(paris('2026-12-30T22:30:00.000Z'))

  // A day later, it still lasts four and a half hours.
  await reach(page, 'Start')
  const start = page.getByLabel('Start', { exact: true }).and(page.locator('input'))
  await start.fill('2026-12-31')
  await start.press('Enter')
  await expect
    .poll(async () => await valuesOf(page, party.id))
    .toMatchObject({ start: paris('2026-12-31T18:00:00.000Z'), end: paris('2026-12-31T22:30:00.000Z') })

  // An end before its start says why it isn't saved.
  await reach(page, 'End')
  const end = page.getByLabel('End', { exact: true }).and(page.locator('input'))
  await end.fill('2026-12-29')
  await end.press('Enter')
  await expect(line(page, 'End')).toContainText("It can't end before it starts.")
  expect((await valuesOf(page, party.id)).end).toEqual(paris('2026-12-31T22:30:00.000Z'))
})

test('while it goes on, its card says until when', async ({ page }) => {
  const type = await eventType(page)
  // A day falls on the calendar by the clock of whoever is looking.
  const fair = await addEntry(page, type, { name: 'Fair', start: here(), end: here(1) })
  await addEntry(page, type, { name: 'Talk', start: here(1) })
  await page.goto(`/entries/${fair.id}`)
  await expect(page.locator('[data-slot=next]')).toContainText('Under way until tomorrow')
  await page.goto('/t/event')
  await button(page, 'Cards').click()
  await expect(page.locator('[data-card]').filter({ hasText: 'Talk' })).toContainText('Start is tomorrow')
})

test('in a list, the editor of a date and time grows the row, rather than being cut off or covering the next', async ({
  page,
}) => {
  const type = await eventType(page)
  await addEntry(page, type, { name: 'Party', start: paris('2026-12-30T18:00:00.000Z') })
  for (const rows of [1, 2]) {
    if (rows === 2) await addEntry(page, type, { name: 'Talk', start: '2026-12-31' })
    await page.goto('/t/event')
    const party = page.getByRole('row').filter({ hasText: 'Party' })
    await party.getByRole('button', { name: /^Change Start/ }).click()
    const zone = party.getByLabel('Time zone of Start', { exact: true })
    await expect(zone).toBeVisible()
    const panel = await page.locator('[data-slot=table]').boundingBox()
    const editor = await party.locator('[data-slot=day-time]').boundingBox()
    const row = await party.boundingBox()
    // Inside its row, and the row inside the table.
    expect(editor!.y + editor!.height).toBeLessThanOrEqual(row!.y + row!.height)
    expect(row!.y + row!.height).toBeLessThanOrEqual(panel!.y + panel!.height + 1)
    if (rows === 2) {
      const other = (await page.getByRole('row').filter({ hasText: 'Talk' }).boundingBox())!
      expect(editor!.y + editor!.height <= other.y || editor!.y >= other.y + other.height).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(zone).toHaveCount(0)
  }
  // On a phone, where a row is lines, each date says which it is.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.getByRole('row').filter({ hasText: 'Talk' })).toContainText('Start: Dec 31, 2026')
})

test('the line under the name says a start and its end as one span, and names a date on its own', async ({ page }) => {
  const year = new Date().getFullYear()
  const type = await addType(page, {
    name: 'Event',
    plural: 'Events',
    calendar: true,
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Start', kind: 'date_time', inList: true },
      { name: 'End', kind: 'date_time', inList: true },
      { name: 'Deadline', kind: 'date', inList: true },
    ],
    dates: [{ field: 'Start', end: 'End' }],
  })
  const fair = await addEntry(page, type, {
    name: 'Winter fair',
    start: `${year}-03-23`,
    end: `${year}-03-25`,
    deadline: `${year}-03-24`,
  })
  await addEntry(page, type, {
    name: 'Party',
    start: paris(`${year}-06-26T17:00:00.000Z`),
    end: paris(`${year}-06-26T21:30:00.000Z`),
  })
  // Dates are written with narrow spaces, and a line breaks only after a dot.
  const plain = (text: string | null) => text?.replace(/[\u00a0\u2009\u202f]/g, ' ')
  await page.goto(`/entries/${fair.id}`)
  expect(plain(await page.locator('[data-slot=face-summary]').textContent())).toBe('Mar 23 – 25 · Deadline Mar 24')

  // The same on its card.
  await page.goto('/t/event')
  await button(page, 'Cards').click()
  const summary = (name: string) =>
    page.locator('[data-card]').filter({ hasText: name }).locator('[data-slot=card-summary]')
  await expect(summary('Party')).toBeVisible()
  expect(plain(await summary('Party').textContent())).toBe('Jun 26, 7:00 – 11:30 PM')
  expect(plain(await summary('Winter fair').textContent())).toBe('Mar 23 – 25 · Deadline Mar 24')
})

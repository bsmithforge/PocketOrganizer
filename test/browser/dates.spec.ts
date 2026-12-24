// A date and time as someone fills it in: a day first, a time only when it has one, with its time zone beside it.
// Where it ends begins at its start, moves with it, and can't come before it.

import { expect, type Locator, type Page, test } from '@playwright/test'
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
/** Today by the clock of the browser and place used by this file. */
const here = (plus = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + plus * 86_400_000))

test('a day alone is the whole day, and a time comes with its zone, which saves as soon as it is chosen', async ({
  page,
}) => {
  const type = await eventType(page)
  const party = await addEntry(page, type, { name: 'Party' })
  await page.goto(`/entries/${party.id}`)
  await reach(page, 'Start')
  // Opening a date keeps its line in the same third of the field grid; it does not take the whole page.
  const fieldLines = (await page.locator('[data-slot=field-lines]').boundingBox())!
  const openLine = line(page, 'Start')
  await expect(openLine).not.toHaveClass(/col-span-full/)
  expect((await openLine.boundingBox())!.width).toBeLessThan(fieldLines.width / 2)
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

test('a date being changed lies over the lines beside it, so nothing moves', async ({ page }) => {
  const type = await addType(page, {
    name: 'Event',
    plural: 'Events',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Place', kind: 'text' },
      { name: 'Host', kind: 'text' },
      { name: 'Start', kind: 'date_time' },
      { name: 'End', kind: 'date_time' },
      { name: 'Room', kind: 'text' },
      { name: 'Notes', kind: 'text' },
    ],
  })
  const party = await addEntry(page, type, {
    name: 'Party',
    place: 'The old barn by the river',
    host: 'Sam and Robin',
    room: 'Upstairs',
    notes: 'Bring a dish to share',
    start: paris('2026-12-30T18:00:00.000Z'),
    end: '2026-12-30',
  })
  await page.goto(`/entries/${party.id}`)
  const grid = page.locator('[data-slot=field-lines]')
  await expect(grid).toBeVisible()
  const boxes = () =>
    page
      .locator('[data-slot=field-line]')
      .evaluateAll(all => all.map(each => each.getBoundingClientRect().toJSON() as Record<string, number>))
  const rested = await boxes()
  const edge = (await grid.boundingBox())!
  // Start is in the last of three columns, and End in the first column of the next row.
  const nameAt = async (name: string) => (await line(page, name).locator('[data-slot=field-line-name]').boundingBox())!
  const first = await nameAt('End')
  const last = await nameAt('Start')
  expect(last.x).toBeGreaterThan(first.x + edge.width / 2)

  for (const field of ['End', 'Start']) {
    await reach(page, field)
    const day = page.getByLabel(field, { exact: true }).and(page.locator('input'))
    await expect(day).toBeFocused()
    const over = page.locator('[data-slot=field-line-over]')
    // Nothing else moves, with a day alone and with a time.
    for (const step of ['day', 'time']) {
      const time = page.getByLabel(`Time of ${field}`, { exact: true })
      if (step === 'time') {
        // A zone comes once there is a time.
        if (field === 'End') await button(page, 'Add time').click()
        await expect(time).toBeVisible()
        if (field === 'End') await time.fill('20:00')
        await expect(page.getByLabel(`Time zone of ${field}`, { exact: true })).toBeVisible()
      }
      const now = await boxes()
      for (const [i, box] of rested.entries())
        for (const key of ['x', 'y', 'width', 'height'])
          expect(Math.abs(now[i]![key]! - box[key]!), `${key} of line ${i}, ${step} of ${field}`).toBeLessThanOrEqual(1)
      // Within the grid, give or take the padding of the box.
      const lying = (await over.boundingBox())!
      expect(lying.x).toBeGreaterThanOrEqual(edge.x - 11)
      expect(lying.x + lying.width).toBeLessThanOrEqual(edge.x + edge.width + 11)
      if (step === 'time') {
        // On one row.
        const middle = async (box: Locator) => {
          const { y, height } = (await box.boundingBox())!
          return y + height / 2
        }
        const at = await middle(day)
        expect(Math.abs((await middle(time)) - at)).toBeLessThan(2)
        expect(Math.abs((await middle(page.getByLabel(`Time zone of ${field}`, { exact: true }))) - at)).toBeLessThan(2)
      }
    }
    // In the first column its name stays where it was. In the last it moves back, to stay on the card.
    const name = await nameAt(field)
    if (field === 'End') expect(Math.abs(name.x - first.x)).toBeLessThanOrEqual(1)
    else expect(name.x).toBeLessThan(last.x)
    await page.keyboard.press('Escape')
    await expect(over).toHaveCount(0)
  }

  // By keyboard: Tab to Add time, a time typed, and Escape puts it back as it was.
  await reach(page, 'End')
  const add = button(page, 'Add time')
  for (let i = 0; i < 4 && !(await add.evaluate(each => each === document.activeElement)); i++)
    await page.keyboard.press('Tab')
  await expect(add).toBeFocused()
  await page.keyboard.press('Enter')
  const time = page.getByLabel('Time of End', { exact: true })
  await expect(time).toBeFocused()
  await page.keyboard.type('0930')
  await page.keyboard.press('Escape')
  await expect(time).toHaveCount(0)
  await expect(line(page, 'End')).toContainText('Dec 30, 2026')
  expect((await valuesOf(page, party.id)).end).toBe('2026-12-30')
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
  await expect(page.locator('[data-card]').filter({ hasText: 'Talk' })).toContainText('Start: tomorrow')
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

test('in a list, a day being changed stays in its cell with Today, and keeps its name on a phone', async ({ page }) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Watered', kind: 'date', inList: true },
      { name: 'Spot', kind: 'text', inList: true },
      ...['Soil', 'Light', 'Pot', 'Notes'].map(name => ({ name, kind: 'text', inList: true })),
    ],
  })
  // A full table, whose day column is only as wide as its day.
  const more = (spot: string) => ({
    spot,
    soil: 'Peat-free compost with grit',
    light: 'Bright but out of the sun',
    pot: 'Glazed blue pot with a saucer',
    notes: 'Turn it a quarter each week',
  })
  await addEntry(page, type, { name: 'Ivy', watered: '2026-12-20', ...more('By the window, on the sill') })
  await addEntry(page, type, { name: 'Fern', ...more('In the hall, by the door') })
  await page.goto('/t/plant')
  const cells = (name: string) => page.getByRole('row').filter({ hasText: name }).getByRole('cell')
  /** The editor lies inside its own cell, and what comes under it inside its row. */
  async function inItsCell(name: string) {
    const row = page.getByRole('row').filter({ hasText: name })
    const editor = (await row.locator('[data-editing]').boundingBox())!
    const cell = (await row.locator('td:has([data-editing])').boundingBox())!
    const next = (await cells(name)
      .filter({ hasText: /window|hall/ })
      .boundingBox())!
    const box = (await row.boundingBox())!
    expect(editor.x).toBeGreaterThanOrEqual(cell.x)
    expect(editor.x + editor.width).toBeLessThanOrEqual(cell.x + cell.width)
    expect(editor.x + editor.width).toBeLessThanOrEqual(next.x)
    expect(editor.y + editor.height).toBeLessThanOrEqual(box.y + box.height)
  }
  await page
    .getByRole('row')
    .filter({ hasText: 'Ivy' })
    .getByRole('button', { name: /^Change Watered/ })
    .click()
  const box = page.getByLabel('Watered', { exact: true }).and(page.locator('input'))
  await expect(box).toBeFocused()
  await inItsCell('Ivy')
  await page.keyboard.press('Escape')
  await page.getByRole('row').filter({ hasText: 'Fern' }).getByRole('button', { name: 'Add Watered' }).click()
  const today = page.getByRole('row').filter({ hasText: 'Fern' }).getByRole('button', { name: 'Today', exact: true })
  await expect(today).toBeVisible()
  await inItsCell('Fern')
  const [row, now] = await Promise.all([
    page.getByRole('row').filter({ hasText: 'Fern' }).boundingBox(),
    today.boundingBox(),
  ])
  expect(now!.y + now!.height).toBeLessThanOrEqual(row!.y + row!.height)
  await page.keyboard.press('Escape')

  // On a phone, where a row is lines, the name stays beside the box, as it was beside the day.
  await page.setViewportSize({ width: 390, height: 800 })
  const ivy = page.getByRole('row').filter({ hasText: 'Ivy' })
  await expect(ivy).toContainText(/Watered: Dec 20/)
  await ivy.getByRole('button', { name: /^Change Watered/ }).click()
  await expect(box).toBeFocused()
  await expect(ivy.locator('[data-editing]').getByText('Watered:', { exact: true })).toBeVisible()
})

test('on a phone, the name of a date being changed is above it, where it starts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const type = await eventType(page)
  const { id } = await addEntry(page, type, { name: 'Party', start: paris('2026-12-30T18:00:00.000Z') })
  await page.goto(`/entries/${id}`)
  await reach(page, 'Start')
  const zone = page.getByLabel('Time zone of Start', { exact: true })
  await expect(zone).toBeVisible()
  const name = (await line(page, 'Start').locator('[data-slot=field-line-name]').boundingBox())!
  const day = (await page.getByLabel('Start', { exact: true }).and(page.locator('input')).boundingBox())!
  expect(name.y + name.height).toBeLessThanOrEqual(day.y)
  expect(Math.abs(name.x - day.x)).toBeLessThanOrEqual(1)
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

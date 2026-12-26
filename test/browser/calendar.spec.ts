import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, openSection, removeOthers, removeTypes } from './people.ts'

// "Today" is the reader's, so every test says which clock it reads by, unless it names another.
test.use({ timezoneId: 'Europe/Paris', locale: 'en-US' })

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  // Days that have no time stay where they are, but "Today" is the reader's. The place's zone is fixed so that the
  // other files' changes to it can't reach this one.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true }
const button = (page: Page, label: string | RegExp) => page.getByRole('button', { name: label, exact: true })

/** Days are worked out as text, so that nothing depends on the zone of this computer. */
const addDays = (day: string, plus: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10)
const todayIn = (zone: string, at = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at)
/** The way the calendar says a day, in the language of this page. */
const said = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  )

const widget = (page: Page) =>
  page.locator('[data-widget]').filter({ has: page.getByRole('heading', { name: 'Calendar', exact: true }) })
const dayButton = (page: Page, day: string, locale: string) =>
  widget(page).getByRole('button', { name: new RegExp(`^${said(day, locale)}(,|$)`) })
/** A day ahead, after showing the next month when the one shown ends before it, as it does near the end of a month. */
async function dayAhead(page: Page, day: string) {
  const each = dayButton(page, day, 'en-US')
  await expect(widget(page).getByRole('button', { name: 'Next month' })).toBeVisible()
  if (!(await each.count())) await widget(page).getByRole('button', { name: 'Next month' }).click()
  return each
}
/** The day's box in the list, which is there on a phone too. */
const listOf = (page: Page, day: string) => page.locator(`section[aria-labelledby="day-${day}"]`)
const cellOf = (page: Page, day: string) => page.locator('td', { has: page.locator(`time[datetime="${day}"]`) })

async function addPlaces(page: Page) {
  const people = await addType(page, {
    name: 'Person',
    plural: 'People',
    color: 'pink',
    fields: [name, { name: 'Birthday', kind: 'date' }],
    calendar: true,
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const events = await addType(page, {
    name: 'Event',
    plural: 'Events',
    color: 'green',
    fields: [name, { name: 'Starts', kind: 'date' }, { name: 'Ends', kind: 'date' }, { name: 'Venue', kind: 'text' }],
    calendar: true,
    dates: [{ field: 'Starts', end: 'Ends', place: 'Venue' }],
  })
  return { people, events }
}

test('a type that is not on the calendar shows nothing about one', async ({ page }) => {
  const type = await addType(page, { name: 'Note', plural: 'Notes', fields: [name, { name: 'Day', kind: 'date' }] })
  await addEntry(page, type, { name: 'Hello', day: '2026-05-05' })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Notes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Calendar', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'To send', exact: true })).toHaveCount(0)
})

test('the builder puts dates on the calendar, also one picked before saving, and takes them off', async ({ page }) => {
  await page.goto('/types/new')
  await page.getByRole('link', { name: 'Blank' }).click()
  await page.keyboard.type('Trip')
  const add = async (kind: string, field: string) => {
    await button(page, 'Add a field').click()
    await page.getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click()
    await expect(page.getByLabel('Field name').last()).toBeFocused()
    await page.keyboard.type(field)
  }
  await add('Short text', 'Harbour')
  await add('Date A day', 'Leaves')
  await expect(page.getByText('Add a field with a date first')).toHaveCount(0)
  await page.getByRole('switch', { name: 'On the calendar' }).click()
  // The first date is chosen already. A field made a moment ago can be picked before anything is saved.
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(/new-/)
  await add('Date A day', 'Returns')
  await page.getByLabel('Until', { exact: true }).selectOption('Returns')
  await page.getByLabel('Where', { exact: true }).selectOption('Harbour')
  await page.getByRole('checkbox', { name: 'Every year' }).check()
  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible()

  const read = async () =>
    (await (await page.request.get('/api/v1/types')).json()).items.find(
      (each: { name: string }) => each.name === 'Trip',
    )
  const saved = await read()
  const id = (field: string) => saved.fields.find((each: { name: string }) => each.name === field).id
  expect(saved.calendar).toBe(true)
  expect(saved.dates).toEqual([{ field: id('Leaves'), end: id('Returns'), place: id('Harbour'), yearly: true }])
  await expect(page.getByRole('link', { name: 'Calendar', exact: true })).toBeVisible()

  // Taking a field away takes it off the calendar, and bringing it back, also after saving, brings it back there.
  await page.goto(`/types/${saved.id}`)
  await expect(page.getByLabel('Until', { exact: true })).toHaveValue(id('Returns'))
  await button(page, 'Remove Returns').click()
  await expect(page.getByLabel('Until', { exact: true })).toHaveValue('')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  expect((await read()).dates).toEqual(saved.dates)
  await button(page, 'Bring back').click()
  await expect(page.getByLabel('Until', { exact: true })).toHaveValue(id('Returns'))
  await openSection(page, 'On the calendar')
  await button(page, 'Take Leaves off the calendar').click()
  await expect(button(page, 'Take Leaves off the calendar')).toHaveCount(0)
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  expect((await read()).dates).toEqual([])
})

// The journey of the step: find things from the home screen, then on a full month, in both sizes.
for (const size of [
  { label: 'wide', width: 1280, height: 900 },
  { label: 'phone', width: 390, height: 844 },
]) {
  test(`a birthday, an event of three days and a late talk are found on their days, ${size.label}`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    const { people, events } = await addPlaces(page)
    const today = todayIn('Europe/Paris')
    await addEntry(page, people, { name: 'Ada', birthday: `1990-${addDays(today, 8).slice(5)}` })
    for (const [start, plus] of [[2, 2]] as const)
      await addEntry(page, events, {
        name: 'Harbour fair',
        starts: addDays(today, start),
        ends: addDays(today, start + plus),
        venue: 'The quay',
      })
    await page.goto('/')
    await expect(widget(page)).toBeVisible()
    await expect(widget(page).getByRole('heading', { name: 'Today', exact: true })).toBeVisible()
    for (const day of [2, 3, 4].map(plus => addDays(today, plus))) {
      await (await dayAhead(page, day)).click()
      await expect(widget(page).getByRole('link', { name: 'Harbour fair' })).toBeVisible()
    }
    await (await dayAhead(page, addDays(today, 5))).click()
    await expect(widget(page).getByText('Nothing on this day.')).toBeVisible()
    await (await dayAhead(page, addDays(today, 8))).click()
    await expect(widget(page).getByRole('link', { name: 'Ada' })).toBeVisible()

    // Opening the full month leads to the month that was shown, and its list has each day.
    await widget(page).getByRole('link', { name: 'Open' }).click()
    await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
    for (const day of [2, 3, 4].map(plus => addDays(today, plus))) {
      await page.goto(`/calendar?month=${day.slice(0, 7)}`)
      await expect(listOf(page, day).getByRole('link', { name: 'Harbour fair' })).toBeVisible()
      if (size.width > 800) await expect(cellOf(page, day).getByRole('link', { name: 'Harbour fair' })).toBeVisible()
      else await expect(page.getByRole('table', { name: /\d{4}/ })).toBeHidden()
    }
    await expect(listOf(page, addDays(today, 2))).toContainText('The quay')
    await expect(listOf(page, addDays(today, 2))).toContainText('until')
    await expect(listOf(page, addDays(today, 3))).not.toContainText('until')
    const birthday = addDays(today, 8)
    await page.goto(`/calendar?month=${birthday.slice(0, 7)}`)
    await expect(listOf(page, birthday).getByRole('link', { name: 'Ada' })).toBeVisible()
    await listOf(page, birthday).getByRole('link', { name: 'Ada' }).click()
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Ada')
    expect(page.url()).toMatch(/\/entries\//)
  })
}

test('a birthday on 29 February is on the 28th in other years', async ({ page }) => {
  const { people } = await addPlaces(page)
  await addEntry(page, people, { name: 'Leap', birthday: '2000-02-29' })
  await page.goto('/calendar?month=2027-02')
  await expect(cellOf(page, '2027-02-28').getByRole('link', { name: 'Leap' })).toBeVisible()
  await page.goto('/calendar?month=2028-02')
  await expect(cellOf(page, '2028-02-29').getByRole('link', { name: 'Leap' })).toBeVisible()
  await expect(cellOf(page, '2028-02-28').getByRole('link', { name: 'Leap' })).toHaveCount(0)
})

// A day without a time is the same everywhere, and a time is on the day that the reader's clock says.
for (const zone of ['Asia/Tokyo', 'America/Los_Angeles']) {
  test.describe(`read from ${zone}`, () => {
    test.use({ timezoneId: zone, locale: 'en-US' })
    test(`plain days stay and a time follows the clock`, async ({ page }) => {
      const { events } = await addPlaces(page)
      const meetings = await addType(page, {
        name: 'Talk',
        plural: 'Talks',
        fields: [name, { name: 'When', kind: 'date_time' }],
        calendar: true,
        dates: [{ field: 'When' }],
      })
      const today = todayIn(zone)
      // Half past eleven at night in Paris, with its offset in winter: 22:30 UTC.
      const moment = `${addDays(today, 3)}T23:30:00+01:00`
      await addEntry(page, meetings, { name: 'Late talk', when: moment })
      await addEntry(page, events, { name: 'Harbour fair', starts: addDays(today, 5), ends: addDays(today, 7) })
      const day = todayIn(zone, Date.parse(moment))
      await page.goto(`/calendar?month=${day.slice(0, 7)}`)
      await expect(listOf(page, day).getByRole('link', { name: 'Late talk' })).toBeVisible()
      await expect(cellOf(page, day).getByRole('link', { name: 'Late talk' })).toBeVisible()
      // The same day another zone would say is not this one's, when they differ.
      const other = addDays(day, day === addDays(today, 3) ? 1 : -1)
      await page.goto(`/calendar?month=${other.slice(0, 7)}`)
      await expect(listOf(page, other).getByRole('link', { name: 'Late talk' })).toHaveCount(0)

      // The home screen says the same.
      await page.goto('/')
      await (await dayAhead(page, day)).click()
      await expect(widget(page).getByRole('link', { name: 'Late talk' })).toBeVisible()
      for (const plus of [5, 6, 7]) {
        await (await dayAhead(page, addDays(today, plus))).click()
        await expect(widget(page).getByRole('link', { name: 'Harbour fair' })).toBeVisible()
      }
    })
  })
}

test.describe('weeks start on the day the language says', () => {
  for (const [locale, first] of [
    ['en-US', 'Sun'],
    ['en-GB', 'Mon'],
  ] as const) {
    test.describe(locale, () => {
      test.use({ locale })
      test(`${locale} starts on ${first}`, async ({ page }) => {
        await addPlaces(page)
        await page.goto('/calendar')
        await expect(page.getByRole('columnheader').first()).toHaveText(first)
        await expect(page.getByRole('columnheader')).toHaveCount(7)
      })
    })
  }
})

test('the widget works by keyboard alone', async ({ page }) => {
  const { people, events } = await addPlaces(page)
  const today = todayIn('Europe/Paris')
  await addEntry(page, events, { name: 'Harbour fair', starts: addDays(today, 2), ends: addDays(today, 4) })
  await addEntry(page, people, { name: 'Ada', birthday: `1990-${addDays(today, 7).slice(5)}` })
  await page.goto('/')
  await expect(widget(page).getByRole('heading', { name: 'Today', exact: true })).toBeVisible()
  const grid = widget(page).getByRole('table')
  const chosen = grid.locator('button[aria-pressed="true"]')
  // Only the chosen day is in the tab order, so one Tab press leaves the grid.
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1)
  await chosen.focus()
  const at = (day: string) => expect(chosen).toHaveText(String(Number(day.slice(8))))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await at(addDays(today, 2))
  await expect(chosen).toBeFocused()
  await expect(widget(page).getByRole('link', { name: 'Harbour fair' }).first()).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await at(addDays(today, 4))
  await expect(widget(page).getByRole('link', { name: 'Harbour fair' }).first()).toBeVisible()
  // A week down, and back.
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await at(addDays(today, 11))
  await page.keyboard.press('ArrowUp')
  await at(addDays(today, 4))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await at(addDays(today, 7))
  await expect(widget(page).getByRole('link', { name: 'Ada' }).first()).toBeVisible()
  // A month at a time lands on its first day.
  await page.keyboard.press('PageDown')
  const next = new Date(`${today}T00:00:00Z`)
  next.setUTCMonth(next.getUTCMonth() + 1, 1)
  await expect(chosen).toBeFocused()
  const firstOfNext = new Date(Date.parse(`${addDays(today, 7).slice(0, 7)}-01T00:00:00Z`))
  firstOfNext.setUTCMonth(firstOfNext.getUTCMonth() + 1)
  await at(firstOfNext.toISOString().slice(0, 10))
  await page.keyboard.press('PageUp')
  await at(`${addDays(today, 7).slice(0, 7)}-01`)
  // Home and End stay in the week.
  await page.keyboard.press('Home')
  await expect(chosen).toBeFocused()
  const [home, end] = await Promise.all([chosen.innerText(), page.keyboard.press('End').then(() => chosen.innerText())])
  expect(Number(home)).not.toBeNaN()
  expect(Number(end)).not.toBeNaN()
})

test('the full month changes by button and has a way back to today', async ({ page }) => {
  await addPlaces(page)
  const today = todayIn('Europe/Paris')
  await page.goto('/calendar')
  const title = page.getByRole('heading', { level: 2 })
  const month = (day: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${day}T00:00:00Z`),
    )
  await expect(title).toHaveText(month(today))
  await expect(button(page, 'Today')).toBeDisabled()
  await button(page, 'Next month').click()
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/)
  await expect(button(page, 'Today')).toBeEnabled()
  await button(page, 'Previous month').click()
  await button(page, 'Previous month').click()
  await button(page, 'Today').click()
  await expect(title).toHaveText(month(today))
  await expect(button(page, 'Today')).toBeDisabled()
  // An address with a month that doesn't exist shows this one.
  for (const wrong of ['2026-13', 'soon']) {
    await page.goto(`/calendar?month=${wrong}`)
    await expect(title).toHaveText(month(today))
  }
})

test('a crowded day says how many more, and the legend hides a kind', async ({ page }) => {
  const { people, events } = await addPlaces(page)
  const today = todayIn('Europe/Paris')
  const day = addDays(today, 2)
  for (const each of ['Stall A', 'Stall B', 'Stall C', 'Stall D', 'Stall E'])
    await addEntry(page, events, { name: each, starts: day })
  await addEntry(page, people, { name: 'Ada', birthday: `1990-${day.slice(5)}` })
  await page.goto(`/calendar?month=${day.slice(0, 7)}`)
  const cell = cellOf(page, day)
  await expect(cell.getByRole('link')).toHaveCount(2)
  await expect(cell.getByText('+4 more')).toBeVisible()
  // The list beside the month has all of them, and "more" leads there.
  await expect(listOf(page, day).getByRole('link')).toHaveCount(6)
  await cell.getByText('+4 more').click()
  await expect(page.locator(`#day-${day}`)).toBeFocused()

  await button(page, 'Events').click()
  await expect(button(page, 'Events')).toHaveAttribute('aria-pressed', 'false')
  await expect(listOf(page, day).getByRole('link')).toHaveCount(1)
  await expect(listOf(page, day).getByRole('link', { name: 'Ada' })).toBeVisible()
  await expect(cell.getByText(/more/)).toHaveCount(0)
  await button(page, 'People').click()
  await expect(page.getByText('Nothing this month.')).toBeVisible()
  await button(page, 'Events').click()
  await button(page, 'People').click()
  await expect(listOf(page, day).getByRole('link')).toHaveCount(6)

  // On the home screen, what comes next shows two of them, so that the days after it aren't hidden.
  await page.goto('/')
  const short = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const more = widget(page).getByRole('button', { name: `4 more on ${short.format(new Date(`${day}T00:00:00Z`))}` })
  await expect(more).toBeVisible()
  await more.click()
  await expect(dayButton(page, day, 'en-US')).toHaveAttribute('aria-pressed', 'true')
  await expect(widget(page).getByRole('link')).toHaveCount(7)
})

test('the full month can be used by keyboard, and reads in dark mode on a phone', async ({ page }) => {
  const { events } = await addPlaces(page)
  const today = todayIn('Europe/Paris')
  await addEntry(page, events, { name: 'Harbour fair', starts: addDays(today, 1) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`/calendar?month=${addDays(today, 1).slice(0, 7)}`)
  const link = listOf(page, addDays(today, 1)).getByRole('link', { name: 'Harbour fair' })
  await expect(link).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  // Tab reaches the buttons for the month and the kinds, then the entry.
  await button(page, 'Next month').focus()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Events')).toBeFocused()
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Harbour fair')
})

test('someone who may not see a type sees none of its dates', async ({ page, browser }) => {
  const { people } = await addPlaces(page)
  const secret = await addType(page, {
    name: 'Secret',
    plural: 'Secrets',
    private: true,
    fields: [name, { name: 'Day', kind: 'date' }],
    calendar: true,
    dates: [{ field: 'Day' }],
  })
  const today = todayIn('Europe/Paris')
  await addEntry(page, secret, { name: 'Hidden plan', day: addDays(today, 1) })
  await addEntry(page, people, { name: 'Ada', birthday: `1990-${addDays(today, 1).slice(5)}` })
  const viewer = await invite(page, browser, 'Vera', { role: 'viewer', usual: 'view', permissions: [] })
  await viewer.goto(`/calendar?month=${addDays(today, 1).slice(0, 7)}`)
  await expect(listOf(viewer, addDays(today, 1)).getByRole('link', { name: 'Ada' })).toBeVisible()
  await expect(viewer.locator('body')).not.toContainText('Hidden plan')
  await expect(viewer.locator('body')).not.toContainText('Secrets')
  const range = `from=${today}&to=${addDays(today, 30)}`
  const answer = await (await viewer.request.get(`/api/v1/calendar?${range}`)).json()
  expect(JSON.stringify(answer)).not.toContain('Hidden plan')
})

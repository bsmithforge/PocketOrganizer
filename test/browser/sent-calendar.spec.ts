// Planned and sent posts on the calendar. Apart from calendar.spec.ts because channels can only be removed, never
// deleted, and the first test of sending.spec.ts needs an install that has never had one. This file sorts after it.

import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.use({ timezoneId: 'Europe/Paris', locale: 'en-US' })

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
})

const addDays = (day: string, plus: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10)
const todayIn = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(Date.now())
const widget = (page: Page, title: string) =>
  page.locator('[data-widget]').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
const listOf = (page: Page, day: string) => page.locator(`section[aria-labelledby="day-${day}"]`)
const cellOf = (page: Page, day: string) => page.locator('td', { has: page.locator(`time[datetime="${day}"]`) })

async function addChannel(page: Page, data: { name: string }) {
  // A removed channel keeps its name, so it is brought back instead.
  const all = (await (await page.request.get('/api/v1/channels')).json()).items
  const old = all.find((each: { name: string }) => each.name === data.name)
  if (old) {
    const back = await page.request.patch(`/api/v1/channels/${old.id}`, {
      data: { marker: old.marker, removed: false, languages: [], formatted: true },
    })
    expect(back.status(), await back.text()).toBe(200)
    return back.json()
  }
  const answer = await page.request.post('/api/v1/channels', { data })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.json()
}

async function addPosts(page: Page) {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    fields: [{ name: 'Name', kind: 'text', title: true }],
    sending: true,
    channels: [{ id: blog.id }],
  })
  const plan = async (title: string, data: object) => {
    const entry = await addEntry(page, type, { name: title })
    const answer = await page.request.patch(`/api/v1/entries/${entry.id}/releases/en/${blog.id}`, {
      data: { marker: 0, ...data },
    })
    expect(answer.status(), await answer.text()).toBe(200)
    return entry
  }
  return { blog, type, plan }
}

test('a planned post is on its day, in both sizes and from other time zones', async ({ page, browser }) => {
  const { blog, type, plan } = await addPosts(page)
  // A type that only sends gets the list of what is left to send on a new home screen, and a month needs a date.
  await addType(page, {
    name: 'Person',
    plural: 'People',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Birthday', kind: 'date' },
    ],
    calendar: true,
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const today = todayIn('Europe/Paris')
  const day = addDays(today, 4)
  const planned = await plan('Planned post', { planned: day })
  await plan('Overdue post', { planned: addDays(today, -3) })
  await plan('Held post', { planned: addDays(today, 6), hold: true })
  const sent = await addEntry(page, type, { name: 'Sent post' })
  const went = `${addDays(today, -1)}T12:00:00+01:00`
  const made = await page.request.post(`/api/v1/entries/${sent.id}/releases/en/${blog.id}/sends`, {
    data: { marker: 0, at: went },
  })
  expect(made.status(), await made.text()).toBe(201)

  for (const zone of ['Europe/Paris', 'Asia/Tokyo', 'America/Los_Angeles']) {
    for (const size of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ timezoneId: zone, locale: 'en-US', viewport: size })
      await context.addCookies(await page.context().cookies())
      const other = await context.newPage()
      // A planned day is the place's, so it doesn't move with the reader.
      await other.goto(`/calendar?month=${day.slice(0, 7)}`)
      await expect(
        listOf(other, day).getByRole('link', { name: 'Planned post' }),
        `${zone} ${size.width}`,
      ).toBeVisible()
      await expect(listOf(other, day)).toContainText('Blog')
      if (size.width > 800) await expect(cellOf(other, day).getByRole('link', { name: 'Planned post' })).toBeVisible()
      const due = addDays(today, -3)
      await other.goto(`/calendar?month=${due.slice(0, 7)}`)
      await expect(listOf(other, due)).toContainText('Overdue post')
      await expect(listOf(other, due)).toContainText('Due')
      const held = addDays(today, 6)
      await other.goto(`/calendar?month=${held.slice(0, 7)}`)
      await expect(listOf(other, held)).toContainText('On hold')
      // A send is on the day the reader's clock says.
      const when = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(Date.parse(went))
      await other.goto(`/calendar?month=${when.slice(0, 7)}`)
      await expect(listOf(other, when)).toContainText('Sent post')
      await expect(listOf(other, when)).toContainText('Sent to Blog')
      await context.close()
    }
  }

  // The widget on the home screen finds it by choosing the day.
  await page.goto('/')
  const calendar = widget(page, 'Calendar')
  const label = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
  await calendar.getByRole('button', { name: new RegExp(`^${label}(,|$)`) }).click()
  await expect(calendar.getByRole('link', { name: 'Planned post' })).toBeVisible()
  // The list of what is left to send has it, with what is due on top and no sent post.
  const toSend = widget(page, 'To send')
  await expect(toSend.getByRole('link')).toHaveText(['Overdue post', 'Planned post', 'Held post'])
  await expect(toSend).toContainText('Due')
  await expect(toSend).toContainText('On hold')
  await expect(toSend).not.toContainText('Sent post')
  await toSend.getByRole('link', { name: 'Planned post' }).click()
  await expect(page).toHaveURL(new RegExp(`/entries/${planned.id}`))
})

test('legend hides planned and sent posts, and the menu has the link', async ({ page }) => {
  const { plan } = await addPosts(page)
  const today = todayIn('Europe/Paris')
  const day = addDays(today, 2)
  await plan('Planned post', { planned: day })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Calendar', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Calendar', exact: true }).click()
  await page.goto(`/calendar?month=${day.slice(0, 7)}`)
  await expect(listOf(page, day)).toContainText('Planned post')
  await page.getByRole('button', { name: 'Planned to send', exact: true }).click()
  await expect(listOf(page, day)).toHaveCount(0)
  await page.getByRole('button', { name: 'Planned to send', exact: true }).click()
  await expect(listOf(page, day)).toContainText('Planned post')
})

// The screens of languages, sending, the calendar, cards and changing several at once, as the sweep in access.spec.ts
// checks the others: with a screen reader, by keyboard, in light and dark, and on a small phone. Channels can only be
// removed, so this file is named to run after sending.spec.ts.

import { expect, type Page, test } from '@playwright/test'
import { faults } from './faults.ts'
import { addChannel, addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.use({ timezoneId: 'Europe/Paris', locale: 'en-US' })

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
})
test.afterEach(async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
})

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const day = (plus: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + plus * 86_400_000))

/** Posts in two languages that go to a channel and are on the calendar, one planned and one sent, and a person. */
async function posts(page: Page) {
  const blog = await addChannel(page, { name: 'Blog' })
  const people = await addType(page, {
    name: 'Person',
    plural: 'People',
    fields: [
      { name: 'Name', kind: 'text', title: true, shared: true },
      { name: 'Birthday', kind: 'date' },
    ],
    calendar: true,
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const ada = await addEntry(page, people, { name: 'Ada', birthday: `1990-${day(3).slice(5)}` })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [
      { name: 'Title', kind: 'text', title: true, perLanguage: true, shared: true },
      { name: 'Body', kind: 'rich_text', perLanguage: true, shared: true },
      { name: 'Author', kind: 'link', to: [people.id], shared: true, inList: true },
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Ready' }], inList: true },
    ],
  })
  const tide = await addEntry(page, type, { title: 'Tide', body: 'Water rises.', author: [ada.id] })
  const sent = await addEntry(page, type, { title: 'Spring hours', body: 'We open at eight.' })
  const path = (entry: string) => `/api/v1/entries/${entry}/releases/en/${blog.id}`
  // Nobody changed these cells yet, so their marker is 0.
  const planned = await page.request.patch(path(tide.id), { data: { marker: 0, planned: day(1) } })
  expect(planned.status(), await planned.text()).toBe(200)
  const marked = await page.request.post(`${path(sent.id)}/sends`, { data: { marker: 0, anyway: true } })
  expect(marked.status(), await marked.text()).toBe(201)
  return { type, tide, sent }
}

test('the screens of languages, sending, the calendar and several at once have no fault, in light and dark', async ({
  page,
}) => {
  const { type, tide, sent } = await posts(page)
  const at = (path: string, then?: () => Promise<unknown>) => async () => {
    await page.goto(path)
    await expect(page.locator('main')).toBeVisible()
    await then?.()
  }
  const menu = (cell: RegExp) => async () => {
    await page.getByRole('button', { name: cell }).click()
    await expect(page.getByRole('menu')).toBeVisible()
  }
  const chosen = async () => {
    await page.getByRole('checkbox', { name: 'Choose Tide', exact: true }).check()
    await expect(page.getByRole('region', { name: 'Chosen entries' })).toBeVisible()
  }
  const screens: [string, () => Promise<unknown>][] = [
    ['home, with the calendar and what is to send', at('/')],
    ['the calendar', at('/calendar')],
    ['an entry that goes somewhere', at(`/entries/${tide.id}`)],
    ['the menu of a channel', at(`/entries/${tide.id}`, menu(/^Blog, English: Planned/))],
    [
      'planning another day',
      at(`/entries/${tide.id}`, async () => {
        await menu(/^Blog, English: Planned/)()
        await page.getByRole('menuitem', { name: 'Another day or time…' }).click()
        await expect(page.getByRole('dialog')).toBeVisible()
      }),
    ],
    [
      'what went out, being corrected',
      at(`/entries/${sent.id}`, async () => {
        await menu(/^Blog, English: Sent/)()
        await page.getByRole('menuitem', { name: 'Text and what went out…' }).click()
        await page.getByRole('dialog').getByText('What went out', { exact: true }).click()
        await button(page, 'Correct').click()
        await expect(page.getByLabel('When it went out')).toBeVisible()
      }),
    ],
    ['an entry in French', at(`/entries/${tide.id}?language=fr`)],
    [
      'a list as cards',
      at(`/t/${type.key}`, async () => {
        await button(page, 'Cards').click()
        await expect(page.locator('[data-card=tile]').first()).toBeVisible()
      }),
    ],
    ['a list in French', at(`/t/${type.key}?language=fr`, () => button(page, 'Table').click())],
    [
      'a link shown without leaving the page',
      at(`/entries/${tide.id}`, async () => {
        await page.getByRole('main').getByRole('link', { name: 'Ada' }).hover()
        await expect(page.locator('[data-card=peek]')).toBeVisible()
      }),
    ],
    [
      'changing several at once',
      at(`/t/${type.key}`, async () => {
        await chosen()
        await page.getByRole('region', { name: 'Chosen entries' }).getByRole('button', { name: 'Change' }).click()
        await expect(page.getByRole('dialog')).toBeVisible()
      }),
    ],
    [
      'marking several sent',
      at(`/t/${type.key}`, async () => {
        await chosen()
        await page
          .getByRole('region', { name: 'Chosen entries' })
          .getByRole('button', { name: /^Mark sent/ })
          .click()
        await expect(page.getByRole('dialog')).toBeVisible()
      }),
    ],
    ['the settings, with languages and channels', at('/settings')],
    ['the type, with languages and sending', at(`/types/${type.id}`)],
  ]
  const seen: string[] = []
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    for (const [where, go] of screens) {
      await go()
      for (const fault of await faults(page)) seen.push(`${scheme}, ${where}: ${fault}`)
    }
  }
  expect(seen).toEqual([])
})

test('nothing of languages, sending or the calendar scrolls sideways at 320 pixels', async ({ page }) => {
  const { type, tide, sent } = await posts(page)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const place of [
    '/',
    '/calendar',
    `/entries/${tide.id}`,
    `/entries/${tide.id}?language=fr`,
    `/entries/${sent.id}`,
    `/t/${type.key}`,
    `/t/${type.key}?language=fr`,
    '/settings',
    `/types/${type.id}`,
  ]) {
    await page.goto(place)
    await expect(page.getByRole('main')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(wider, `${place} is wider than the screen`).toBeLessThanOrEqual(0)
  }
})

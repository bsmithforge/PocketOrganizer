// What phase 2 is for, from start to end as someone would do it, and the measures of "Ease of use" in its plan.
// Channels can only be removed, so this file is named to run after the others that make them.

import { expect, type Locator, type Page, test } from '@playwright/test'
import { addChannel, addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.use({ timezoneId: 'Europe/Paris', locale: 'en-US' })

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  // Days are worked out in Paris, wherever the install was set up.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
})

const button = (within: Page | Locator, name: string | RegExp) => within.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Languages' })
const where = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Where it goes' }) })
const read = async (page: Page, path: string) => (await page.request.get(`/api/v1${path}`)).json()
/** Opens the short menu of a channel and picks from it. */
async function pick(page: Page, cell: RegExp, item: string) {
  await page.getByRole('button', { name: cell }).click()
  await page
    .getByRole('menu')
    .getByRole(item === 'On hold' ? 'menuitemcheckbox' : 'menuitem', { name: item, exact: true })
    .click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}
/** A real picture, as wide as asked: part of what is on screen. */
const picture = async (page: Page, name: string, width: number) => ({
  name,
  mimeType: 'image/png',
  buffer: await page.screenshot({ clip: { x: 0, y: 0, width, height: 120 } }),
})
const tomorrow = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + 86_400_000))

test('a post is written in English and French, planned, held and sent, and what went out stays as it was', async ({
  page,
}) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const linkedIn = await addChannel(page, { name: 'LinkedIn', formatted: false })
  await addType(page, {
    name: 'Post',
    plural: 'Posts',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: blog.id }, { id: linkedIn.id }],
    fields: [
      { name: 'Title', kind: 'text', title: true, perLanguage: true, shared: true },
      { name: 'Body', kind: 'rich_text', perLanguage: true, shared: true },
      { name: 'Cover', kind: 'file', shared: true },
    ],
  })

  // Written from its list, with a picture.
  await page.goto('/t/post')
  await page.getByPlaceholder(/^New post/).fill('Spring hours')
  await page.keyboard.press('Enter')
  await page.getByRole('link', { name: 'Spring hours' }).click()
  await expect(page.getByRole('heading', { name: 'Spring hours', level: 1 })).toBeVisible()
  const id = new URL(page.url()).pathname.split('/').at(-1)!
  await page.getByRole('textbox', { name: /^Body/ }).click()
  await page.keyboard.type('We open at eight.')
  await saved(page)
  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Add Cover').click()
  await (await chooser).setFiles(await picture(page, 'harbour.png', 320))
  await expect(page.locator('[data-part] img[src]').first()).toBeVisible()
  await saved(page)

  // French is missing until it is written.
  await expect(tabs(page).getByRole('link', { name: /^French/ })).toHaveAccessibleName('French: not written yet')
  await tabs(page)
    .getByRole('link', { name: /^French/ })
    .click()
  await page.getByRole('textbox', { name: 'Title in French' }).fill('Horaires de printemps')
  await page.getByRole('textbox', { name: /^Body/ }).click()
  await page.keyboard.type('Nous ouvrons à huit heures.')
  await saved(page)
  await expect(tabs(page).getByRole('link', { name: /^French/ })).toHaveAccessibleName('French')

  // Planned for both channels, one held, the other marked sent.
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await button(where(page), 'Plan every channel in English').click()
  await page.getByRole('menuitem', { name: /^Tomorrow/ }).click()
  await expect(page.getByRole('button', { name: /^Blog.*: Planned/ })).toBeVisible()
  await pick(page, /^LinkedIn.*: Planned/, 'On hold')
  await expect(page.getByRole('button', { name: /^LinkedIn.*on hold/ })).toBeVisible()
  await pick(page, /^Blog.*: Planned/, 'Mark sent')
  await expect(page.getByRole('button', { name: /^Blog.*: Sent/ })).toBeVisible()

  // A change to the text shows which channel has the older one.
  await page.getByRole('textbox', { name: /^Body/ }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' The café opens with us.')
  await saved(page)
  await expect(page.getByRole('button', { name: /^Blog.*: Changed since sent/ })).toBeVisible()

  // What went out is there exactly, picture included.
  await pick(page, /^Blog.*: Changed since sent/, 'Text and what went out…')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('What went out', { exact: true }).click()
  const went = dialog.locator('[data-slot=send] dl')
  await expect(went).toContainText('We open at eight.')
  await expect(went).not.toContainText('The café opens with us.')
  await expect
    .poll(() => went.locator('img').evaluateAll(all => (all as HTMLImageElement[]).map(each => each.naturalWidth)))
    .toEqual([320])

  // And through the API.
  const { releases } = await read(page, `/entries/${id}/releases`)
  const state = (channel: string, language: string) =>
    releases.find(
      (each: { channel: string; language: string }) => each.channel === channel && each.language === language,
    )
  expect(state(blog.id, 'en')).toMatchObject({ planned: null, sent: { times: 1, changed: true } })
  expect(state(linkedIn.id, 'en')).toMatchObject({ hold: true, planned: { day: tomorrow() } })
  const { items: sends } = await read(page, `/entries/${id}/releases/en/${blog.id}/sends`)
  expect(sends).toHaveLength(1)
  expect(JSON.stringify(sends[0].copy)).toContain('We open at eight.')
  expect(JSON.stringify(sends[0].copy)).not.toContain('The café opens with us.')
  const french = await read(page, `/entries/${id}?language=fr`)
  expect(french.values).toMatchObject({ title: 'Horaires de printemps' })
})

test('a birthday added on a person is found on the calendar of the home screen, and leads back to them', async ({
  page,
}) => {
  const people = await addType(page, {
    name: 'Person',
    plural: 'People',
    color: 'pink',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Birthday', kind: 'date' },
    ],
    calendar: true,
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const day = new Date(Date.now() + 5 * 86_400_000)
  const soon = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(day)
  const born = `1990-${soon.slice(5)}`

  await page.goto('/t/person')
  await page.getByPlaceholder(/^New person/).fill('Ada')
  await page.keyboard.press('Enter')
  await page.getByRole('link', { name: 'Ada' }).click()
  await button(page, 'Add Birthday').click()
  await page.getByLabel('Birthday', { exact: true }).fill(born)
  await page.keyboard.press('Enter')
  await saved(page)

  await page.goto('/')
  const widget = page
    .locator('[data-widget]')
    .filter({ has: page.getByRole('heading', { name: 'Calendar', exact: true }) })
  const said = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${soon}T00:00:00Z`))
  await widget.getByRole('button', { name: new RegExp(`^${said}(,|$)`) }).click()
  await expect(widget.getByRole('link', { name: 'Ada' })).toBeVisible()
  await widget.getByRole('link', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
  await page.goto(`/calendar?month=${soon.slice(0, 7)}`)
  const list = page.locator(`section[aria-labelledby="day-${soon}"]`)
  await list.getByRole('link', { name: 'Ada' }).click()
  await expect(page.getByRole('heading', { name: 'Ada', level: 1 })).toBeVisible()

  const { items } = await read(page, `/entries?type=${people.id}`)
  expect(items).toHaveLength(1)
  expect(items[0].values).toMatchObject({ name: 'Ada', birthday: born })
  const month = await read(page, `/calendar?from=${soon}&to=${soon}`)
  expect(JSON.stringify(month)).toContain(items[0].id)
})

/**
 * The aims of "Ease of use" in docs/phase-2.md, for a post like the one the Blog post template makes. Each fails the
 * test once it is passed, as the size of the first page does.
 */
const aims = {
  // One screen of 1280 × 900: everything above the story. It was 770 px when step 9 met it.
  wide: 900,
  // Half of the 1,900 px it was is the aim, and not met: step 9 says why. Until it is, what was accepted then, 1,486 px,
  // with a tenth more.
  phone: 1650,
  // Planning three channels in two languages: under ten. It was 5 when step 9 met it.
  clicks: 9,
}

/** A post like the one the Blog post template makes, written in English and French, going to three channels. */
async function addPost(page: Page) {
  const channels = []
  for (const name of ['Blog', 'LinkedIn', 'Newsletter'])
    channels.push(await addChannel(page, { name, formatted: name !== 'LinkedIn' }))
  const people = await addType(page, {
    name: 'Person',
    plural: 'People',
    fields: [{ name: 'Name', kind: 'text', title: true, shared: true }],
  })
  const ada = await addEntry(page, people, { name: 'Ada Mensah' })
  const posts = await addType(page, {
    name: 'Blog post',
    plural: 'Blog posts',
    languages: true,
    language: 'en',
    sending: true,
    channels: channels.map(({ id }) => ({ id })),
    fields: [
      { name: 'Title', kind: 'text', title: true, required: true, inList: true, shared: true, perLanguage: true },
      { name: 'Slug', kind: 'text', shared: true },
      { name: 'Summary', kind: 'long_text', shared: true, perLanguage: true },
      { name: 'Body', kind: 'rich_text', shared: true, perLanguage: true },
      {
        name: 'Category',
        kind: 'choice',
        inList: true,
        shared: true,
        options: ['News', 'Guide', 'Behind the scenes'].map(name => ({ name })),
      },
      { name: 'Tags', kind: 'tags', inList: true, shared: true },
      { name: 'Author', kind: 'link', to: [people.id], shared: true },
      { name: 'Date', kind: 'date', inList: true, shared: true },
      { name: 'Cover image', kind: 'file', shared: true },
    ],
  })
  const file = await picture(page, 'cafe.png', 600)
  const uploaded = await page.request.post(`/api/v1/files?name=${file.name}`, { data: file.buffer })
  expect(uploaded.status(), await uploaded.text()).toBe(201)
  const news = posts.fields.find((each: { key: string }) => each.key === 'category').options[0].id
  const post = await addEntry(page, posts, {
    title: 'Spring opening hours',
    slug: 'spring-opening-hours',
    summary: 'We open earlier from April, and the café opens with us.',
    body: 'From the first of April, we open at **eight**, an hour earlier than in winter.\n\nThe café opens with us, with coffee and fresh bread from the bakery on the quay.\n\nLate evenings stay on Thursdays, until nine.',
    category: news,
    tags: ['hours', 'café'],
    author: [ada.id],
    date: '2027-03-25',
    cover_image: [(await uploaded.json()).id],
  })
  const fr = await read(page, `/entries/${post.id}?language=fr`)
  const french = await page.request.patch(`/api/v1/entries/${post.id}?language=fr`, {
    data: {
      marker: fr.marker,
      values: {
        title: 'Horaires de printemps',
        summary: 'Nous ouvrons plus tôt à partir d’avril, et le café aussi.',
        body: 'À partir du 1er avril, nous ouvrons à **huit** heures, une heure plus tôt qu’en hiver.\n\nLe café ouvre avec nous.\n\nLes nocturnes restent le jeudi, jusqu’à vingt et une heures.',
      },
    },
  })
  expect(french.status(), await french.text()).toBe(200)
  return post.id as string
}

/** Where the story starts, from the top of the page: what is above it is the entry itself. */
async function aboveStory(page: Page) {
  const story = page.locator('[data-slot=story]')
  await expect(story).toBeVisible()
  // Pictures and fonts that come late would move it.
  await page.waitForLoadState('networkidle')
  await expect(page.locator('main img[src]').first()).toBeVisible()
  return story.evaluate(each => Math.round(each.getBoundingClientRect().top + window.scrollY))
}
const height = (page: Page) =>
  page.evaluate(() =>
    Math.max(document.scrollingElement!.scrollHeight, document.querySelector('main')?.scrollHeight ?? 0),
  )

test('the post of Ease of use stays within its aims, wide and on a phone, and is planned in few clicks', async ({
  page,
}) => {
  const id = await addPost(page)

  await page.goto(`/entries/${id}`)
  const english = await aboveStory(page)
  console.log(`A post in English, wide: ${english} px above the story, ${await height(page)} px in all`)
  expect(english, 'px above the story, in English on a wide screen').toBeLessThanOrEqual(aims.wide)

  // French shows only what can be translated, and one line for the rest.
  await page.goto(`/entries/${id}?language=fr`)
  await expect(page.getByText(/^Slug, Category, Tags, Author, Date, and Cover image are the same/)).toBeVisible()
  const french = await aboveStory(page)
  console.log(`The same in French, wide: ${french} px above the story, ${await height(page)} px in all`)
  expect(french, 'px above the story, in French on a wide screen').toBeLessThanOrEqual(aims.wide)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/entries/${id}`)
  await aboveStory(page)
  const phone = await height(page)
  console.log(`A post in English on a phone: ${phone} px`)
  expect(phone, 'px on a phone').toBeLessThanOrEqual(aims.phone)

  // Planning it on three channels in two languages, counting every click.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/entries/${id}`)
  let clicks = 0
  const click = async (target: Locator) => {
    clicks++
    await target.click()
  }
  await click(button(where(page), 'Plan every channel in English'))
  await click(page.getByRole('menuitem', { name: /^Tomorrow/ }))
  await expect(page.getByRole('button', { name: /^Newsletter, English: Planned/ })).toBeVisible()
  await click(button(where(page), 'All languages'))
  await click(button(where(page), 'Plan every channel in French'))
  await click(page.getByRole('menuitem', { name: /^Tomorrow/ }))
  await expect(page.getByRole('button', { name: /^Newsletter, French: Planned/ })).toBeVisible()
  console.log(`Planning it on three channels in two languages: ${clicks} clicks`)
  expect(clicks, 'clicks to plan').toBeLessThanOrEqual(aims.clicks)
  const { releases } = await read(page, `/entries/${id}/releases`)
  expect(releases.filter((each: { planned: { day: string } | null }) => each.planned?.day === tomorrow())).toHaveLength(
    6,
  )
})

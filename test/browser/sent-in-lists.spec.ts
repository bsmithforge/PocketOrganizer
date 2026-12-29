import { expect, type Page, test } from '@playwright/test'
import { addChannel, addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  // The install may have been set up in another zone. Days are worked out in Paris.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  // Back to one language, so that the next test starts as the first did.
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Languages of the list' })
const views = (page: Page) => page.getByRole('navigation', { name: 'Views' })
/** The names in a list, from top to bottom. */
const names = (page: Page) => page.getByRole('table').getByRole('cell').getByRole('link')
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name }) })
const day = (plus: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + plus * 86_400_000))

/** The marker of a cell as it is now, which is 0 until someone changes it. */
async function markerOf(page: Page, entry: string, language: string, channel: string) {
  const { releases } = await (await page.request.get(`/api/v1/entries/${entry}/releases`)).json()
  return (releases.find(
    (each: { language: string; channel: string }) => each.language === language && each.channel === channel,
  )?.marker ?? 0) as number
}
async function plan(page: Page, entry: string, language: string, channel: string, plus: number) {
  const marker = await markerOf(page, entry, language, channel)
  const answer = await page.request.patch(`/api/v1/entries/${entry}/releases/${language}/${channel}`, {
    data: { marker, planned: day(plus) },
  })
  expect(answer.status(), await answer.text()).toBe(200)
}
async function writeFrench(page: Page, id: string, values: object) {
  const { marker } = await (await page.request.get(`/api/v1/entries/${id}?language=fr`)).json()
  const done = await page.request.patch(`/api/v1/entries/${id}?language=fr`, { data: { marker, values } })
  expect(done.status(), await done.text()).toBe(200)
}

/**
 * Posts that go to LinkedIn and a blog, in English and French. On LinkedIn in French, Tide is planned in two days,
 * Harbour in six, Lighthouse in twelve, Old three days ago (so it is due), and Plain has no plan.
 * Sent is only in English, and went out on LinkedIn.
 */
async function setUp(page: Page) {
  const linkedin = await addChannel(page, { name: 'LinkedIn' })
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: linkedin.id }, { id: blog.id }],
    fields: [{ name: 'Name', kind: 'text', title: true, perLanguage: true }],
  })
  const add = async (name: string, french?: string) => {
    const entry = await addEntry(page, type, { name })
    if (french) await writeFrench(page, entry.id, { name: french })
    return entry
  }
  const tide = await add('Tide', 'Marée')
  const harbour = await add('Harbour', 'Port')
  const lighthouse = await add('Lighthouse', 'Phare')
  const old = await add('Old', 'Ancien')
  const sent = await add('Sent')
  await add('Plain', 'Simple')
  await plan(page, tide.id, 'fr', linkedin.id, 2)
  await plan(page, tide.id, 'en', linkedin.id, 5)
  await plan(page, harbour.id, 'fr', linkedin.id, 6)
  await plan(page, lighthouse.id, 'fr', linkedin.id, 12)
  await plan(page, old.id, 'fr', linkedin.id, -3)
  await plan(page, sent.id, 'en', linkedin.id, 1)
  const marker = await markerOf(page, sent.id, 'en', linkedin.id)
  const done = await page.request.post(`/api/v1/entries/${sent.id}/releases/en/${linkedin.id}/sends`, {
    data: { marker },
  })
  expect(done.status(), await done.text()).toBe(201)
  return { type, linkedin, blog }
}

test('a plan previews and opens in its own language, from home or either part of the calendar', async ({ page }) => {
  const { type } = await setUp(page)
  const { items } = await (await page.request.get(`/api/v1/entries?type=${type.id}&text=Tide`)).json()
  const tide = items[0]
  const french = `/entries/${tide.id}?language=fr`
  const preview = page.locator('[data-card="peek"] [data-slot="card-title"]')
  await page.goto('/')
  const todo = page.locator('[data-widget="to_send"]')
  const englishLink = todo.locator(`a[href="/entries/${tide.id}"]`)
  await englishLink.hover()
  await expect(preview).toHaveText('Tide')
  const frenchLink = todo.locator(`a[href="${french}"]`)
  await frenchLink.hover()
  await expect(preview).toHaveText('Marée')
  await frenchLink.click()
  await expect(page).toHaveURL(french)
  await page.goBack()
  await expect(frenchLink).toBeFocused()

  const month = `/calendar?month=${day(2).slice(0, 7)}`
  await page.goto(month)
  const links = page.locator(`main a[href="${french}"]`)
  await expect(links).toHaveCount(2)
  await links.last().focus()
  await expect(preview).toHaveText('Marée')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(french)
  await page.goBack()
  await expect(page).toHaveURL(month)
  await expect(links.last()).toBeFocused()

  await page.goto('/t/post?language=fr')
  await button(page, 'Cards').click()
  const card = page.locator('[data-card="tile"]').getByRole('link', { name: 'Marée' })
  await expect(card).toHaveAttribute('href', french)
  await card.click()
  await expect(page).toHaveURL(french)
})

test('a list has a column for each channel, in the language it is shown in', async ({ page }) => {
  await setUp(page)
  await page.goto('/t/post')
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader', { name: 'LinkedIn, English' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'Blog, English' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'LinkedIn, French' })).toHaveCount(0)
  await expect(row(page, 'Tide').getByRole('cell').nth(2)).toHaveText(/^LinkedIn, English: Planned \w+ \d+(, \d{4})?$/)
  await expect(row(page, 'Tide').getByRole('cell').nth(3)).toHaveText('Blog, English: Not planned')
  await expect(row(page, 'Sent').getByRole('cell').nth(2)).toHaveText(/^LinkedIn, English: Sent \w+ \d+(, \d{4})?$/)
  await expect(row(page, 'Plain').getByRole('cell').nth(2)).toHaveText('LinkedIn, English: Not planned')

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(table.getByRole('columnheader', { name: 'LinkedIn, French' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'Blog, French' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'LinkedIn, English' })).toHaveCount(0)
  await expect(row(page, 'Marée').getByRole('cell').nth(2)).toHaveText(/^LinkedIn, French: Planned \w+ \d+(, \d{4})?$/)
  await expect(row(page, 'Ancien').getByRole('cell').nth(2)).toHaveText(
    /^LinkedIn, French: Due since \w+ \d+(, \d{4})?$/,
  )
  await expect(row(page, 'Simple').getByRole('cell').nth(2)).toHaveText('LinkedIn, French: Not planned')
  // Written in English only, so there is nothing to send in French yet.
  await expect(row(page, 'Sent').getByRole('cell').nth(2)).toHaveText('LinkedIn, French: No text yet')

  // On a phone there are no column heads, so each state says which channel it is about.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row(page, 'Simple').getByText('LinkedIn, French:')).toBeVisible()
})

test('LinkedIn in French planned in the next 7 days takes a few clicks, and is kept as a view', async ({ page }) => {
  await setUp(page)
  await page.goto('/t/post')
  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(names(page)).toHaveCount(6)

  await button(page, 'Filter').click()
  const first = page.getByRole('group', { name: 'Condition 1' })
  await first.getByLabel('Field').selectOption('LinkedIn, French')
  await first.getByLabel('How to compare').selectOption('is planned in the next')
  await first.getByLabel('What LinkedIn, French is compared with').fill('7')
  // Not Lighthouse, which is twelve days away, and not Ancien, which is past.
  await expect.poll(async () => (await names(page).allTextContents()).sort()).toEqual(['Marée', 'Port'])

  await button(page, 'Save as a new view').click()
  await page.getByLabel('Name of the view', { exact: true }).fill('Soon on LinkedIn')
  await button(page, 'Save the view').click()
  const saved = views(page).getByRole('link', { name: 'Soon on LinkedIn' })
  await expect(saved).toHaveAttribute('aria-current', 'page')
  await expect(saved).toBeFocused()
  // Still in French, where it was made.
  await expect(tabs(page).getByRole('link', { name: 'French' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('table').getByRole('columnheader', { name: 'LinkedIn, French' })).toBeVisible()
  await expect.poll(async () => (await names(page).allTextContents()).sort()).toEqual(['Marée', 'Port'])

  // From the tab of the list, in French, the view still holds the same two.
  await page.goto('/t/post')
  await expect(names(page)).toHaveCount(6)
  await views(page).getByRole('link', { name: 'Soon on LinkedIn' }).click()
  await expect(views(page).getByRole('link', { name: 'Soon on LinkedIn' })).toHaveAttribute('aria-current', 'page')
  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect.poll(async () => (await names(page).allTextContents()).sort()).toEqual(['Marée', 'Port'])
  await expect(page.getByRole('table').getByRole('columnheader', { name: 'LinkedIn, French' })).toBeVisible()
  await button(page, 'Filter 1').click()
  await expect(page.getByLabel('Field')).toHaveValue(/^channel:.*:fr$/)
  await expect(page.getByLabel('What LinkedIn, French is compared with')).toHaveValue('7')
})

test('a list is grouped by what a channel says, with how many are in each group', async ({ page }) => {
  await setUp(page)
  await page.goto('/t/post?language=fr')
  await button(page, 'Group').click()
  await page.getByLabel('Group by').selectOption('LinkedIn, French')
  await expect(page.getByRole('rowheader')).toHaveText(['Due 1', 'Planned 3', 'Not planned 1', 'No text yet 1'])
  await expect(page.getByLabel('Direction').locator('option:checked')).toHaveText('Due first')
  await expect(names(page)).toHaveCount(6)
  await expect(row(page, 'Ancien')).toBeVisible()
  await expect(row(page, 'Simple')).toBeVisible()
})

test('clicking the head of a channel sorts by when it is planned, soonest first', async ({ page }) => {
  await setUp(page)
  await page.goto('/t/post?language=fr')
  const head = page.getByRole('columnheader', { name: 'LinkedIn, French' })
  await head.getByRole('button').click()
  await expect(head).toHaveAttribute('aria-sort', 'ascending')
  // Past, then the days to come. What has no plan is last.
  await expect
    .poll(async () => (await names(page).allTextContents()).slice(0, 4))
    .toEqual(['Ancien', 'Marée', 'Port', 'Phare'])

  await head.getByRole('button').click()
  await expect(head).toHaveAttribute('aria-sort', 'descending')
  await expect
    .poll(async () => (await names(page).allTextContents()).slice(0, 4))
    .toEqual(['Phare', 'Port', 'Marée', 'Ancien'])

  // The panel says the same, and can turn it around.
  await button(page, 'Sort 1').click()
  await expect(page.getByLabel('Sort by')).toHaveText(/LinkedIn, French/)
  await page.getByLabel('Direction').selectOption('Soonest first')
  await expect(head).toHaveAttribute('aria-sort', 'ascending')
  await expect
    .poll(async () => (await names(page).allTextContents()).slice(0, 4))
    .toEqual(['Ancien', 'Marée', 'Port', 'Phare'])
})

test('where an entry goes is text in a list until someone reaches for it, then the same menu as on its page', async ({
  page,
  browser,
}) => {
  const channel = await addChannel(page, { name: 'Quick Blog' })
  const type = await addType(page, {
    name: 'Article',
    plural: 'Articles',
    sending: true,
    channels: [{ id: channel.id }],
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  const entry = await addEntry(page, type, { name: 'Winter hours' })
  await addEntry(page, type, { name: 'Spring hours' })
  const releases = async () => (await (await page.request.get(`/api/v1/entries/${entry.id}/releases`)).json()).releases
  await page.goto('/t/article')
  const row = page.getByRole('row').filter({ hasText: 'Winter hours' })
  // At rest it is text, and no row has a menu yet.
  await expect(page.locator('[data-slot="channel-state"]')).toHaveCount(0)
  await row.getByRole('button', { name: 'Change Quick Blog, now Not planned' }).click()
  const menu = page.getByRole('menu', { name: 'Quick Blog' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem')).toContainText([
    'Today',
    'Tomorrow',
    'Another day or time…',
    'Mark sent',
    'Not going',
    'Text and what went out…',
  ])
  await menu.getByRole('menuitem', { name: 'Tomorrow' }).click()
  await expect
    .poll(releases)
    .toMatchObject([{ channel: channel.id, going: true, planned: { day: expect.any(String) } }])
  const state = row.getByRole('button', { name: /^Quick Blog: Planned/ })
  await expect(state).toBeVisible()
  // Only the cell that was reached has a menu.
  await expect(page.locator('[data-slot="channel-state"]')).toHaveCount(1)

  // By keyboard: Enter opens it, Escape goes back, and Not going says so with Undo.
  await state.focus()
  await page.keyboard.press('Enter')
  await expect(menu.getByRole('menuitem', { name: 'Today' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(state).toBeFocused()
  await page.keyboard.press('Enter')
  await menu.getByRole('menuitem', { name: 'Not going' }).click()
  await expect(page.getByRole('status').filter({ hasText: "Quick Blog won't go out." })).toBeVisible()
  await expect.poll(releases).toMatchObject([{ channel: channel.id, going: false, planned: null }])
  await expect(row.getByRole('button', { name: 'Quick Blog: Not going' })).toBeVisible()
  await page
    .getByRole('status')
    .filter({ hasText: "Quick Blog won't go out." })
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect
    .poll(releases)
    .toMatchObject([{ channel: channel.id, going: true, planned: { day: expect.any(String) } }])
  // Once it is back, so is the focus, and the menu is gone.
  await expect(state).toBeFocused()
  await expect(menu).toHaveCount(0)

  // Reached by keyboard from the start.
  const other = page.getByRole('row').filter({ hasText: 'Spring hours' })
  await other.getByRole('button', { name: 'Change Quick Blog, now Not planned' }).focus()
  await page.keyboard.press('Enter')
  await expect(menu.getByRole('menuitem', { name: 'Today' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(other.getByRole('button', { name: 'Quick Blog: Not planned' })).toBeFocused()

  // On a phone, the state names its channel.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(row.getByText('Quick Blog:', { exact: true })).toBeVisible()
  await expect(other.getByText('Quick Blog:', { exact: true })).toBeVisible()

  // Someone who may not plan sees only the words.
  const viewer = await invite(page, browser, 'Vi', { role: 'viewer', usual: 'view' })
  try {
    await viewer.goto('/t/article')
    await expect(viewer.getByRole('row').filter({ hasText: 'Winter hours' })).toContainText('Planned')
    await expect(viewer.getByRole('button', { name: /^Change Quick Blog/ })).toHaveCount(0)
    await expect(viewer.locator('[data-slot="channel-state"]')).toHaveCount(0)
  } finally {
    await viewer.context().close()
    await removeOthers(page)
  }
})

import { expect, type Locator, type Page, test } from '@playwright/test'
import { fromMenu, line } from './lines.ts'
import { addChannel, addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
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

const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true })
const bar = (page: Page) => page.getByRole('region', { name: 'Chosen entries' })
const dialog = (page: Page) => page.getByRole('dialog')
/** The names in a list, from top to bottom. */
const names = (page: Page) => page.getByRole('table').getByRole('cell').getByRole('link')
const box = (page: Page, name: string) => page.getByRole('checkbox', { name: `Choose ${name}`, exact: true })

const title = { name: 'Name', kind: 'text', title: true }

async function addNotes(page: Page, count: number, fields: object[] = []) {
  const type = await addType(page, {
    name: 'Note',
    plural: 'Notes',
    fields: [title, { name: 'Remark', kind: 'text' }, { name: 'Moods', kind: 'tags' }, ...fields],
  })
  const entries: { id: string; marker: string }[] = []
  for (let i = 1; i <= count; i++)
    entries.push(await addEntry(page, type, { name: `Note ${String(i).padStart(3, '0')}`, moods: ['calm'] }))
  return { type, entries }
}

/** Changes an entry the way another person would, after the list was shown. */
async function touch(page: Page, id: string, values: object) {
  const { marker } = await (await page.request.get(`/api/v1/entries/${id}`)).json()
  const done = await page.request.patch(`/api/v1/entries/${id}`, { data: { marker, values } })
  expect(done.status(), await done.text()).toBe(200)
}
const valuesOf = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/v1/entries/${id}`)).json()).values

async function change(page: Page, field: string, how: string | undefined, value?: string) {
  await button(bar(page), 'Change').click()
  await dialog(page).getByLabel('Field', { exact: true }).selectOption({ label: field })
  if (how) await dialog(page).getByLabel('How', { exact: true }).selectOption({ label: how })
  if (value !== undefined) await dialog(page).getByLabel(`Value of ${field}`).fill(value)
}

test('changing 100 entries says exactly which ones stayed as they were, and why', async ({ page }) => {
  const { entries } = await addNotes(page, 100)
  await page.goto('/t/note')
  await expect(names(page)).toHaveCount(50)
  await button(page, 'Show more').click()
  await expect(names(page)).toHaveCount(100)
  await expect(bar(page)).toHaveCount(0)

  await page.getByRole('checkbox', { name: 'Choose all shown' }).first().check()
  await expect(bar(page).getByText('100 chosen')).toBeVisible()
  await expect(bar(page).getByText('You can choose up to 100 at once.')).toBeVisible()

  // Someone else changes three of them while this list is open.
  await touch(page, entries[3]!.id, { remark: 'late' })
  await touch(page, entries[40]!.id, { remark: 'late' })
  await touch(page, entries[99]!.id, { remark: 'late' })

  await change(page, 'Remark', 'Set to', 'Checked')
  await button(dialog(page), 'Change').click()
  await expect(dialog(page)).toHaveCount(0)

  const status = bar(page).getByRole('status')
  await expect(status).toHaveText('Changed 97 entries. 3 stayed as they were:')
  await expect(status).toBeFocused()
  const stayed = bar(page).getByRole('listitem')
  await expect(stayed).toHaveCount(3)
  await expect(stayed).toHaveText([
    // In the order of the list, newest first.
    'Note 100: Someone changed it after the list was shown.',
    'Note 041: Someone changed it after the list was shown.',
    'Note 004: Someone changed it after the list was shown.',
  ])
  // Nothing is claimed that did not happen.
  for (const [i, each] of entries.entries())
    expect((await valuesOf(page, each.id)).remark, `entry ${i + 1}`).toBe([3, 40, 99].includes(i) ? 'late' : 'Checked')
  // They are still chosen, and a name leads to its entry.
  await expect(bar(page).getByText('100 chosen')).toBeVisible()
  await stayed.last().getByRole('link').click()
  await expect(page.getByText('Note 004').first()).toBeVisible()
})

test('shift-click chooses everything between two, and the header box chooses all or none', async ({ page }) => {
  await addNotes(page, 8)
  await page.goto('/t/note')
  const all = page.getByRole('checkbox', { name: 'Choose all shown' }).first()
  await box(page, 'Note 002').click()
  await box(page, 'Note 005').click({ modifiers: ['Shift'] })
  await expect(bar(page).getByText('4 chosen')).toBeVisible()
  const chosen = async () =>
    await page
      .getByRole('checkbox', { checked: true })
      .evaluateAll(all => all.map(each => each.getAttribute('aria-label')))
  expect((await chosen()).sort()).toEqual(['Choose Note 002', 'Choose Note 003', 'Choose Note 004', 'Choose Note 005'])
  await expect(all).toHaveJSProperty('indeterminate', true)
  // Shift on one that is chosen, from the last click, takes everything between off.
  await box(page, 'Note 003').click({ modifiers: ['Shift'] })
  await expect(bar(page).getByText('1 chosen')).toBeVisible()
  await all.check()
  await expect(bar(page).getByText('8 chosen')).toBeVisible()
  await expect(bar(page).getByRole('button', { name: 'Choose all shown' })).toHaveCount(0)
  await button(bar(page), 'Choose none').click()
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
})

test('a tag is added to all chosen, and taken out of them', async ({ page }) => {
  const { entries } = await addNotes(page, 4)
  await page.goto('/t/note')
  await box(page, 'Note 001').click()
  await box(page, 'Note 003').click()
  await change(page, 'Moods', 'Add', 'bright')
  // The tag input takes Enter as "add this tag", so the form isn't sent by it.
  await dialog(page).getByLabel('Value of Moods').press('Enter')
  await button(dialog(page), 'Change').click()
  await expect(bar(page).getByRole('status')).toHaveText('Changed 2 entries.')
  expect((await valuesOf(page, entries[0]!.id)).moods).toEqual(['calm', 'bright'])
  expect((await valuesOf(page, entries[1]!.id)).moods).toEqual(['calm'])

  await change(page, 'Moods', 'Take out', 'calm')
  await dialog(page).getByLabel('Value of Moods').press('Enter')
  await button(dialog(page), 'Change').click()
  await expect(bar(page).getByRole('status')).toHaveText('Changed 2 entries.')
  expect((await valuesOf(page, entries[0]!.id)).moods).toEqual(['bright'])
  expect((await valuesOf(page, entries[2]!.id)).moods).toEqual(['bright'])
  expect((await valuesOf(page, entries[3]!.id)).moods).toEqual(['calm'])

  await change(page, 'Moods', 'Empty it')
  await button(dialog(page), 'Change').click()
  await expect(bar(page).getByRole('status')).toHaveText('Changed 2 entries.')
  expect((await valuesOf(page, entries[0]!.id)).moods ?? []).toEqual([])
})

test('delete takes the chosen out of the list, and undo brings them back', async ({ page }) => {
  await addNotes(page, 5)
  await page.goto('/t/note')
  await box(page, 'Note 002').click()
  await box(page, 'Note 004').click()
  // What goes to the trash can come back, so nothing asks first.
  await button(bar(page), 'Delete').click()
  await expect(dialog(page)).toHaveCount(0)
  const status = bar(page).getByRole('status')
  await expect(status).toHaveText('Deleted 2 entries. They are in the trash.')
  await expect(status).toBeFocused()
  await expect(names(page)).toHaveCount(3)
  await expect(page.getByRole('link', { name: 'Note 002' })).toHaveCount(0)
  await button(bar(page), 'Undo').click()
  await expect(status).toHaveText('Restored 2 entries.')
  await expect(names(page)).toHaveCount(5)
  await expect(bar(page).getByText('2 chosen')).toBeVisible()
})

test('mark sent records all at once, names the one with an empty required field, and undo takes them back', async ({
  page,
}) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [title, { name: 'Hashtags', kind: 'text', required: true, shared: true }],
  })
  const tide = await addEntry(page, type, { name: 'Tide', hashtags: '#sea' })
  const gone = await addEntry(page, type, { name: 'Harbour' })
  await page.goto('/t/post')
  await page.getByRole('checkbox', { name: 'Choose all shown' }).check()
  await button(bar(page), 'Mark sent').click()
  await expect(dialog(page)).toContainText('Mark 2 entries sent')
  await expect(dialog(page).getByLabel('Where it went')).toHaveValue(/.+/)
  await expect(dialog(page).getByLabel('Where it went').locator('option:checked')).toHaveText('Blog')
  await dialog(page).getByLabel('Note').fill('Posted by hand')
  await button(dialog(page), 'Mark sent').click()
  const status = bar(page).getByRole('status')
  // Nothing asks first. The bar says what was empty, beside Undo, and each send remembers it.
  await expect(status).toHaveText('Marked 2 entries as sent. 1 was recorded with needed fields empty:')
  await expect(status).toBeFocused()
  await expect(bar(page).getByRole('listitem')).toHaveText('Harbour: Empty then: Hashtags')
  const sends = async (id: string) =>
    (await (await page.request.get(`/api/v1/entries/${id}/releases/en/${blog.id}/sends`)).json()).items
  expect(await sends(tide.id)).toHaveLength(1)
  const [kept] = await sends(gone.id)
  expect(kept.missing.map((each: { name: string }) => each.name)).toEqual(['Hashtags'])
  expect(kept.note).toBe('Posted by hand')

  await page.keyboard.press('Tab')
  await expect(button(bar(page), 'Undo')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status).toHaveText('Undid marking 2 entries as sent.')
  expect(await sends(tide.id)).toHaveLength(0)
  expect(await sends(gone.id)).toHaveLength(0)
  await expect(button(bar(page), 'Undo')).toHaveCount(0)
})

test("plan gives the same cell of each a day and time, and names the one that isn't going", async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [title, { name: 'Words', kind: 'text' }],
  })
  const tide = await addEntry(page, type, { name: 'Tide' })
  const harbour = await addEntry(page, type, { name: 'Harbour' })
  const reef = await addEntry(page, type, { name: 'Reef' })
  const cell = (id: string) => `/api/v1/entries/${id}/releases/en/${blog.id}`
  expect((await page.request.patch(cell(harbour.id), { data: { marker: 0, hold: true, text: 'Own' } })).status()).toBe(
    200,
  )
  expect((await page.request.patch(cell(reef.id), { data: { marker: 0, going: false } })).status()).toBe(200)
  const planOf = async (id: string) =>
    (await (await page.request.get(`/api/v1/entries/${id}/releases`)).json()).releases.find(
      (each: { channel: string }) => each.channel === blog.id,
    )
  await page.goto('/t/post')
  await page.getByRole('checkbox', { name: 'Choose all shown' }).check()
  await button(bar(page), 'Plan…').click()
  await expect(dialog(page)).toContainText('Plan 3 entries')
  await expect(dialog(page).getByLabel('Where it goes').locator('option:checked')).toHaveText('Blog')
  await expect(button(dialog(page), 'No plan')).toHaveCount(0)
  // The usual days are one click, and any other is typed day first.
  await button(dialog(page), 'Tomorrow').click()
  await expect(button(dialog(page), 'Tomorrow')).toHaveAttribute('aria-pressed', 'true')
  await dialog(page).getByLabel('Day').fill('2027-02-03')
  await expect(button(dialog(page), 'Tomorrow')).toHaveAttribute('aria-pressed', 'false')
  await button(dialog(page), 'Add time').click()
  await dialog(page).getByLabel('Time', { exact: true }).fill('09:30')
  await dialog(page).getByLabel('Day').press('Enter')
  const status = bar(page).getByRole('status')
  await expect(status).toHaveText('Planned 2 entries. 1 stayed as it was:')
  await expect(status).toBeFocused()
  await expect(bar(page).getByRole('listitem')).toHaveText("Reef: It doesn't go to that channel.")
  expect(await planOf(tide.id)).toMatchObject({ planned: { day: '2027-02-03', at: expect.any(String) } })
  expect(await planOf(harbour.id)).toMatchObject({ planned: { day: '2027-02-03' }, hold: true, text: 'Own' })
  expect((await planOf(reef.id)).planned).toBeNull()

  // The list shows the plans, so taking them away is one step.
  await button(bar(page), 'Plan…').click()
  await button(dialog(page), 'No plan').click()
  await expect(status).toHaveText('Planned 2 entries. 1 stayed as it was:')
  expect((await planOf(tide.id)).planned).toBeNull()
})

test('a channel is planned in every language at once, and each card speaks for its own language', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    languages: true,
    language: 'en',
    channels: [{ id: blog.id }],
    fields: [title],
  })
  const tide = await addEntry(page, type, { name: 'Tide' })
  const reef = await addEntry(page, type, { name: 'Reef' })
  const moon = await addEntry(page, type, { name: 'Moon' })
  const releases = async (id: string) =>
    (await (await page.request.get(`/api/v1/entries/${id}/releases`)).json()).releases as {
      language: string
      planned: { day: string } | null
    }[]
  const plannedIn = async (id: string) =>
    (await releases(id)).flatMap(each => (each.planned ? [each.language] : [])).toSorted()
  // Moon goes out in English only.
  const cell = `/api/v1/entries/${moon.id}/releases/en/${blog.id}`
  const later = new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() + 10 * 86_400_000))
  expect((await page.request.patch(cell, { data: { marker: 0, planned: later } })).status()).toBe(200)

  await page.goto('/t/post')
  await box(page, 'Tide').check()
  await box(page, 'Reef').check()
  await button(bar(page), 'Plan…').click()
  const where = dialog(page).getByLabel('Where it goes')
  await expect(where.locator('option')).toHaveText(['Blog, every language', 'Blog, English', 'Blog, French'])
  await expect(where.locator('option:checked')).toHaveText('Blog, English')
  await where.selectOption({ label: 'Blog, every language' })
  await button(dialog(page), 'Tomorrow').click()
  await button(dialog(page), 'Plan').click()
  await expect(bar(page).getByRole('status')).toHaveText('Planned 2 entries.')
  expect(await plannedIn(tide.id)).toEqual(['en', 'fr'])
  expect(await plannedIn(reef.id)).toEqual(['en', 'fr'])

  // In French, each card speaks of French: Tide's is planned before it is written, and Moon has no plan there.
  await page.goto('/t/post?language=fr')
  await button(page, 'Cards').click()
  const card = (name: string) => page.locator('[data-card]').filter({ hasText: name })
  await expect(card('Tide')).toContainText("French isn't written yet")
  await expect(card('Moon')).toBeVisible()
  await expect(card('Moon')).not.toContainText('Planned')
  // In English, Tide's card still says French isn't written yet, and Moon's speaks of its English plan.
  await page.goto('/t/post')
  await expect(card('Tide')).toContainText("French isn't written yet")
  await expect(card('Moon')).toContainText('Planned for Blog')
})

test('a yes-or-no starts with neither when changing several, so Change sets only what was chosen', async ({ page }) => {
  const { entries } = await addNotes(page, 2, [{ name: 'Live', kind: 'toggle' }])
  for (const each of entries) await touch(page, each.id, { live: true })
  await page.goto('/t/note')
  await page.getByRole('checkbox', { name: 'Choose all shown' }).check()
  await change(page, 'Live', undefined)
  const yes = dialog(page).getByRole('radio', { name: 'Yes' })
  const no = dialog(page).getByRole('radio', { name: 'No' })
  await expect(yes).not.toBeChecked()
  await expect(no).not.toBeChecked()
  await expect(button(dialog(page), 'Change')).toBeDisabled()
  await dialog(page).getByText('No', { exact: true }).click()
  await expect(no).toBeChecked()
  await button(dialog(page), 'Change').click()
  await expect(bar(page).getByRole('status')).toHaveText('Changed 2 entries.')
  for (const each of entries) expect((await valuesOf(page, each.id)).live).toBe(false)
})

test('the bar for several never hides the end of the list', async ({ page }) => {
  await addNotes(page, 8)
  await page.setViewportSize({ width: 1280, height: 600 })
  await page.goto('/t/note')
  await expect(names(page)).toHaveCount(8)
  // At the very end of the page, the last row is on screen.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const last = page.getByRole('table').getByRole('row').last()
  await last.getByRole('checkbox').check()
  await expect(bar(page)).toBeVisible()
  const clear = async () => {
    const row = (await last.boundingBox())!
    const under = (await bar(page).boundingBox())!
    return row.y + row.height <= under.y
  }
  await expect.poll(clear).toBe(true)
  // Nor once it has grown to say what happened.
  await change(page, 'Remark', undefined, 'Calm')
  await button(dialog(page), 'Change').click()
  await expect(bar(page).getByRole('status')).toHaveText('Changed 1 entry.')
  await expect.poll(clear).toBe(true)
})

test('duplicate from the bar and from the page of an entry', async ({ page }) => {
  const type = await addType(page, {
    name: 'Note',
    plural: 'Notes',
    fields: [title, { name: 'Moods', kind: 'tags' }],
  })
  const one = await addEntry(page, type, { name: 'Tide', moods: ['calm', 'bright'] })
  await addEntry(page, type, { name: 'Harbour' })
  await page.goto('/t/note')
  await box(page, 'Tide').click()
  await box(page, 'Harbour').click()
  // Only for one at a time.
  await expect(button(bar(page), 'Duplicate')).toHaveCount(0)
  await box(page, 'Harbour').click()
  await button(bar(page), 'Duplicate').click()
  await expect(page.getByText(/^A copy of Tide\./)).toBeVisible()
  expect(page.url()).not.toContain(one.id)
  await expect(line(page, 'Moods')).toBeVisible()
  const copyId = page.url().split('/entries/')[1]!.split(/[?#]/)[0]!
  expect((await valuesOf(page, copyId)).moods).toEqual(['calm', 'bright'])

  // The page of the original has the same button.
  await page.goto(`/entries/${one.id}`)
  await fromMenu(page, 'Duplicate')
  await expect(page.getByText(/^A copy of Tide\./)).toBeVisible()
  await page.goto('/t/note')
  await expect(page.getByRole('link', { name: 'Tide' })).toHaveCount(3)
})

test('everything works by keyboard alone', async ({ page }) => {
  const { entries } = await addNotes(page, 4)
  await page.goto('/t/note')
  const first = box(page, 'Note 004')
  await first.focus()
  await page.keyboard.press('Space')
  await expect(bar(page).getByText('1 chosen')).toBeVisible()
  // The list is newest first, and the checkbox comes before the name of its row.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Note 004' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(box(page, 'Note 003')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(bar(page).getByText('2 chosen')).toBeVisible()
  await button(bar(page), 'Change').focus()
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toBeVisible()
  await dialog(page).getByLabel('Field', { exact: true }).focus()
  await page.keyboard.type('Remark')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.type('by keys')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  const status = bar(page).getByRole('status')
  await expect(status).toHaveText('Changed 2 entries.')
  // Back on the message, not lost on the page.
  await expect(status).toBeFocused()
  expect((await valuesOf(page, entries[3]!.id)).remark).toBe('by keys')
  expect((await valuesOf(page, entries[2]!.id)).remark).toBe('by keys')
  expect((await valuesOf(page, entries[0]!.id)).remark ?? '').toBe('')

  // A dialog closed with Escape gives the focus back somewhere sensible.
  await button(bar(page), 'Change').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(button(bar(page), 'Change')).toBeFocused()
  await button(bar(page), 'Choose none').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
})

test('on a phone the checkbox is at the end of the card, and the bar does not hide the last card', async ({ page }) => {
  const { entries } = await addNotes(page, 6)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/t/note')
  await box(page, 'Note 001').check()
  await box(page, 'Note 002').check()
  await expect(bar(page).getByText('2 chosen')).toBeVisible()
  // Nothing sticks out sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const bounds = await bar(page).boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375)
  // The last card can be scrolled clear of the bar.
  await page.getByRole('link', { name: 'Note 006' }).scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 2000)
  const last = await page.getByRole('link', { name: 'Note 006' }).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y)

  await change(page, 'Remark', undefined, 'phone')
  await button(dialog(page), 'Change').click()
  const status = bar(page).getByRole('status')
  await expect(status).toHaveText('Changed 2 entries.')
  expect((await valuesOf(page, entries[1]!.id)).remark).toBe('phone')
  await button(bar(page), 'Choose none').click()
  await expect(bar(page).getByText('chosen')).toHaveCount(0)
})

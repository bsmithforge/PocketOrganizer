import { expect, type Locator, type Page, test } from '@playwright/test'
import { addChannel, addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  // The install may have been set up in another zone. Days are worked out in Paris.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
})

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const cell = (page: Page, label: string | RegExp) => page.getByRole('button', { name: label })
const planButton = (page: Page, label: string | RegExp) =>
  page
    .getByRole('group')
    .filter({ has: cell(page, label) })
    .getByRole('button', { name: /^Plan / })
const dialogOf = (page: Page) => page.getByRole('dialog')
const notice = (page: Page) => page.getByRole('status').filter({ hasText: /Recorded as sent/ })
const name = { name: 'Name', kind: 'text', title: true }
const day = (plus: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + plus * 86_400_000))

/** A real picture, as wide as asked: part of what is on screen. */
const picture = (page: Page, width: number) => page.screenshot({ clip: { x: 0, y: 0, width, height: 120 } })
async function upload(page: Page, name: string, width: number): Promise<string> {
  const answer = await page.request.post(`/api/v1/files?name=${name}`, { data: await picture(page, width) })
  expect(answer.status(), await answer.text()).toBe(201)
  return (await answer.json()).id
}

const read = async (page: Page, path: string) => (await page.request.get(`/api/v1${path}`)).json()
async function change(page: Page, path: string, data: object) {
  const { marker } = await read(page, path)
  const answer = await page.request.patch(`/api/v1${path}`, { data: { marker, ...data } })
  expect(answer.status(), await answer.text()).toBe(200)
}

/** Posts that go to a channel, and authors whose name is shared. */
async function setUp(page: Page, extraFields: object[] = [], channel = { name: 'Blog' }) {
  const blog = await addChannel(page, channel)
  const authors = await addType(page, {
    name: 'Author',
    plural: 'Authors',
    fields: [{ ...name, shared: true }],
  })
  const posts = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [
      { ...name, shared: true },
      { name: 'Body', kind: 'rich_text', shared: true },
      { name: 'Photo', kind: 'file', shared: true },
      { name: 'Writer', kind: 'link', to: [authors.id], shared: true },
      { name: 'Secret', kind: 'text', shared: false },
      ...extraFields,
    ],
  })
  return { blog, authors, posts }
}
async function openCell(page: Page, entry: string, label: string | RegExp = 'Blog: To do') {
  await page.goto(`/entries/${entry}`)
  await cell(page, label).click()
  await expect(dialogOf(page)).toBeVisible()
}
const sendItems = (page: Page) => dialogOf(page).locator('[data-slot=send]')

test('an old send shows what went out, after the entry, its picture and its author changed', async ({ page }) => {
  const { authors, posts } = await setUp(page)
  const [wave, snow] = [await upload(page, 'wave.png', 360), await upload(page, 'snow.png', 400)]
  const ada = await addEntry(page, authors, { name: 'Ada' })
  const entry = await addEntry(page, posts, {
    name: 'Tide',
    body: `Water rises.\n\n![A wave](file:${wave})`,
    photo: [snow],
    writer: [ada.id],
    secret: 'keep this',
  })
  await openCell(page, entry.id)
  await button(dialogOf(page), 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await expect(cell(page, /^Blog: Sent/)).toBeVisible()

  // Everything it said changes.
  const [wind, sand] = [await upload(page, 'wind.png', 200), await upload(page, 'sand.png', 250)]
  await change(page, `/entries/${entry.id}`, {
    values: { name: 'Tide, again', body: `Water falls.\n\n![A gust](file:${wind})`, photo: [sand] },
  })
  await change(page, `/entries/${ada.id}`, { values: { name: 'Ada Lovelace' } })

  await openCell(page, entry.id, /^Blog: Changed since sent/)
  await page.getByText('What went out', { exact: true }).click()
  const went = sendItems(page).locator('dl')
  await expect(went).toContainText('Tide')
  await expect(went).not.toContainText('Tide, again')
  await expect(went).toContainText('Water rises.')
  await expect(went).not.toContainText('Water falls.')
  await expect(went).toContainText('Ada')
  await expect(went).not.toContainText('Lovelace')
  await expect(went).not.toContainText('keep this')
  await expect(went).not.toContainText('Secret')
  await expect
    .poll(
      () =>
        went
          .locator('img')
          .evaluateAll(all => (all as HTMLImageElement[]).map(each => each.naturalWidth).sort((a, b) => a - b)),
      { timeout: 8000 },
    )
    .toEqual([360, 400])
})

test('a missing required field is said, and can be recorded anyway', async ({ page }) => {
  const { posts } = await setUp(page, [
    { name: 'Hashtags', kind: 'text', required: true, shared: true },
    { name: 'Teaser', kind: 'text', required: true, shared: true },
  ])
  const entry = await addEntry(page, posts, { name: 'Tide', teaser: 'Soon' })
  await openCell(page, entry.id)
  await button(dialogOf(page), 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await expect(notice(page)).toContainText('Empty then: Hashtags')
  await expect(cell(page, /^Blog: Sent/)).toBeVisible()
  await openCell(page, entry.id, /^Blog: Sent/)
  await expect(sendItems(page)).toHaveCount(1)
  await expect(sendItems(page)).toContainText('Empty then: Hashtags')
})

test('undo right after marking sent brings back the label and the planned day', async ({ page }) => {
  const { posts } = await setUp(page)
  const entry = await addEntry(page, posts, { name: 'Tide' })
  await page.goto(`/entries/${entry.id}`)
  await planButton(page, 'Blog: To do').click()
  await dialogOf(page).getByLabel('Day').fill(day(6))
  await button(dialogOf(page), 'Save').click()
  await expect(dialogOf(page)).toHaveCount(0)
  const planned = page.getByRole('button', { name: /^Blog: Planned/ })
  const label = await planned.getAttribute('aria-label')
  await planned.click()
  await button(dialogOf(page), 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await expect(dialogOf(page)).toHaveCount(0)
  await notice(page).getByRole('button', { name: 'Undo' }).click()
  await expect(dialogOf(page)).toHaveCount(0)
  await expect(cell(page, label as string)).toBeVisible()
  await expect(cell(page, label as string)).toHaveAttribute('aria-label', label as string)
  await cell(page, label as string).click()
  await expect(sendItems(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(cell(page, label as string)).toBeVisible()
})

test('labels: sent, sent twice, and changed since sent only after a shared field changes', async ({ page }) => {
  const { posts } = await setUp(page)
  const entry = await addEntry(page, posts, { name: 'Tide' })
  await openCell(page, entry.id)
  await button(dialogOf(page), 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await expect(cell(page, /^Blog: Sent (\d+ \w+|\w+ \d+)$/)).toBeVisible()

  // A field that isn't shared changes nothing.
  await change(page, `/entries/${entry.id}`, { values: { secret: 'private note' } })
  await page.reload()
  await expect(cell(page, /^Blog: Sent (\d+ \w+|\w+ \d+)$/)).toBeVisible()
  await expect(cell(page, /Changed since sent/)).toHaveCount(0)

  await change(page, `/entries/${entry.id}`, { values: { name: 'Tide, new' } })
  await page.reload()
  await expect(cell(page, 'Blog: Changed since sent')).toBeVisible()
  await cell(page, 'Blog: Changed since sent').click()
  await button(dialogOf(page), 'Mark sent again').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await expect(cell(page, /^Blog: Sent twice, last /)).toBeVisible()
  await expect(cell(page, /Changed since sent/)).toHaveCount(0)
})

test('another time, a link and a note, then correct and remove', async ({ page }) => {
  const { blog, posts } = await setUp(page)
  const entry = await addEntry(page, posts, { name: 'Tide' })
  await openCell(page, entry.id)
  const dialog = dialogOf(page)
  await button(dialog, 'Another time, a link or a note').click()
  await dialog.getByLabel('When it went out').fill(`${day(-2)}T09:30`)
  await dialog.getByLabel('Link to it').fill('https://example.com/tide')
  await dialog.getByLabel('Note', { exact: true }).fill('Posted by hand')
  await button(dialog, 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await openCell(page, entry.id, /^Blog: Sent/)
  await expect(sendItems(page)).toHaveCount(1)
  const item = sendItems(page).first()
  await expect(item.getByRole('link', { name: 'https://example.com/tide' })).toBeVisible()
  await expect(item).toContainText('Posted by hand')
  // The channels of other tests are there too, so it is asked about its own.
  const sent = (await read(page, `/entries/${entry.id}/releases/en/${blog.id}/sends`)).items
  expect(sent[0].at).toContain(day(-2))

  await button(item, 'Correct').click()
  await item.getByLabel('When it went out').fill(`${day(-3)}T18:15`)
  await item.getByLabel('Link to it').fill('https://example.com/tide-2')
  await item.getByLabel('Note', { exact: true }).fill('Posted again by hand')
  await button(item, 'Save').click()
  await expect(item.getByLabel('Link to it')).toHaveCount(0)
  await expect(item.getByLabel('When it went out')).toHaveCount(0)
  await expect(item.getByRole('link', { name: 'https://example.com/tide-2' })).toBeVisible()
  await expect(item).toContainText('Posted again by hand')
  await expect(item).toContainText('Corrected by Sam Lee')

  await button(item, 'Remove').click()
  await expect(item).toContainText('Remove this record?')
  await button(item, 'Keep it').click()
  await expect(sendItems(page)).toHaveCount(1)
  await button(item, 'Remove').click()
  await button(item, 'Remove').click()
  await expect(sendItems(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(cell(page, 'Blog: To do')).toBeVisible()
})

test.describe('copy for posting', () => {
  test.beforeEach(({ context }) => context.grantPermissions(['clipboard-read', 'clipboard-write']))
  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

  test('a formatted channel gets the text, with formatting', async ({ page }) => {
    const { posts } = await setUp(page)
    const entry = await addEntry(page, posts, { name: 'Tide', body: 'Water **rises** here.' })
    await openCell(page, entry.id)
    await dialogOf(page).getByText('Copy for posting').click()
    await expect(dialogOf(page).getByText('Water', { exact: false }).first()).toBeVisible()
    await button(dialogOf(page), 'Copy').click()
    await expect(dialogOf(page).getByText('Copied.')).toBeVisible()
    const text = await clipboard(page)
    expect(text).toContain('Tide')
    expect(text).toContain('Water rises here.')
    expect(text).not.toContain('**')
    const html = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read()
      return (await (await item!.getType('text/html')).text()) as string
    })
    expect(html).toMatch(/<(strong|b)\b/)
  })

  test('a plain channel copies without formatting, and says so', async ({ page }) => {
    const { posts } = await setUp(page, [], { name: 'Plain page', formatted: false } as never)
    const entry = await addEntry(page, posts, { name: 'Tide', body: 'Water **rises** here.' })
    await openCell(page, entry.id, 'Plain page: To do' as never)
    await dialogOf(page).getByText('Copy for posting').click()
    await expect(dialogOf(page)).toContainText('Plain page takes plain text, so this is copied without formatting.')
    await button(dialogOf(page), 'Copy').click()
    await expect(dialogOf(page).getByText('Copied.')).toBeVisible()
    const text = await clipboard(page)
    expect(text).toContain('Water rises here.')
    expect(text).not.toContain('**')
    const types = await page.evaluate(async () => (await navigator.clipboard.read())[0]!.types)
    expect(types).toEqual(['text/plain'])
  })
})

test('someone who can only look sees what went out, and no way to change it', async ({ page, browser }) => {
  const { blog, posts } = await setUp(page)
  const sent = await addEntry(page, posts, { name: 'Sent one', body: 'Old words' })
  const fresh = await addEntry(page, posts, { name: 'Fresh one' })
  await openCell(page, sent.id)
  await button(dialogOf(page), 'Mark sent').click()
  await expect(notice(page)).toContainText('Recorded as sent')
  await openCell(page, sent.id, /^Blog: Sent/)
  await expect(sendItems(page)).toHaveCount(1)

  const viewer = await invite(page, browser, 'Vera', { role: 'viewer', usual: 'view', permissions: [] })
  await viewer.goto(`/entries/${fresh.id}`)
  await expect(viewer.getByText('To do', { exact: true })).toBeVisible()
  await expect(viewer.getByRole('button', { name: /^Blog/ })).toHaveCount(0)

  await viewer.goto(`/entries/${sent.id}`)
  await viewer.getByRole('button', { name: /^Blog: Sent/ }).click()
  const box = viewer.getByRole('dialog')
  await expect(box.getByRole('heading', { name: 'Went out once' })).toBeVisible()
  await box.getByText('What went out', { exact: true }).click()
  await expect(box.locator('dl')).toContainText('Old words')
  for (const each of ['Mark sent', 'Mark sent again', 'Correct', 'Remove', 'Save', 'Undo'])
    await expect(button(box, each)).toHaveCount(0)
  await expect(box.getByLabel('Day')).toHaveCount(0)
  const [id] = (await read(page, `/entries/${sent.id}/releases/en/${blog.id}/sends`)).items
  expect((await viewer.request.delete(`/api/v1/sends/${id.id}`)).status()).toBe(403)
  await viewer.context().close()
})

test('the Shared switch shows once a type sends, and new fields start as they should', async ({ page }) => {
  // Nothing sends yet: a type without Sending shows no such switch.
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Add a type' }).click()
  await page.getByRole('link', { name: 'Blank' }).click()
  await page.keyboard.type('Letter')
  const add = async (kind: string, name: string) => {
    await button(page, 'Add a field').click()
    await page.getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click()
    await expect(page.getByLabel('Field name').last()).toBeFocused()
    await page.keyboard.type(name)
  }
  const shared = (page: Page) => page.getByRole('switch', { name: 'Shared', exact: true })
  // The field just added has its settings open.
  await add('Short text', 'Subject')
  await expect(page.getByRole('switch', { name: 'Required' })).toBeVisible()
  await expect(shared(page)).toHaveCount(0)

  // Switching Sending on shares what the type has, since it shared none.
  await page.getByRole('switch', { name: 'Sent somewhere' }).click()
  await expect(shared(page)).toBeChecked()

  // Later fields start shared, apart from email and phone.
  for (const [kind, field, on] of [
    ['Short text', 'Greeting', true],
    ['Email', 'Address', false],
    ['Phone', 'Mobile', false],
    ['Number', 'Pages', true],
  ] as const) {
    await add(kind, field)
    await expect(page.getByRole('switch', { name: 'Required' })).toBeVisible()
    await (on ? expect(shared(page)).toBeChecked() : expect(shared(page)).not.toBeChecked())
  }

  // Switching it off again keeps the choice; a type that chose before is left alone.
  await page.getByRole('switch', { name: 'Sent somewhere' }).click()
  await expect(shared(page)).toHaveCount(0)
})

test('on a phone, in dark mode and by keyboard alone: open a cell, mark sent, undo', async ({ page }) => {
  const { posts } = await setUp(page)
  const entry = await addEntry(page, posts, { name: 'Tide' })
  await page.setViewportSize({ width: 375, height: 700 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { name: 'Where it goes' })).toBeVisible()
  await cell(page, 'Blog: To do').focus()
  await page.keyboard.press('Enter')
  const dialog = dialogOf(page)
  await expect(dialog).toBeVisible()
  // Tab to Mark sent, however many stops it takes.
  for (let i = 0; i < 12 && !(await button(dialog, 'Mark sent').evaluate(el => el === document.activeElement)); i++)
    await page.keyboard.press('Tab')
  await expect(button(dialog, 'Mark sent')).toBeFocused()
  const box = (await dialog.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(375)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.keyboard.press('Enter')
  // The notice takes focus, and its Undo button is next in the keyboard order.
  await expect(notice(page)).toBeFocused()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(notice(page).getByRole('button', { name: 'Undo' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(cell(page, 'Blog: To do')).toBeVisible()
  await expect(cell(page, 'Blog: To do')).toBeFocused()
})

import { expect, type Locator, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.delete('/api/v1/home')
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await page.request.delete('/api/v1/home')
  await removeOthers(page)
  await removeTypes(page)
})

const name = { name: 'Name', kind: 'text', title: true }
const widget = (page: Page, title: string) =>
  page.locator('[data-widget]').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
const peek = (page: Page) => page.locator('[data-card="peek"]')

/** Points at a link, and moves a little on it, as a hand does when the page has just settled. */
async function pointAt(page: Page, link: Locator) {
  await link.scrollIntoViewIfNeeded()
  const box = (await link.boundingBox())!
  await page.mouse.move(box.x + 3, box.y + box.height / 2)
  await page.mouse.move(box.x + 6, box.y + box.height / 2, { steps: 3 })
}

/** Moves to a link with the Tab key, the way someone without a mouse does. */
async function tabTo(page: Page, link: Locator) {
  await page
    .locator('main')
    .first()
    .focus()
    .catch(() => {})
  for (let step = 0; step < 60 && !(await link.evaluate(el => el === document.activeElement)); step++)
    await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
}

/** A real picture, put away as a file. */
async function upload(page: Page, name: string) {
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 150 } })
  const answer = await page.request.post(`/api/v1/files?name=${encodeURIComponent(name)}`, { data: buffer })
  expect(answer.status(), await answer.text()).toBe(201)
  return (await answer.json()).id as string
}

/** Goats with a photo, and a field that must be filled. Hay links to a goat. */
async function addGoats(page: Page) {
  const goats = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    color: 'green',
    fields: [
      name,
      { name: 'Photo', kind: 'file' },
      { name: 'Breed', kind: 'text', inList: true },
      { name: 'Weight', kind: 'number', unit: 'kg', required: true },
    ],
  })
  const stalls = await addType(page, {
    name: 'Stall',
    plural: 'Stalls',
    fields: [name, { name: 'Holds', kind: 'link', to: [goats.id] }],
  })
  return { goats, stalls }
}

test('home rows and search results show each entry as its card, with its photo', async ({ page }) => {
  const { goats } = await addGoats(page)
  const photo = await upload(page, 'fern.png')
  await addEntry(page, goats, { name: 'Fern', photo, breed: 'Alpine', weight: 40 })
  await addEntry(page, goats, { name: 'Moss', breed: 'Saanen', weight: 30 })

  await page.goto('/')
  const rows = widget(page, 'Goats').locator('[data-card="row"]')
  await expect(rows).toHaveCount(2)
  const fern = rows.filter({ has: page.getByRole('link', { name: 'Fern' }) })
  const moss = rows.filter({ has: page.getByRole('link', { name: 'Moss' }) })
  await expect(fern.locator('[data-slot="card-picture"] img')).toHaveAttribute('src', new RegExp(photo))
  await expect(fern.locator('[data-slot="card-picture"] img')).toHaveAttribute('alt', '')
  await expect(fern.locator('[data-slot="card-summary"]')).toContainText('Alpine')
  await expect(moss.locator('[data-slot="card-picture"] img')).toHaveCount(0)
  await expect(moss.locator('[data-slot="card-picture"] svg')).toBeVisible()

  await page.goto('/search?text=Alpine')
  const found = page.locator('[data-card="row"]')
  await expect(found).toHaveCount(1)
  await expect(found.locator('[data-slot="card-picture"] img')).toHaveAttribute('src', new RegExp(photo))
  await expect(found.locator('[data-slot="card-title"]')).toHaveText('Fern')
  await expect(found.locator('[data-slot="card-summary"]')).toContainText('Alpine')
  await expect(found).toContainText('Goat')
  // The words found are said below the card, and not as part of the link.
  const link = found.getByRole('link', { name: 'Fern' })
  await expect(link).toHaveText('Fern')
  await expect(found.getByText(/Breed.*Alpine/)).toBeVisible()
  expect(await found.getByText(/Breed.*Alpine/).evaluate(el => el.closest('a'))).toBeNull()

  // A list's table has a small picture before each name.
  await page.goto('/t/goat')
  const cell = page
    .getByRole('table')
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: 'Fern' }) })
  await expect(cell.locator('[data-slot="card-picture"] img')).toHaveAttribute('src', new RegExp(photo))
})

/** A stall that holds a goat with no weight, open on its page. */
async function openStall(page: Page) {
  const { goats, stalls } = await addGoats(page)
  const goat = await page.request.post('/api/v1/entries', {
    data: { type: goats.id, values: { name: 'Pip', breed: 'Nubian' }, extra: [] },
  })
  const pip = await goat.json()
  const stall = await addEntry(page, stalls, { name: 'Stall one', holds: pip.id })
  await page.goto(`/entries/${stall.id}`)
  return page.getByRole('main').getByRole('link', { name: 'Pip' })
}

test('pointing at a linked name shows its card, with what it needs', async ({ page }) => {
  const link = await openStall(page)
  await expect(peek(page)).toHaveCount(0)
  await pointAt(page, link)
  await expect(peek(page)).toBeVisible({ timeout: 3000 })
  await expect(peek(page).locator('[data-slot="card-title"]')).toHaveText('Pip')
  await expect(peek(page).locator('[data-slot="card-summary"]')).toContainText('Nubian')
  await expect(peek(page)).toContainText('Weight is needed')
  await page.mouse.move(8, 8)
  await expect(peek(page)).toHaveCount(0)
})

test('the first Tab to a link shows its name while the card loads, and Escape closes it', async ({ page }) => {
  const { goats } = await addGoats(page)
  await addEntry(page, goats, { name: 'Pip', breed: 'Nubian' })
  let requested = false
  const load = Promise.withResolvers<void>()
  await page.route('**/assets/peek-card-*.js', async route => {
    requested = true
    await load.promise
    await route.continue()
  })
  await page.goto('/')
  const recent = widget(page, 'Recent changes')
  const link = recent.getByRole('link', { name: 'Pip' })
  await expect(link).toBeVisible()
  expect(requested).toBe(false)
  await tabTo(page, link)
  await expect(peek(page)).toHaveText('Pip')
  await expect.poll(() => requested).toBe(true)
  await expect(link).toBeFocused()
  load.resolve()
  await expect(peek(page)).toContainText('Nubian')
  await expect(peek(page)).toContainText('Weight is needed')
  await page.keyboard.press('Escape')
  await expect(peek(page)).toHaveCount(0)
  await expect(link).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(recent.getByRole('link', { name: 'See everything that happened' })).toBeFocused()
})

test('a link still opens if its preview cannot load', async ({ page }) => {
  let blocked = false
  await page.route('**/assets/peek-card-*.js', async route => {
    await route.abort()
    blocked = true
  })
  const link = await openStall(page)
  await expect(link).toBeVisible()
  expect(blocked).toBe(false)
  await pointAt(page, link)
  await expect.poll(() => blocked).toBe(true)
  await expect(peek(page)).toHaveText('Pip')
  await link.click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Pip')
})

test('the calendar and recent changes show the card too, with what comes next', async ({ page }) => {
  const people = await addType(page, {
    name: 'Person',
    plural: 'People',
    fields: [name, { name: 'Birthday', kind: 'date' }],
    calendar: true,
    dates: [{ field: 'Birthday', yearly: true }],
  })
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
  const old = `${new Date().getUTCFullYear() - 30}${day.slice(4)}`
  await addEntry(page, people, { name: 'Ada', birthday: old })

  await page.goto('/')
  const recent = widget(page, 'Recent changes').getByRole('link', { name: 'Ada' })
  // The calendar widget fills in last and pushes the others down, so the pointer comes when it has.
  await expect(widget(page, 'Calendar').getByRole('link', { name: 'Ada' })).toBeVisible()
  await pointAt(page, recent)
  await expect(peek(page).locator('[data-slot="card-title"]')).toHaveText('Ada', { timeout: 3000 })
  // The preview can open above or below the row. Leave both it and the other links.
  await page.getByRole('heading', { name: 'Home', level: 1 }).hover()
  await expect(peek(page)).toHaveCount(0)

  await page.goto(`/calendar?month=${day.slice(0, 7)}`)
  const link = page.getByRole('main').getByRole('link', { name: 'Ada' }).first()
  await pointAt(page, link)
  await expect(peek(page)).toContainText(/Birthday: in \d+ days?/)
})

test('a member never sees what a link to a hidden type is called, in search or in its card', async ({
  page,
  browser,
}) => {
  const secret = await addType(page, { name: 'Secret', plural: 'Secrets', private: true, fields: [name] })
  const notes = await addType(page, {
    name: 'Note',
    plural: 'Notes',
    fields: [name, { name: 'About', kind: 'link', to: [secret.id], many: true }],
  })
  const hush = await addEntry(page, secret, { name: 'Quietcode' })
  const note = await addEntry(page, notes, { name: 'Plain note', about: [hush.id] })
  const al = await invite(page, browser, 'Al', {})

  await al.goto('/search?text=Quietcode')
  await expect(al.getByText('Nothing you can see has all of these words.')).toBeVisible()
  await expect(al.locator('body')).not.toContainText('Quietcode')

  // The link shows nothing, as an empty field does, on its page and in its list.
  await al.goto(`/entries/${note.id}`)
  await expect(al.getByRole('heading', { name: 'Plain note', level: 1 })).toBeVisible()
  await expect(al.locator('[data-slot=field-line]')).toHaveCount(0)
  await expect(al.getByRole('main')).not.toContainText('About')
  await al.goto('/t/note')
  await expect(al.getByRole('link', { name: 'Plain note' })).toBeVisible()
  await expect(al.getByRole('main')).not.toContainText("can't see")
  await al.goto(`/entries/${note.id}`)
  await al.mouse.move(100, 100)
  await al.waitForTimeout(800)
  await expect(al.locator('body')).not.toContainText('Quietcode')
  expect(await al.content()).not.toContain('Quietcode')
  await expect(al.locator('[data-card="peek"]')).toHaveCount(0)
})

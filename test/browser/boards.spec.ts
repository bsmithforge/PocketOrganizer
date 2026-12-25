// Boards: cards move by pointer, by finger and by keyboard, keep the spot they were put in for everyone, and follow a
// sort where a board has one. The type chooses the field of the lanes.

import { type Browser, expect, type Page, test } from '@playwright/test'
import { line } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, openSection, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.setViewportSize({ width: 1280, height: 900 })
})

test.afterEach(async ({ page }) => {
  expect((await page.request.delete('/api/v1/home')).status()).toBe(204)
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true, inList: true }

/** Animals by health, and a board of them that everyone can see. Newer entries come first. */
async function sanctuary(page: Page, shape: object = {}) {
  const type = await addType(page, {
    name: 'Animal',
    plural: 'Animals',
    fields: [
      name,
      {
        name: 'Health',
        kind: 'choice',
        options: [{ name: 'Needs care' }, { name: 'Vet booked' }, { name: 'Healthy' }],
      },
      { name: 'Pen', kind: 'choice', options: [{ name: 'North' }, { name: 'South' }] },
    ],
  })
  const ids: Record<string, string> = {}
  for (const [each, health, pen] of [
    ['Juniper', 'Needs care', 'North'],
    ['Pepper', 'Needs care', 'South'],
    ['Thyme', 'Needs care', 'North'],
    ['Fern', 'Vet booked', 'South'],
    ['Willow', 'Healthy', 'North'],
  ])
    ids[each!] = (await addEntry(page, type, { name: each, health, pen })).id
  const view = { type: type.id, name: 'Health board', shared: true, shape: { display: 'board', ...shape } }
  const made = await page.request.post('/api/v1/views', { data: view })
  expect(made.status(), await made.text()).toBe(201)
  const health = type.fields.find((each: { key: string }) => each.key === 'health')
  const option = (named: string) => health.options.find((each: { name: string }) => each.name === named).id
  return { type, ids, view: (await made.json()).id as string, option }
}

const board = (page: Page) => page.locator('[data-slot=board]')
const lane = (page: Page, named: string) =>
  board(page)
    .locator('[data-slot=lane]')
    .filter({ has: page.locator('[data-slot=lane-name]', { hasText: named }) })
/** The names in a lane, in their order. */
const inLane = (page: Page, named: string) => lane(page, named).locator('[data-slot=card-title]').allTextContents()
const card = (page: Page, named: string) =>
  board(page).locator('[data-id]', { has: page.getByText(named, { exact: true }) })
const title = (page: Page, named: string) => board(page).getByRole('link', { name: named, exact: true })
/** What a screen reader hears from the board. */
const heard = (page: Page) => board(page).locator('xpath=../p[@aria-live="polite"]')
const notice = (page: Page) => page.locator('[data-slot=notice]')

async function middle(page: Page, named: string) {
  const box = (await card(page, named).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y, bottom: box.y + box.height }
}

/** Drags a card with the mouse to a point, and gives what is marked as the place it would go before letting go. */
async function drag(page: Page, named: string, to: { x: number; y: number }) {
  const from = await middle(page, named)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y + 12, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  const marked = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-drop]')].map(
      each =>
        `${each.dataset.drop} ${each.querySelector(each.dataset.lane ? '[data-slot=lane-name] span' : '[data-slot=card-title]')?.textContent}`,
    ),
  )
  await page.mouse.up()
  return marked
}

/** Signed in as the owner, on a phone that is touched rather than clicked. */
async function onPhone(page: Page, browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    baseURL: new URL(page.url()).origin,
  })
  await context.addCookies(await page.context().cookies())
  const phone = await context.newPage()
  const touches = await context.newCDPSession(phone)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    touches.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  return { phone, touch }
}

test('a card dragged to a spot stays there for everyone, and one dragged to another lane changes its field', async ({
  page,
  browser,
}) => {
  const { ids, view, option } = await sanctuary(page)
  await page.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Pepper', 'Juniper'])

  // Between Thyme and Pepper, where a line shows it would go.
  const pepper = await middle(page, 'Pepper')
  expect(await drag(page, 'Juniper', { x: pepper.x, y: pepper.top + 6 })).toEqual(['before Pepper'])
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await expect(notice(page)).toContainText('Moved Juniper within Needs care.')
  await expect(page.locator('[data-drop], [data-over], [data-lifted], [data-copy]')).toHaveCount(0)

  // It changed nothing in the entry, and everyone sees it there.
  expect((await (await page.request.get(`/api/v1/entries/${ids.Juniper}/history`)).json()).items).toHaveLength(1)
  const kim = await invite(page, browser, 'Kim', { role: 'viewer', usual: 'view' })
  await kim.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])

  // At the end of Vet booked, which changes its health, with the usual Undo.
  const fern = await middle(page, 'Fern')
  expect(await drag(page, 'Pepper', { x: fern.x, y: fern.bottom + 30 })).toEqual(['end Vet booked'])
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern', 'Pepper'])
  await expect(notice(page)).toContainText('Moved Pepper to Vet booked.')
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${ids.Pepper}`)).json()).values.health)
    .toBe(option('Vet booked'))
  await notice(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${ids.Pepper}`)).json()).values.health)
    .toBe(option('Needs care'))

  await page.reload()
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await kim.context().close()
})

test('Make a board adds the field and the board, and each move after it says so at once', async ({ page }) => {
  const type = await addType(page, {
    name: 'Craft project',
    plural: 'Craft projects',
    fields: [name, { name: 'Materials', kind: 'text', inList: true }],
  })
  for (const each of ['Patchwork quilt', 'Clay mugs', 'Striped scarf']) await addEntry(page, type, { name: each })
  await page.goto(`/t/${type.key}`)
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await expect(page.getByLabel('Field')).toHaveValue('Stage')
  const lanes = page.getByLabel('Lanes', { exact: true })
  for (const each of ['Idea', 'Making', 'Done']) {
    await lanes.fill(each)
    await lanes.press('Enter')
  }
  await page.getByRole('button', { name: 'Make the board' }).click()
  await expect(notice(page)).toContainText('Made the board, and added Stage to Craft projects.')
  await expect.poll(() => inLane(page, 'Unassigned')).toEqual(['Striped scarf', 'Clay mugs', 'Patchwork quilt'])
  const made = (await (await page.request.get(`/api/v1/types/${type.id}`)).json()).fields.at(-1)
  expect(made.options.map((each: { name: string }) => each.name)).toEqual(['Idea', 'Making', 'Done'])

  // The notice of a move takes the place of the one shown, so that Undo is about the move.
  const idea = (await lane(page, 'Idea').boundingBox())!
  await drag(page, 'Patchwork quilt', { x: idea.x + idea.width / 2, y: idea.y + 60 })
  await expect(notice(page)).toHaveText(/^Moved Patchwork quilt to Idea\./)
  await title(page, 'Clay mugs').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(notice(page)).toHaveText(/^Moved Clay mugs to Making\./)
  await notice(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => inLane(page, 'Idea')).toEqual(['Patchwork quilt'])
  await expect.poll(() => inLane(page, 'Unassigned')).toEqual(['Striped scarf', 'Clay mugs'])
})

test('by keyboard, Space picks a card up, the arrows choose its lane and its spot, and Undo puts both back', async ({
  page,
}) => {
  const { view } = await sanctuary(page)
  await page.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Pepper', 'Juniper'])
  await page.keyboard.press('Tab')
  await title(page, 'Thyme').focus()
  await expect(page.locator('[data-slot=board-keys]')).toHaveText('Space picks it up')

  await page.keyboard.press('Space')
  await expect(heard(page)).toHaveText(/^Picked up Thyme, 1 of 3 in Needs care\./)
  await expect(page.locator('[data-slot=board-keys]')).toContainText('chooses the spot')
  await page.keyboard.press('ArrowUp')
  await expect(heard(page)).toHaveText('Thyme is first in Needs care.')
  await page.keyboard.press('ArrowDown')
  await expect(heard(page)).toHaveText('2 of 3 in Needs care.')
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Pepper', 'Thyme', 'Juniper'])
  await page.keyboard.press('ArrowRight')
  await expect(heard(page)).toHaveText('Vet booked, lane 2 of 3. 2 of 2.')
  await page.keyboard.press('Space')
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern', 'Thyme'])
  await expect(title(page, 'Thyme')).toBeFocused()
  await expect(notice(page)).toContainText('Moved Thyme to Vet booked.')

  // Shift and an arrow move it at once, and the same notice goes on.
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Thyme', 'Fern'])
  await page.keyboard.press('Shift+ArrowUp')
  await expect(heard(page)).toHaveText('Thyme is first in Vet booked.')
  await expect(notice(page)).toContainText('Moved Thyme to Vet booked.')
  await notice(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Pepper', 'Juniper'])
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern'])
  await expect(heard(page)).toHaveText('Thyme is back in Needs care.')
  await expect(title(page, 'Thyme')).toBeFocused()

  // Escape puts a card back where it was.
  await title(page, 'Pepper').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(heard(page)).toHaveText('Pepper is back in Needs care.')
  await page.reload()
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Pepper', 'Juniper'])

  // The notice stays on the page of the card, and Undo there shows on that page at once.
  await title(page, 'Pepper').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect(notice(page)).toContainText('Moved Pepper to Vet booked.')
  await page.keyboard.press('Enter')
  await expect(line(page, 'Health')).toContainText('Vet booked')
  await expect(notice(page)).toContainText('Moved Pepper to Vet booked.')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(notice(page)).toHaveCount(0)
  await expect(line(page, 'Health')).toContainText('Needs care')
})

test('someone who may only look sees the same order, picks nothing up, and Space shows a card', async ({
  page,
  browser,
}) => {
  const { type, view } = await sanctuary(page)
  await page.goto(`/boards?board=${view}`)
  await title(page, 'Juniper').focus()
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])

  const kim = await invite(page, browser, 'Kim', { role: 'viewer', usual: 'view' })
  await kim.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await expect(kim.locator('[data-movable], [data-slot=board-keys]')).toHaveCount(0)
  await kim.keyboard.press('Tab')
  await title(kim, 'Juniper').focus()
  await kim.keyboard.press('Space')
  await expect(kim.locator('[data-card=peek]')).toBeVisible()
  await expect(kim.locator('[data-held]')).toHaveCount(0)
  await kim.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  // Dragging doesn't move it either.
  const willow = await middle(kim, 'Willow')
  const from = await middle(kim, 'Pepper')
  await kim.mouse.move(from.x, from.y)
  await kim.mouse.down()
  await kim.mouse.move(willow.x, willow.y, { steps: 10 })
  await expect(kim.locator('[data-copy]')).toHaveCount(0)
  await kim.mouse.up()
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])

  // Nor on the home screen.
  const widgets = [{ id: view, kind: 'board', type: type.id, view, wide: true }]
  expect((await kim.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
  await kim.goto('/')
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await expect(kim.locator('[data-movable], [data-slot=board-keys]')).toHaveCount(0)
  await title(kim, 'Juniper').focus()
  await kim.keyboard.press('Space')
  await expect(kim.locator('[data-card=peek]')).toBeVisible()
  await kim.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => inLane(kim, 'Needs care')).toEqual(['Thyme', 'Juniper', 'Pepper'])
  await kim.context().close()
})

test('a board with a sort of its own follows it, and says so to the arrows', async ({ page }) => {
  const { type, view } = await sanctuary(page, { sort: [{ field: 'name' }] })
  await page.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Juniper', 'Pepper', 'Thyme'])
  await page.keyboard.press('Tab')
  await title(page, 'Juniper').focus()
  await page.keyboard.press('Shift+ArrowDown')
  await expect(heard(page)).toHaveText('This board follows its sort, which chooses the spot.')
  await page.keyboard.press('Space')
  await expect(page.locator('[data-slot=board-keys]')).not.toContainText('chooses the spot')
  await page.keyboard.press('ArrowDown')
  await expect(heard(page)).toHaveText('This board follows its sort, which chooses the spot.')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  // Where the sort puts it, after Fern.
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern', 'Juniper'])

  // Dragging shows no line within a lane, and a drop there changes nothing.
  const thyme = await middle(page, 'Thyme')
  expect(await drag(page, 'Pepper', { x: thyme.x, y: thyme.bottom - 4 })).toEqual([])
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Pepper', 'Thyme'])

  // Without a sort, the list's Sort says the board shows the order people arranged.
  await page.goto(`/t/${type.key}?view=${view}`)
  await page.getByRole('button', { name: /^Sort/ }).click()
  await page.getByLabel('Sort by').selectOption({ label: 'As arranged' })
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Thyme', 'Pepper'])
})

test('the type chooses the field of its lanes, which a list can change for a while', async ({ page }) => {
  const { type, view } = await sanctuary(page)
  const lanes = () => board(page).locator('[data-slot=lane-name] > span:first-child').allTextContents()
  const names = async () => (await lanes()).map(each => each.replace(', none', ''))
  await page.goto(`/boards?board=${view}`)
  await expect.poll(names).toEqual(['Needs care', 'Vet booked', 'Healthy'])

  await page.goto(`/types/${type.id}`)
  await openSection(page, 'Boards')
  await expect(page.getByLabel('Lanes by')).toHaveValue(type.fields[1].id)
  await page.getByLabel('Lanes by').selectOption({ label: 'Pen' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  expect((await (await page.request.get('/api/v1/types')).json()).items[0].lanes).toBe(type.fields[2].id)

  // Every board of the type follows it, the saved one too.
  await page.goto(`/boards?board=${view}`)
  await expect.poll(names).toEqual(['North', 'South'])
  await page.goto(`/t/${type.key}`)
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await expect.poll(names).toEqual(['North', 'South'])

  // Lanes shows another for this list, which can be kept as a view.
  await page.getByRole('button', { name: 'Lanes: Pen' }).click()
  await page.getByLabel('Lanes by').selectOption({ label: 'Health' })
  await expect.poll(names).toEqual(['Needs care', 'Vet booked', 'Healthy'])
  await expect(page.getByRole('button', { name: 'Save as a new view' })).toBeVisible()
  await page.getByLabel('Lanes by').selectOption({ label: 'Pen' })
  await expect.poll(names).toEqual(['North', 'South'])
  await expect(page).not.toHaveURL(/lanes/)
})

test('on a phone, a card is held a moment before it moves, and a quick swipe scrolls instead', async ({
  page,
  browser,
}) => {
  const { type, view, option } = await sanctuary(page)
  const { phone, touch } = await onPhone(page, browser)
  await phone.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(phone, 'Needs care')).toEqual(['Thyme', 'Pepper', 'Juniper'])
  const chip = async (named: string) => {
    const box = (await phone.locator('[data-slot=lane-chip]', { hasText: named }).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  /** From a card to the name of a lane, held a moment first or not. */
  const swipe = async (named: string, to: string, hold: number) => {
    const from = await middle(phone, named)
    const there = await chip(to)
    await touch('touchStart', from.x, from.y)
    await phone.waitForTimeout(hold)
    for (let i = 1; i <= 8; i++)
      await touch('touchMove', from.x + (there.x - from.x) * (i / 8), from.y + (there.y - from.y) * (i / 8))
  }

  // Held, then dropped on the name of a lane: it comes first there.
  await swipe('Pepper', 'Healthy', 600)
  await expect(phone.locator('[data-slot=lane-chip][data-over]')).toHaveText(/Healthy/)
  await touch('touchEnd')
  await expect(notice(phone)).toContainText('Moved Pepper to Healthy.')
  // The board stays on the lane it was taken from, where the next card to sort is.
  await phone.waitForTimeout(500)
  await expect(phone.locator('[data-slot=lane-chip][aria-current]')).toHaveText(/^Needs care/)
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries?type=${type.id}`)).json()).items)
    .toContainEqual(
      expect.objectContaining({ title: 'Pepper', values: expect.objectContaining({ health: option('Healthy') }) }),
    )

  // A quick swipe picks nothing up, because it is how a phone scrolls.
  await card(phone, 'Juniper').scrollIntoViewIfNeeded()
  await swipe('Juniper', 'Healthy', 0)
  await expect(phone.locator('[data-copy], [data-lifted]')).toHaveCount(0)
  await touch('touchEnd')
  await expect.poll(() => inLane(phone, 'Needs care')).toEqual(['Thyme', 'Juniper'])

  // With a keyboard joined to the phone, the notice says which keys Undo, because Undo is far behind the cards.
  await title(phone, 'Juniper').focus()
  await phone.keyboard.press('Shift+ArrowRight')
  await expect(notice(phone)).toContainText('Moved Juniper to Vet booked.')
  await expect(notice(phone).locator('kbd')).toBeVisible()
  await phone.keyboard.press('Control+z')
  await expect.poll(() => inLane(phone, 'Needs care')).toEqual(['Thyme', 'Juniper'])

  // On the home screen too. While a card is held there, the names of the lanes show over the name of the board, so
  // that a lane out of sight takes it.
  const widgets = [{ id: view, kind: 'board', type: type.id, view, wide: true }]
  expect((await phone.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
  await phone.goto('/')
  await expect.poll(() => inLane(phone, 'Healthy')).toEqual(['Pepper', 'Willow'])
  const chips = phone.locator('[data-widget=board] [data-slot=lane-chips]')
  await expect(chips).toBeHidden()
  await card(phone, 'Juniper').scrollIntoViewIfNeeded()
  const from = await middle(phone, 'Juniper')
  await touch('touchStart', from.x, from.y)
  await phone.waitForTimeout(600)
  await expect(chips).toBeVisible()
  const there = await chip('Healthy')
  for (let i = 1; i <= 8; i++)
    await touch('touchMove', from.x + (there.x - from.x) * (i / 8), from.y + (there.y - from.y) * (i / 8))
  await expect(phone.locator('[data-slot=lane-chip][data-over]')).toHaveText(/Healthy/)
  await touch('touchEnd')
  await expect(notice(phone)).toContainText('Moved Juniper to Healthy.')
  await expect(chips).toBeHidden()
  await expect.poll(() => inLane(phone, 'Healthy')).toEqual(['Juniper', 'Pepper', 'Willow'])
  await expect(lane(phone, 'Needs care')).toBeInViewport()
  await phone.context().close()
})

test('with less movement, a picked up card stays straight and the board jumps rather than glides', async ({ page }) => {
  const { view } = await sanctuary(page)
  const held = () => page.locator('[data-held] [data-movable]').evaluate(each => getComputedStyle(each).rotate)
  const glides = () => board(page).evaluate(each => getComputedStyle(each).scrollBehavior)
  await page.goto(`/boards?board=${view}`)
  await title(page, 'Thyme').focus()
  await page.keyboard.press('Space')
  expect(await held()).not.toBe('none')
  expect(await glides()).toBe('smooth')
  await page.keyboard.press('Escape')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await title(page, 'Thyme').focus()
  await page.keyboard.press('Space')
  expect(['none', '0deg']).toContain(await held())
  expect(await glides()).toBe('auto')
  await page.keyboard.press('Escape')
})

/** Puts the board on the home screen, and opens it. */
async function toHome(page: Page, type: { id: string }, view: string) {
  const widgets = [{ id: view, kind: 'board', type: type.id, view, wide: true }]
  expect((await page.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
  await page.goto('/')
}

test('on the home screen, cards move as on the full board, below the cards a lane shows too, and Open goes to it', async ({
  page,
}) => {
  const { type, ids, view, option } = await sanctuary(page)
  for (const each of ['Basil', 'Clover'])
    ids[each] = (await addEntry(page, type, { name: each, health: 'Needs care', pen: 'North' })).id
  await toHome(page, type, view)
  const widget = page.locator('[data-widget=board]')
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Clover', 'Basil', 'Thyme'])
  await expect(lane(page, 'Needs care')).toContainText('+2 more')
  // Its name is only a name. Open goes to the full board, as on the calendar.
  await expect(widget.getByRole('heading', { name: 'Health board' }).getByRole('link')).toHaveCount(0)

  // By keyboard, with the keys beside Open.
  await title(page, 'Thyme').focus()
  await expect(widget.locator('[data-slot=board-keys]')).toHaveText('Space picks it up')
  await page.keyboard.press('Space')
  await expect(heard(page)).toHaveText(/^Picked up Thyme, 3 of 5 in Needs care\./)
  await page.keyboard.press('ArrowDown')
  await expect(heard(page)).toHaveText('Thyme is the last card shown in Needs care.')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern', 'Thyme'])
  await expect(title(page, 'Thyme')).toBeFocused()
  await expect(notice(page)).toContainText('Moved Thyme to Vet booked.')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern'])
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Clover', 'Basil', 'Thyme'])

  // By pointer, between two cards. A card moved here stays in sight, though the lane shows 3 when it is loaded again.
  const basil = await middle(page, 'Basil')
  expect(await drag(page, 'Fern', { x: basil.x, y: basil.top + 6 })).toEqual(['before Basil'])
  await expect(notice(page)).toContainText('Moved Fern to Needs care.')
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Clover', 'Fern', 'Basil', 'Thyme'])
  await expect(lane(page, 'Needs care')).toContainText('+2 more')

  // Below the last card a lane shows, it comes right after it, and stays there once the board is loaded again.
  const loaded = page.waitForResponse(answer => new URL(answer.url()).pathname === '/api/v1/board')
  const last = await middle(page, 'Thyme')
  expect(await drag(page, 'Willow', { x: last.x, y: last.bottom + 16 })).toEqual(['end Needs care'])
  await expect(notice(page)).toContainText('Moved Willow to Needs care.')
  await loaded
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Clover', 'Fern', 'Basil', 'Thyme', 'Willow'])
  await expect(lane(page, 'Needs care')).toContainText('+2 more')

  await widget.getByRole('link', { name: 'Open' }).click()
  await expect(page).toHaveURL(new RegExp(`/boards\\?board=${view}`))
  await expect
    .poll(() => inLane(page, 'Needs care'))
    .toEqual(['Clover', 'Fern', 'Basil', 'Thyme', 'Willow', 'Pepper', 'Juniper'])
  expect((await (await page.request.get(`/api/v1/entries/${ids.Willow}`)).json()).values.health).toBe(
    option('Needs care'),
  )
})

test('a board with a sort of its own follows it on the home screen too', async ({ page }) => {
  const { type, view } = await sanctuary(page, { sort: [{ field: 'name' }] })
  await toHome(page, type, view)
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Juniper', 'Pepper', 'Thyme'])
  await title(page, 'Juniper').focus()
  await page.keyboard.press('Shift+ArrowDown')
  await expect(heard(page)).toHaveText('This board follows its sort, which chooses the spot.')
  const thyme = await middle(page, 'Thyme')
  expect(await drag(page, 'Pepper', { x: thyme.x, y: thyme.bottom - 4 })).toEqual([])
  await expect.poll(() => inLane(page, 'Needs care')).toEqual(['Juniper', 'Pepper', 'Thyme'])
  await title(page, 'Juniper').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Fern', 'Juniper'])
})

test('a move on the home screen shows on the full board in another tab, and the other way round', async ({ page }) => {
  const { type, view } = await sanctuary(page)
  await toHome(page, type, view)
  const other = await page.context().newPage()
  await other.goto(`/boards?board=${view}`)
  await expect.poll(() => inLane(other, 'Vet booked')).toEqual(['Fern'])
  /** As when someone goes back to a tab. */
  const back = (to: Page) => to.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))

  const saved = page.waitForResponse(answer => answer.request().method() === 'PATCH')
  await title(page, 'Thyme').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await saved
  await back(other)
  await expect.poll(() => inLane(other, 'Vet booked')).toEqual(['Thyme', 'Fern'])

  await title(other, 'Pepper').focus()
  await other.keyboard.press('Shift+ArrowRight')
  await expect(notice(other)).toContainText('Moved Pepper to Vet booked.')
  await expect.poll(() => inLane(other, 'Needs care')).toEqual(['Juniper'])
  await back(page)
  await expect.poll(() => inLane(page, 'Vet booked')).toEqual(['Pepper', 'Thyme', 'Fern'])
  await other.close()
})

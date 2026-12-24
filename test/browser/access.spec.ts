// Can everyone use it: with a screen reader, by keyboard and on a small phone.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, type Page, test } from '@playwright/test'
import { line } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

/** The little of axe that is used. */
interface Axe {
  run(
    context: Document,
    options: object,
  ): Promise<{ violations: { id: string; help: string; nodes: { target: unknown[] }[] }[] }>
}

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
/** What WCAG 2.2 level AA asks for. The "best-practice" rules are left out on purpose, because they are advice, not the standard. */
const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true }

/** A little of everything, so that every screen has something on it. */
async function someThings(page: Page) {
  const place = await addType(page, { name: 'Place', plural: 'Places', fields: [name] })
  const song = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    icon: 'music',
    fields: [
      name,
      { name: 'Tempo', kind: 'number', unit: 'bpm', inList: true },
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Finished' }], inList: true },
      { name: 'Lyrics', kind: 'rich_text' },
      { name: 'Moods', kind: 'tags' },
      { name: 'Played at', kind: 'link', to: [place.id], many: true },
      { name: 'Weight', kind: 'number', running: true },
      { name: 'Done', kind: 'toggle' },
      { name: 'Written', kind: 'date' },
      { name: 'Score', kind: 'file' },
    ],
  })
  await addEntry(page, place, { name: 'Old mill' })
  await addEntry(page, song, { name: 'Harbour lights', tempo: 110 })
  const { id } = await addEntry(page, song, { name: 'Tide', tempo: 90, stage: 'Idea' })
  return { song, id }
}

/** Everything that axe finds, as short lines that say where to look. */
async function faults(page: Page) {
  // Menus and dialogs fade in, and half way they would look too pale.
  await page.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished.catch(() => undefined))))
  // Not as a script tag, which the page's security rules refuse.
  await page.evaluate(axe)
  const found = await page.evaluate(
    async tags =>
      (await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: { type: 'tag', values: tags } }))
        .violations,
    rules,
  )
  return found.map(each => `${each.id}: ${each.nodes[0]?.target.join(' ')} (${each.help})`)
}

const open = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

test('no screen has a fault that a screen reader or a keyboard would meet, in light and dark', async ({
  page,
  browser,
}) => {
  const { song, id } = await someThings(page)
  const jo = await invite(page, browser, 'Jo', { role: 'viewer', usual: 'view' })
  const person = (await (await page.request.get('/api/v1/members')).json()).items.find(
    (each: { name: string }) => each.name === 'Jo',
  )
  const view = { type: song.id, name: 'Stages', shared: true, shape: { display: 'board' } }
  const board = (await (await page.request.post('/api/v1/views', { data: view })).json()).id
  /** An address, and then what to press there. */
  const at = (path: string, then?: (page: Page) => Promise<unknown>) => async () => {
    await page.goto(path)
    await then?.(page)
  }
  const screens: [string, () => Promise<unknown>][] = [
    ['home', at('/')],
    ['arranging home', at('/', () => open(page, 'Arrange'))],
    ['a list', at(`/t/${song.key}`)],
    [
      'a list with a filter',
      at(`/t/${song.key}`, async () => {
        await open(page, 'Filter')
        await page.getByLabel('Field').selectOption('Tempo')
      }),
    ],
    [
      'a list with a filter on a link, choosing',
      at(`/t/${song.key}`, async () => {
        await open(page, 'Filter')
        await page.getByLabel('Field').selectOption('Played at')
        await page.getByText('Choose one', { exact: true }).click()
        await expect(page.getByRole('option', { name: 'Old mill' })).toBeVisible()
      }),
    ],
    [
      'an entry',
      at(`/entries/${id}`, async () => {
        // The toolbar of the main text shows only while the cursor is in it.
        await page.getByLabel('Lyrics', { exact: true }).click()
        await expect(page.getByRole('toolbar').first()).toBeVisible()
      }),
    ],
    [
      'the menu for a field of one entry',
      at(`/entries/${id}`, async () => {
        await expect(page.locator('[data-slot=face]')).toBeVisible()
        await page.getByRole('combobox', { name: 'Add…' }).click()
      }),
    ],
    ['earlier versions', at(`/entries/${id}/history`)],
    ['a board', at(`/boards?board=${board}`)],
    [
      'a card picked up on a board',
      at(`/boards?board=${board}`, async () => {
        await page.getByRole('link', { name: 'Tide', exact: true }).focus()
        await page.keyboard.press('Space')
        await expect(page.locator('[data-held]')).toBeVisible()
      }),
    ],
    [
      'a board on the home screen',
      at('/', async () => {
        const widgets = [{ id: board, kind: 'board', type: song.id, view: board, wide: true }]
        expect((await page.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
        await page.reload()
        await expect(page.locator('[data-widget=board] [data-slot=lane]').first()).toBeVisible()
        expect((await page.request.delete('/api/v1/home')).status()).toBe(204)
      }),
    ],
    ['a new type', at('/types/new?from=blank')],
    ['the settings of a field', at('/types/new?from=blank', () => open(page, 'Settings of Name'))],
    ['an old type', at(`/types/${song.id}`)],
    ['members', at('/members')],
    ['inviting', at('/members', () => open(page, 'Invite someone'))],
    ['a person', at(`/members/${person.id}`)],
    ['settings', at('/settings')],
    ['activity', at('/activity')],
    ['the account', at('/account')],
    [
      'a search',
      at('/search', async () => {
        await page.getByLabel('What are you looking for?').fill('Tide')
        await expect(page.getByRole('link', { name: 'Tide' })).toBeVisible()
      }),
    ],
    ['the menu for light and dark', at('/', () => open(page, 'Light or dark'))],
  ]
  const seen: string[] = []
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    for (const [where, go] of screens) {
      await go()
      await expect(page.locator('main'), where).toBeVisible()
      for (const fault of await faults(page)) seen.push(`${scheme}, ${where}: ${fault}`)
    }
    await jo.emulateMedia({ colorScheme: scheme })
    await jo.goto('/')
    await expect(jo.getByRole('heading', { name: 'Home' })).toBeVisible()
    for (const fault of await faults(jo)) seen.push(`${scheme}, someone who sees little: ${fault}`)
  }
  // Signed out: the page for signing in.
  const out = await browser.newContext()
  const visitor = await out.newPage()
  await visitor.goto('/')
  await expect(visitor.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  for (const fault of await faults(visitor)) seen.push(`signing in: ${fault}`)
  expect(seen).toEqual([])
})

test('the first Tab offers to skip the menu, and Enter lands in the content', async ({ page }) => {
  await someThings(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('button', { name: 'Skip to the content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
})

test('each new screen says its title once, and typing a title says nothing', async ({ page }) => {
  const { id } = await someThings(page)
  const said = page.locator('[role=status].sr-only')
  await page.goto('/')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(said).toHaveText('Settings')
  await page.getByRole('link', { name: 'Activity', exact: true }).click()
  await expect(said).toHaveText('Activity')
  await page.goto(`/entries/${id}`)
  await expect(said).toHaveText('')
  await page.getByRole('link', { name: 'Songs', exact: true }).first().click()
  await expect(said).toHaveText('Songs')

  // From here on, count what the line says.
  await page.evaluate(() => {
    const line = document.querySelector('[role=status].sr-only') as Node
    const all: string[] = []
    new MutationObserver(() => all.push(line.textContent ?? '')).observe(line, {
      subtree: true,
      childList: true,
      characterData: true,
    })
    Object.assign(window, { said: all })
  })
  await page.getByRole('link', { name: 'Tide' }).click()
  await page.getByLabel('Name').pressSequentially(' again', { delay: 30 })
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['Tide'])
})

test('nothing scrolls sideways at 320 pixels, which is also 1280 at 400% zoom', async ({ page }) => {
  const { song, id } = await someThings(page)
  await page.setViewportSize({ width: 320, height: 640 })
  const places = [
    '/',
    `/t/${song.key}`,
    `/entries/${id}`,
    `/entries/${id}/history`,
    '/types/new?from=blank',
    `/types/${song.id}`,
    '/members',
    '/settings',
    '/activity',
    '/account',
    '/search',
  ]
  for (const place of places) {
    await page.goto(place)
    await expect(page.getByRole('main')).toBeVisible()
    const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(wider, `${place} is wider than the screen`).toBeLessThanOrEqual(0)
  }
})

// The name of a field is typed straight after "Add…" is pressed, as the first thing a keyboard user does.
test('what is typed straight after pressing Add… lands in the box that names the field', async ({ page }) => {
  const { song } = await someThings(page)
  await page.goto(`/entries/new?type=${song.key}`)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fast')
  await page.getByRole('combobox', { name: 'Add…' }).click()
  await page.keyboard.type('Color')
  await expect(page.getByRole('combobox', { name: 'Name a field' })).toHaveValue('Color')
})

test('what is typed straight after adding something lands in it, and closing a window goes back to its button', async ({
  page,
}) => {
  const { song } = await someThings(page)
  await page.goto(`/entries/new?type=${song.key}`)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fast')
  for (const [n, delay] of [0, 0, 80].entries()) {
    await page.getByRole('combobox', { name: 'Add…' }).click()
    await page.keyboard.type(`Color ${n}`, { delay })
    await expect(page.getByRole('combobox', { name: 'Name a field' })).toHaveValue(`Color ${n}`)
    await page.keyboard.press('Enter')
    // What is typed next lands in the value of the field that was just added.
    await page.keyboard.type(`Red ${n}`, { delay })
    await page.keyboard.press('Enter')
    await expect(line(page, `Color ${n}`)).toContainText(`Red ${n}`)
  }

  await page.goto(`/types/${song.id}`)
  await page.getByRole('button', { name: 'Add a field', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Key')
  await expect(page.getByLabel('Field name').last()).toHaveValue('Key')

  await page.goto('/members')
  const invite = page.getByRole('button', { name: 'Invite someone' })
  await invite.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(invite).toBeFocused()
})

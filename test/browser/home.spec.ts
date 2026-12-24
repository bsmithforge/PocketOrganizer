import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.delete('/api/v1/home')
})
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await page.request.delete('/api/v1/home')
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true }
const widget = (page: Page, title: string) =>
  page.locator('[data-widget]').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
/** The headings of the widgets, in the order they stand. */
const titles = (page: Page) => page.locator('[data-widget] h2')
const arranging = (page: Page) => page.getByRole('region', { name: 'Arrange' })
const view = async (page: Page, type: { id: string }, viewName: string) => {
  const data = { type: type.id, name: viewName, shared: true, shape: { columns: [] } }
  const made = await page.request.post('/api/v1/views', { data })
  expect(made.status(), await made.text()).toBe(201)
  return made.json()
}
async function twoTypes(page: Page) {
  const songs = await addType(page, { name: 'Song', plural: 'Songs', fields: [name] })
  const tools = await addType(page, { name: 'Tool', plural: 'Tools', fields: [name] })
  return { songs, tools }
}

test('an empty install points at what to do, and has no arranging', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Nothing to keep track of yet')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Add a type' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Arrange' })).toHaveCount(0)
  await expect(page.locator('[data-widget]')).toHaveCount(0)
})

test('the starting widgets fit what is there', async ({ page }) => {
  const { songs, tools } = await twoTypes(page)
  await addType(page, { name: 'Plant', plural: 'Plants', fields: [name] })
  await page.goto('/')
  // Nothing written yet: a list of each type, and no list of changes.
  await expect(titles(page)).toHaveText(['Plants', 'Songs', 'Tools'])
  await expect(widget(page, 'Songs')).toContainText('Nothing here yet')

  await addEntry(page, tools, { name: 'Hammer' })
  await addEntry(page, tools, { name: 'Saw' })
  await addEntry(page, songs, { name: 'Harbour lights' })
  await page.goto('/')
  // The type with most entries first, those without any left out, and the changes last.
  await expect(titles(page)).toHaveText(['Tools', 'Songs', 'Recent changes'])
  await expect(widget(page, 'Tools').getByRole('link', { name: 'Saw' })).toBeVisible()
  await expect(widget(page, 'Recent changes')).toContainText('Harbour lights')
  await expect(widget(page, 'Recent changes')).toContainText('Sam Lee added it')
  // With two lists side by side, the changes have a line of their own.
  const box = async (title: string) => (await widget(page, title).boundingBox())!
  const [a, b, c] = [await box('Tools'), await box('Songs'), await box('Recent changes')]
  expect(a.y).toBe(b.y)
  expect(c.y).toBeGreaterThan(a.y)
  expect(c.width).toBeGreaterThan(a.width * 1.8)
  // On a phone, who did what wraps rather than being cut off.
  await page.setViewportSize({ width: 360, height: 800 })
  const did = widget(page, 'Recent changes').getByText('Sam Lee added it').first()
  await expect(did).toBeVisible()
  expect(await did.evaluate(each => each.scrollWidth <= each.clientWidth)).toBe(true)
  expect(await did.evaluate(each => getComputedStyle(each).textOverflow)).not.toBe('ellipsis')
})

test('a list of a view is added, moved, made wide and removed, and stays so after loading again', async ({ page }) => {
  const { songs } = await twoTypes(page)
  for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'])
    await addEntry(page, songs, { name: title })
  await view(page, songs, 'Calm')
  await page.goto('/')
  await expect(titles(page)).toHaveText(['Songs', 'Recent changes'])
  // Five, and a way to the rest.
  await expect(widget(page, 'Songs').getByRole('listitem')).toHaveCount(5)
  await expect(widget(page, 'Songs').getByRole('link', { name: 'See all 7' })).toBeVisible()

  await page.getByRole('button', { name: 'Arrange' }).click()
  await expect(page.getByRole('button', { name: 'Arrange' })).toHaveCount(0)
  // Each choice has a name, and only what isn't there yet is offered.
  const more = arranging(page).getByLabel('Something else to show')
  await expect(more.locator('option')).toHaveText(['Songs: Calm', 'Tools'])
  await more.selectOption({ label: 'Songs: Calm' })
  await arranging(page).getByRole('button', { name: 'Add it' }).click()
  await expect(titles(page)).toHaveText(['Songs', 'Recent changes', 'Calm'])
  await expect(more.locator('option')).toHaveText(['Tools'])

  // By keyboard: the handle keeps the focus, and what is said is a sentence.
  const handle = arranging(page).getByRole('button', { name: 'Move Songs: Calm' })
  await handle.focus()
  await page.keyboard.press('ArrowUp')
  await expect(titles(page)).toHaveText(['Songs', 'Calm', 'Recent changes'])
  await expect(handle).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(titles(page)).toHaveText(['Calm', 'Songs', 'Recent changes'])
  await expect(handle).toBeFocused()
  await expect(page.getByText('Songs: Calm is now 1 of 3')).toBeAttached()
  await page.keyboard.press('ArrowUp')
  await expect(titles(page)).toHaveText(['Calm', 'Songs', 'Recent changes'])

  // By dragging the handle of the changes to the top.
  const grip = arranging(page).getByRole('button', { name: 'Move Recent changes' })
  const from = (await grip.boundingBox())!
  const top = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 3, (from.y + top.y) / 2, { steps: 4 })
  await page.mouse.move(from.x + 3, top.y - 4, { steps: 6 })
  await page.mouse.up()
  await expect(titles(page)).toHaveText(['Recent changes', 'Calm', 'Songs'])

  // Full width.
  const box = async (title: string) => (await widget(page, title).boundingBox())!
  const before = await box('Calm')
  await arranging(page).getByRole('switch', { name: 'Songs: Calm: full width' }).click()
  await expect.poll(async () => (await box('Calm')).width).toBeGreaterThan(before.width * 1.8)

  await page.reload()
  await expect(titles(page)).toHaveText(['Recent changes', 'Calm', 'Songs'])
  expect((await box('Calm')).width).toBeGreaterThan(before.width * 1.8)
  const kept = await (await page.request.get('/api/v1/home')).json()
  expect(kept.widgets.map((each: { kind: string; wide?: boolean }) => [each.kind, each.wide ?? false])).toEqual([
    ['recent', false],
    ['list', true],
    ['list', false],
  ])

  await page.getByRole('button', { name: 'Arrange' }).click()
  await arranging(page).getByRole('button', { name: 'Take Songs: Calm off the home screen' }).click()
  await expect(titles(page)).toHaveText(['Recent changes', 'Songs'])
  await page.reload()
  await expect(titles(page)).toHaveText(['Recent changes', 'Songs'])

  // Start again.
  await page.getByRole('button', { name: 'Arrange' }).click()
  await arranging(page).getByRole('button', { name: 'Start again' }).click()
  await expect(titles(page)).toHaveText(['Songs', 'Recent changes'])
  await expect(arranging(page).getByRole('button', { name: 'Start again' })).toHaveCount(0)
  expect((await (await page.request.get('/api/v1/home')).json()).widgets).toBeNull()
})

test('the focus stays on the page while arranging', async ({ page }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Arrange' }).click()
  await arranging(page).getByRole('button', { name: 'Take Songs off the home screen' }).focus()
  await page.keyboard.press('Enter')
  await expect(titles(page)).toHaveText(['Recent changes'])
  // A removed button can't keep the focus, but it must not fall back to the top of the page.
  expect(await page.evaluate(() => document.activeElement?.tagName), 'focus after removing').not.toBe('BODY')
  await arranging(page).getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: 'Arrange' })).toBeFocused()
})

test('a widget whose view was deleted says so, and can be removed', async ({ page }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  const calm = await view(page, songs, 'Calm')
  const widgets = [
    { id: calm.id, kind: 'list', type: songs.id, view: calm.id },
    { id: 'recent', kind: 'recent' },
  ]
  expect((await page.request.put('/api/v1/home', { data: { widgets } })).ok()).toBe(true)
  await page.goto('/')
  await expect(widget(page, 'Calm')).toBeVisible()
  expect((await page.request.delete(`/api/v1/views/${calm.id}`)).ok()).toBe(true)
  await page.goto('/')
  await expect(widget(page, 'Songs')).toContainText('This view was deleted')
  await page.getByRole('button', { name: 'Arrange' }).click()
  await arranging(page).getByRole('button', { name: 'Take Songs: a view that is gone off the home screen' }).click()
  await expect(titles(page)).toHaveText(['Recent changes'])
  await page.reload()
  await expect(titles(page)).toHaveText(['Recent changes'])
})

test('a change to an entry shows in both widgets when going back', async ({ page }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'Harbour lights' })
  await page.goto('/')
  await widget(page, 'Songs').getByRole('link', { name: 'Harbour lights' }).click()
  await page.getByRole('textbox', { name: /^Name/ }).fill('Harbour lights, slower')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(widget(page, 'Songs').getByRole('link', { name: 'Harbour lights, slower' })).toBeVisible()
  await expect(widget(page, 'Recent changes').getByRole('link', { name: 'Harbour lights, slower' })).toBeVisible()
})

test('the plus adds an entry, only for those who may', async ({ page, browser }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  await page.goto('/')
  await widget(page, 'Songs').getByRole('link', { name: 'Add Song' }).click()
  await expect(page).toHaveURL(/\/entries\/new/)
  const reader = await invite(page, browser, 'Rae', { role: 'viewer', usual: 'view' })
  await reader.goto('/')
  await expect(widget(reader, 'Songs')).toBeVisible()
  await expect(reader.getByRole('link', { name: 'Add Song' })).toHaveCount(0)
})

test('someone who may see one type sees nothing of the others', async ({ page, browser }) => {
  const { songs, tools } = await twoTypes(page)
  await addEntry(page, songs, { name: 'Harbour lights' })
  await addEntry(page, tools, { name: 'Secret hammer' })
  await view(page, tools, 'Heavy ones')
  const jo = await invite(page, browser, 'Jo', { role: 'viewer', usual: 'none', types: { [songs.id]: 'view' } })
  await jo.goto('/')
  await expect(titles(jo)).toHaveText(['Songs', 'Recent changes'])
  await jo.getByRole('button', { name: 'Arrange' }).click()
  await expect(arranging(jo)).toBeVisible()
  await expect(arranging(jo).getByLabel('Something else to show')).toHaveCount(0)
  // Not in the screen, and not in the choices.
  for (const each of ['Tool', 'hammer', 'Heavy']) await expect(jo.locator('body')).not.toContainText(each)
  const tried = await jo.request.put('/api/v1/home', {
    data: { widgets: [{ id: tools.id, kind: 'list', type: tools.id }] },
  })
  expect([400, 404]).toContain(tried.status())
  expect(await tried.text()).not.toMatch(/hammer/i)
  await addEntry(page, tools, { name: 'Another secret' })
  await jo.reload()
  await expect(jo.locator('body')).not.toContainText('secret', { ignoreCase: true })
})

test('a person who can see no type is told so, without a way to add one', async ({ page, browser }) => {
  const { tools } = await twoTypes(page)
  await addEntry(page, tools, { name: 'Hammer' })
  const jo = await invite(page, browser, 'Jo', { role: 'viewer', usual: 'none' })
  await jo.goto('/')
  await expect(jo.getByText('Nothing to keep track of yet')).toBeVisible()
  await expect(jo.getByRole('link', { name: 'Add a type' })).toHaveCount(0)
  await expect(jo.locator('body')).not.toContainText('Hammer')
})

test('each person has their own home screen', async ({ page, browser }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Arrange' }).click()
  await arranging(page).getByRole('button', { name: 'Take Songs off the home screen' }).click()
  await expect(titles(page)).toHaveText(['Recent changes'])
  await jo.goto('/')
  await expect(titles(jo)).toHaveText(['Songs', 'Recent changes'])
})

/** Everything that can be pressed, typed in or chosen has a name, and the headings go down one level at a time. */
const reads = async (page: Page, where: string) => {
  const found = await page.evaluate(() => {
    const named = (each: Element) =>
      each.getAttribute('aria-label') ||
      each.getAttribute('aria-labelledby') ||
      (each as HTMLInputElement).labels?.length ||
      each.textContent?.trim() ||
      each.getAttribute('title')
    const unnamed = [
      ...document.querySelectorAll(
        'button, a[href], input:not([type=hidden], [aria-hidden=true], [hidden]), select, textarea, [role=switch], [role=radio]',
      ),
    ]
      .filter(each => !named(each))
      .map(each => each.outerHTML.slice(0, 100))
    const levels = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(each => Number(each.tagName[1]))
    return { unnamed, levels }
  })
  expect(found.unnamed, `${where}: no name`).toEqual([])
  expect(found.levels[0], `${where}: starts with a main heading`).toBe(1)
  found.levels.forEach((level, i) => {
    if (i) expect(level - found.levels[i - 1]!, `${where}: heading ${i} skips a level`).toBeLessThanOrEqual(1)
  })
}

test('every control has a name and the headings are in order', async ({ page }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  await view(page, songs, 'Calm')
  await page.goto('/')
  await expect(widget(page, 'Songs')).toBeVisible()
  await reads(page, 'home')
  await page.getByRole('button', { name: 'Arrange' }).click()
  await expect(arranging(page)).toBeVisible()
  await reads(page, 'arranging')
  await page.goto('/settings')
  await expect(page.getByLabel('Time zone')).toBeVisible()
  await reads(page, 'settings')
})

test('Arrange keeps focus while loading and Done brings it back', async ({ page }) => {
  await addType(page, { name: 'Song', plural: 'Songs', fields: [name] })
  const load = Promise.withResolvers<void>()
  await page.route('**/assets/arrange-*.js', async route => {
    await load.promise
    await route.continue()
  })
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Arrange' })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(button).toHaveAttribute('aria-busy', 'true')
  await expect(button).toBeFocused()
  await expect(widget(page, 'Songs')).toBeVisible()
  load.resolve()
  const panel = arranging(page)
  await expect(panel).toBeFocused()
  for (const control of [
    panel.getByRole('button', { name: 'Move Songs' }),
    panel.getByRole('switch', { name: 'Songs: full width' }),
    panel.getByRole('button', { name: 'Take Songs off the home screen' }),
    panel.getByLabel('Something else to show'),
    panel.getByRole('button', { name: 'Add it' }),
    panel.getByRole('button', { name: 'Done' }),
  ]) {
    await page.keyboard.press('Tab')
    await expect(control).toBeFocused()
  }
  await page.keyboard.press('Enter')
  await expect(button).toBeFocused()
})

test('the widgets still work if Arrange cannot load', async ({ page }) => {
  const { songs } = await twoTypes(page)
  await addEntry(page, songs, { name: 'One' })
  await page.route('**/assets/arrange-*.js', route => route.abort())
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Arrange' })
  await button.press('Enter')
  await expect(page.getByRole('alert')).toContainText("Arrange couldn't load")
  await expect(button).toBeFocused()
  await widget(page, 'Songs').getByRole('link', { name: 'One' }).click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('One')
})

import { expect, type Page, test } from '@playwright/test'
import { kinds } from '../../src/shared/types.ts'
import { reach } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

const background = () => getComputedStyle(document.body).backgroundColor

test('says so when the server has gone, and recovers', async ({ page }) => {
  await page.route('**/api/v1/session', route => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: "The server isn't answering" })).toBeVisible({ timeout: 15_000 })
  await page.unroute('**/api/v1/session')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('follows the device, or a choice that is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const dark = await page.evaluate(background)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => page.evaluate(background)).not.toBe(dark)

  // By keyboard alone
  await page.getByRole('button', { name: 'Light or dark' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'Same as this device' })).toBeChecked()
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(background)).toBe(dark)
  await page.reload()
  expect(await page.evaluate(background)).toBe(dark)
})

/** Everything on the page that can be read, seen or heard. */
const words = () => {
  const found: string[] = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent!.trim()
    if (text && !walk.currentNode.parentElement!.closest('script, style')) found.push(text)
  }
  for (const each of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]'))
    for (const name of ['aria-label', 'title', 'placeholder', 'alt'])
      if (each.getAttribute(name)) found.push(each.getAttribute(name)!)
  return found
}
/** A day, with or without a year or a time, as the browser writes it. */
const date = /^[A-Z][a-z]{2} \d{1,2}(, \d{4}(, [\d:]+\s[AP]M)?)?$/
/** Finds everything that isn't in the pretend language. What people typed themselves stays as it is. */
const checker = (page: Page, typed: string[]) => async (what: string) => {
  const isPlain = (each: string) => !/^(⟦.*⟧|\d+$)/s.test(each) && !date.test(each) && !typed.includes(each)
  expect((await page.evaluate(words)).filter(isPlain), what).toEqual([])
}

test('every word is translated', async ({ page }) => {
  const typed = [
    'Harbour',
    'Sam Lee',
    'sam@example.com',
    'Knots',
    'Knot',
    'knot',
    'person',
    'Title',
    'title',
    'Mood',
    'Calm',
    'Old',
  ]
  const check = checker(page, typed)
  const open = async (path: string) => {
    await page.goto(path.includes('#') ? path.replace('#', '?lang=test#') : `${path}?lang=test`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/⟦|Sam Lee/)
    await page.waitForLoadState('networkidle')
    await check(path)
  }
  await open('/')
  await page.getByRole('button').last().click()
  await check('signing in with nothing filled in')
  await page.getByRole('button').first().click()
  await expect(page.getByRole('menu')).toBeVisible()
  await check('the theme menu')
  await open('/join#nothing')

  await openAsOwner(page)
  for (const path of ['/', '/members', '/types/new', '/account', '/nothing']) await open(path)
  await page.goto('/members?lang=test')
  await page.getByRole('main').getByRole('link').first().click()
  await expect(page.getByRole('radio').first()).toBeVisible()
  await check('one person')
  await page.goto('/members?lang=test')
  await page.getByRole('main').getByRole('button').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check('inviting someone')

  const { id, key } = await addType(page, {
    name: 'Knot',
    plural: 'Knots',
    private: true,
    fields: [
      { name: 'Title', kind: 'text', title: true },
      { name: 'Mood', kind: 'choice', options: [{ name: 'Calm' }] },
      { name: 'Old', kind: 'number', hidden: true },
    ],
  })
  for (const path of ['/', `/t/${key}`]) {
    await page.goto(`${path}?lang=test`)
    await expect(page.getByRole('main').getByText('Knots')).toBeVisible()
    await check(path)
  }
  await page.goto(`/types/${id}?lang=test`)
  await page.locator('[data-field] [aria-expanded]').nth(1).click()
  await check('changing a type')
  await page.getByRole('main').getByRole('button').first().click()
  await expect(page.getByRole('radio', { checked: true }).first()).toBeVisible()
  await check('choosing an icon')
  await removeTypes(page)

  const type = await addType(page, {
    name: 'Knot',
    plural: 'Knots',
    guidance: 'Calm',
    fields: [
      { name: 'Title', kind: 'text', title: true },
      // Looks at the form of every kind of field, and at how it is read.
      ...kinds.map(kind => ({
        name: 'Mood',
        key: `mood_${kind}`,
        kind,
        required: true,
        hidden: false,
        ...(kind.startsWith('choice') ? { options: [{ name: 'Calm' }] } : {}),
      })),
    ].map((each, i) => (i ? { ...each, name: `Mood ${i}` } : each)),
  })
  const names = type.fields.map((each: { name: string }) => each.name)
  typed.push(...names, ...names.map((each: string) => `${each}: `.trim()))
  await page.goto('/t/knot?lang=test')
  await expect(page.getByText('⟦').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  await check('a type without entries')
  await page.goto('/entries/new?type=knot&lang=test')
  await expect(page.getByRole('switch')).toBeVisible()
  await check('a new entry')
  // Reaching for a link opens its search at once.
  await reach(page, `Mood ${kinds.indexOf('link') + 1}`)
  await expect(page.getByRole('status').filter({ hasText: '⟦' })).toBeVisible()
  await check('choosing a link')
  await page.keyboard.press('Escape')
  await page.locator('[data-slot=add-any]').click()
  await expect(page.getByRole('combobox').and(page.locator('[data-slot=input]'))).toBeFocused()
  await check('naming a field of its own')
  typed.push('Own')
  await page.keyboard.type('Own')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-part^=extra]')).toBeVisible()
  await check('a field of its own')

  const linked = await addEntry(page, type, { title: 'Old' })
  const entry = await addEntry(page, type, { title: 'Title', mood_toggle: true, mood_link: [linked.id] })
  for (const [path, what] of [
    [`/entries/${entry.id}`, 'an entry'],
    [`/entries/${linked.id}`, 'an entry that is linked to'],
    ['/t/knot', 'a list'],
  ] as const) {
    await page.goto(`${path}?lang=test`)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('⟦').first()).toBeVisible()
    await check(what)
  }
  // Every way to shape a list, for every kind of field.
  const panel = page.locator('#list-panel')
  const panels = page.getByRole('main').locator('[aria-controls=list-panel]')
  await page.goto('/t/knot?lang=test')
  await panels.nth(0).click()
  for (const field of await panel
    .locator('select option')
    .evaluateAll(all => all.map(each => each.getAttribute('value')!))) {
    await panel.locator('select').first().selectOption(field)
    const how = panel.locator('select').nth(1)
    const tests = field
      ? await how.locator('option').evaluateAll(all => all.map(each => each.getAttribute('value')!))
      : []
    for (const test of tests) {
      await how.selectOption(test)
      await check(`a filter for ${field} with ${test}`)
    }
  }
  await panel.getByRole('button').last().click()
  await expect(panel.locator('select')).toHaveCount(4)
  await check('a second condition')
  await panels.nth(1).click()
  for (const { id } of type.fields) {
    const choices = panel.locator('select').first()
    if (!(await choices.locator(`option[value="${id}"]`).count())) continue
    await choices.selectOption(id)
    await expect(panel.locator('select')).toHaveCount(2)
    await check(`sorting by ${id}`)
  }
  await panel.getByRole('button').last().click()
  await expect(panel.locator('select')).toHaveCount(4)
  await check('sorting by two things')
  await panels.nth(2).click()
  const language = await page.evaluate(() => navigator.language)
  typed.push(new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }).format(new Date()))
  for (const value of await panel.locator('option').evaluateAll(all => all.map(each => each.getAttribute('value')!))) {
    const answer = value && page.waitForResponse(each => each.url().includes('group%22%3A%7B'))
    await panel.locator('select').first().selectOption(value)
    await answer
    await page.waitForLoadState('networkidle')
    if (value) await expect(page.locator('tbody th').first()).toBeVisible()
    await check(`groups by ${value}`)
  }
  await panels.nth(3).click()
  await expect(panel.getByRole('checkbox').first()).toBeVisible()
  await check('columns')
  await page.getByRole('searchbox').fill('nowhere')
  await expect(page.getByRole('table')).toHaveCount(0)
  await check('a list where nothing fits')

  const view = { type: type.id, name: 'Calm', shared: true, shape: { columns: [] } }
  const made = await page.request.post('/api/v1/views', { data: view })
  expect(made.status(), await made.text()).toBe(201)
  await page.goto(`/t/knot?view=${(await made.json()).id}&lang=test`)
  for (const [i, what] of ['changing a view', 'deleting a view'].entries()) {
    await page.getByRole('main').locator('[data-slot=dialog-trigger]').nth(i).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await check(what)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.getByRole('columnheader').getByRole('button').click()
  await expect(page.getByRole('main').locator('[data-slot=dialog-trigger]')).toHaveCount(1)
  await check('a view with changes')
  // A board, in its list, on the Boards page and on the home screen.
  const board = await page.request.post('/api/v1/views', { data: { ...view, shape: { display: 'board' } } })
  expect(board.status(), await board.text()).toBe(201)
  const boardId = (await board.json()).id
  await page.goto(`/t/knot?view=${boardId}&lang=test`)
  await expect(page.locator('[data-slot=lane]').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  await check('a board')
  await page.goto('/boards?lang=test')
  await expect(page.locator('[data-slot=lane]').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  await check('the Boards page')
  await page.getByRole('main').locator('[aria-haspopup=menu]').first().click()
  await expect(page.getByRole('menuitem').first()).toBeVisible()
  await check('choosing a type for a new board')
  await page.keyboard.press('Escape')
  const widgets = [{ id: boardId, kind: 'board', type: type.id, view: boardId, wide: true }]
  expect((await page.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
  await page.goto('/?lang=test')
  await expect(page.locator('[data-widget=board] [data-slot=lane]').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  await check('a board on the home screen')
  expect((await page.request.delete('/api/v1/home')).status()).toBe(204)

  for (const path of ['/t/knot?view=nothing&', '/search?text=nowhere&', '/search?text=title&']) {
    await page.goto(`${path}lang=test`)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('⟦').first()).toBeVisible()
    await check(path)
  }

  await page.goto(`/entries/${linked.id}?lang=test`)
  await page.locator('button:has(svg.lucide-ellipsis)').click()
  await page
    .getByRole('menuitem')
    .filter({ has: page.locator('svg.lucide-trash-2') })
    .click()
  await expect(page.locator('section[role="status"]')).toBeVisible()
  await check('deleting')
  await expect(page).toHaveURL(/t\/knot/)
  for (const path of ['/t/knot/trash', `/entries/${linked.id}`]) {
    await page.goto(`${path}?lang=test`)
    await expect(page.getByRole('button', { name: '⟦' }).first()).toBeVisible()
    await check(path)
  }
  await page.goto(`/types/${type.id}?lang=test`)
  await page.locator('section [data-slot=dialog-trigger]').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check('trying the form')
  await removeTypes(page)

  await page.goto('/types/new?from=person&lang=test')
  await page.getByRole('main').locator('[aria-haspopup=menu]').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await check('a new type, and the kinds of fields')
})

test('every word about the log is translated', async ({ page }) => {
  await openAsOwner(page)
  const typed = ['Harbour', 'Sam Lee', 'Knots', 'Knot', 'Title', 'Size', 'Twist', 'One', 'Two', 'Calm', 'kg', '3 kg']
  typed.push('4 kg', '5 kg', 'knot', 'size', 'twist')
  const check = checker(page, typed)
  const fields = [
    { name: 'Title', kind: 'text', title: true },
    { name: 'Size', kind: 'number', unit: 'kg', running: true, required: true },
  ]
  const type = await addType(page, { name: 'Knot', plural: 'Knots', fields })
  const extra = [{ name: 'Twist', kind: 'text', running: true, value: 'Calm' }]
  const one = await addEntry(page, type, { title: 'One' }, extra)
  const two = await addEntry(page, type, { title: 'Two', size: 5 }, extra)
  const log = `/api/v1/entries/${one.id}/log`
  const said = async (data: object) => (await page.request.post(log, { data })).json()
  await said({ field: 'size', value: 3, at: '2026-01-05' })
  const wrong = await said({ field: 'size', value: 4, text: 'Calm' })
  await page.request.patch(`${log}/${wrong.id}`, { data: { marker: wrong.marker, value: null, at: '2026-01-06' } })
  const gone = await said({ text: 'Calm' })
  await page.request.delete(`${log}/${gone.id}`)
  await said({ text: 'Calm', links: [two.id] })
  const open = async (path: string) => {
    await page.goto(`${path}?lang=test`)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('⟦').first()).toBeVisible()
  }
  await open(`/entries/${one.id}`)
  const section = page.getByRole('region').filter({ has: page.locator('ol') })
  for (const each of await section.locator('summary').all()) await each.click()
  await check('an entry with a log')
  await page.locator('[data-part] button[aria-labelledby]').first().click()
  await check('a new value')
  for (const [name, wrongly] of [
    ['Size', 'much'],
    ['Twist', ''],
  ] as const) {
    if (wrongly) await page.getByLabel(name).first().fill(wrongly)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('alert').first()).toBeVisible()
  await check('a value that does not fit')
  await page.locator('[data-part] button:has(.lucide-calendar)').first().click()
  await expect(page.locator('input[type=time]')).toBeVisible()
  await check('choosing when')
  await page.keyboard.press('Escape')
  await page.locator('[data-part^=extra] [data-slot=field-line-name] button').click()
  await page.locator('[data-part^=extra] button:has(svg.lucide-x)').click()
  // Its values would go with it, so that asks first, and Escape keeps it.
  const asked = page.getByRole('alertdialog')
  await expect(asked).toBeVisible()
  await check('removing a field with a log')
  await page.keyboard.press('Escape')
  await expect(asked).toHaveCount(0)
  await expect(page.locator('[data-part^=extra]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await section.locator('li [aria-haspopup=menu]').first().click()
  await expect(page.getByRole('menu')).toBeVisible()
  await check('the menu of something in the log')
  await page.getByRole('menuitem').first().click()
  await check('correcting')
  await section.locator('li [data-slot=dialog-trigger]').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check('deleting from the log')

  await open(`/types/${type.id}`)
  await page.locator('[data-field] [aria-expanded]').nth(1).click()
  const adopt = page.getByRole('button', { name: 'Twist' })
  await expect(adopt).toBeVisible()
  await check('a field that several entries have')
  await adopt.click()
  await expect(page.getByRole('status').filter({ hasText: 'Twist' })).toBeVisible()
  await check('a field that was given to the type')
  await page.request.delete(`/api/v1/entries/${two.id}`)
  await open(`/entries/${two.id}`)
  await check('reading a log')
  await removeTypes(page)
})

test('every word about earlier versions is translated', async ({ page, browser }) => {
  await openAsOwner(page)
  const typed = [
    'Harbour',
    'Sam Lee',
    'Jo',
    'Knots',
    'Knot',
    'Title',
    'One',
    'Two',
    'Old',
    'New',
    'Size',
    'Mood',
    'Body',
  ]
  const check = checker(page, typed)
  const fields = [
    { name: 'Title', kind: 'text', title: true },
    { name: 'Size', kind: 'number' },
    { name: 'Mood', kind: 'tags' },
    { name: 'Body', kind: 'rich_text' },
  ]
  const type = await addType(page, { name: 'Knot', plural: 'Knots', fields })
  const { id } = await addEntry(page, type, { title: 'One', size: 3, mood: ['Old'], body: 'Old' })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  const path = `/api/v1/entries/${id}`
  const marker = async () => (await (await page.request.get(path)).json()).marker
  const asides = [{ id: crypto.randomUUID(), values: { title: 'Old' } }]
  const values = { title: 'Two', size: null, mood: ['New'], body: 'New' }
  await jo.request.patch(path, {
    data: { marker: await marker(), values, extra: [{ name: 'Old', kind: 'text' }], asides },
  })
  const { items } = await (await page.request.get(`${path}/history`)).json()
  expect(items).toHaveLength(3)
  await page.request.post(`${path}/history/${items.at(-1).id}/restore`, { data: { marker: await marker() } })
  const versions = (await (await page.request.get(`${path}/history`)).json()).items
  for (const at of ['', ...versions.map((each: { id: string }) => `/${each.id}`)]) {
    await page.goto(`/entries/${id}/history${at}?lang=test`)
    await expect(page.getByRole('main').getByText('⟦').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await check(at || 'the list')
  }
  await removeOthers(page)
  await removeTypes(page)
})

test('text can be read whatever the brand color', async ({ page }) => {
  await page.goto('/')
  for (const brand of [
    '',
    '#b3261e',
    '#e9a23b',
    '#ffee00',
    '#2f6b2f',
    '#00c2a8',
    '#6b4fa0',
    '#777777',
    '#000000',
    '#ffffff',
  ])
    for (const dark of [false, true]) {
      const low = await page.evaluate(
        ([brand, dark]) => {
          const root = document.documentElement
          root.style.setProperty('--brand', brand || null)
          root.classList.toggle('dark', dark)
          const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
          const brightness = (name: string) => {
            const sample = document.body.appendChild(document.createElement('i'))
            sample.style.color = `var(--${name})`
            canvas.fillStyle = getComputedStyle(sample).color
            sample.remove()
            canvas.fillRect(0, 0, 1, 1)
            const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map(each => {
              const part = each / 255
              return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
            }) as [number, number, number]
            return 0.2126 * r + 0.7152 * g + 0.0722 * b
          }
          return [
            ['foreground', 'background'],
            ['muted-foreground', 'background'],
            ['muted-foreground', 'muted'],
            ['link', 'background'],
            ['link', 'card'],
            ['primary-foreground', 'primary'],
            ['secondary-foreground', 'secondary'],
            ['destructive', 'card'],
          ]
            .map(([text, behind]) => {
              const [low, high] = [brightness(text!), brightness(behind!)].sort((a, b) => a - b) as [number, number]
              return { text, behind, contrast: Math.round(((high + 0.05) / (low + 0.05)) * 10) / 10 }
            })
            .filter(each => each.contrast < 4.5)
        },
        [brand, dark] as const,
      )
      expect(low, `${brand || 'our own color'}, ${dark ? 'dark' : 'light'}`).toEqual([])
    }
})

test('the icon of a type can be seen in every color', async ({ page }) => {
  await openAsOwner(page)
  await page.goto('/types/new?from=blank')
  await page.getByRole('main').getByRole('button').first().click()
  await expect(page.getByRole('radio', { name: 'Pink' })).toBeVisible()
  for (const dark of [false, true]) {
    const contrast = await page.evaluate(dark => {
      document.documentElement.classList.toggle('dark', dark)
      const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
      const brightness = (color: string) => {
        canvas.fillStyle = color
        canvas.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map(each => {
          const part = each / 255
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
        }) as [number, number, number]
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return [...document.querySelectorAll('[role=radio][data-tone]')].map(each => {
        const { color, backgroundColor } = getComputedStyle(each)
        const [low, high] = [brightness(color), brightness(backgroundColor)].sort((a, b) => a - b) as [number, number]
        return (high + 0.05) / (low + 0.05)
      })
    }, dark)
    expect(contrast).toHaveLength(10)
    expect(Math.min(...contrast)).toBeGreaterThan(4.5)
  }
})

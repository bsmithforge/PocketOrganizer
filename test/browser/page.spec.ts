// The one page of an entry: values that are text until someone reaches for them, and nothing written lost.

import { expect, type Page, test } from '@playwright/test'
import { choose, line, pickDate, reach, saved } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await removeTypes(page)
  await removeOthers(page)
})

const read = async (page: Page, id: string) => (await page.request.get(`/api/v1/entries/${id}`)).json()
const name = { name: 'Name', kind: 'text', title: true, required: true, inList: true }
const animal = {
  name: 'Animal',
  plural: 'Animals',
  guidance: 'Weigh each animal at the start of the month.',
  fields: [
    name,
    { name: 'Species', kind: 'choice', inList: true, options: [{ name: 'Goat' }, { name: 'Sheep' }] },
    { name: 'Stage', kind: 'choice', steps: true, options: [{ name: 'New' }, { name: 'Settled' }, { name: 'Gone' }] },
    { name: 'Arrived', kind: 'date' },
    { name: 'Enclosure', kind: 'text', required: true },
    { name: 'Weight', kind: 'number', unit: 'kg', running: true },
    { name: 'Chipped', kind: 'toggle' },
    { name: 'Diet', kind: 'long_text' },
  ],
}
/** Anything to type in, choose from or switch, which a line only has while it is being changed. */
const editors = (page: Page) =>
  page.locator('[data-slot=field-lines]').locator('input, select, textarea, [role=switch][aria-checked]:not(button)')

test('a value is text until someone reaches for it. Enter saves it, and Escape puts it back', async ({ page }) => {
  const type = await addType(page, animal)
  const goat = await addEntry(page, type, { name: 'Juniper', species: 'goat', enclosure: 'Paddock', chipped: false })
  await page.goto(`/entries/${goat.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Juniper')
  await expect(line(page, 'Enclosure')).toContainText('Paddock')
  await expect(editors(page)).toHaveCount(0)

  await line(page, 'Enclosure').getByRole('button').click()
  await expect(page.getByLabel('Enclosure', { exact: true })).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' 2')
  await page.keyboard.press('Enter')
  await expect(editors(page)).toHaveCount(0)
  await expect(line(page, 'Enclosure').getByRole('button')).toBeFocused()
  await saved(page)
  expect((await read(page, goat.id)).values.enclosure).toBe('Paddock 2')

  // Escape puts back what it was before it opened, by keyboard alone.
  await page.keyboard.press('Enter')
  await page.keyboard.type(' and the barn')
  await page.keyboard.press('Escape')
  await expect(line(page, 'Enclosure')).toContainText(/^Enclosure\s*Paddock 2$/)
  await expect(line(page, 'Enclosure').getByRole('button')).toBeFocused()
  await saved(page)
  expect((await read(page, goat.id)).values.enclosure).toBe('Paddock 2')

  // A choice saves when it is picked, a switch when it is flipped, and a step when it is chosen.
  await choose(page, 'Species', 'Sheep')
  await line(page, 'Chipped').getByRole('switch').click()
  await page.getByRole('button', { name: 'Settled' }).click()
  await expect(page.getByRole('button', { name: 'Settled' })).toHaveAttribute('aria-pressed', 'true')
  await saved(page)
  const option = (field: string, name: string) =>
    type.fields
      .find((each: { key: string }) => each.key === field)
      .options.find((each: { name: string }) => each.name === name).id
  expect((await read(page, goat.id)).values).toMatchObject({
    species: option('species', 'Sheep'),
    chipped: true,
    stage: option('stage', 'Settled'),
  })
  await expect(editors(page)).toHaveCount(0)
})

test('the face says what comes next, and each item of it does what it says', async ({ page }) => {
  const type = await addType(page, animal)
  const goat = await addEntry(page, type, { name: 'Juniper' })
  await page.goto(`/entries/${goat.id}`)
  // The type's advice is there while the entry is still bare.
  await expect(page.getByText(animal.guidance)).toBeVisible()
  const next = page.locator('[data-slot=next]')
  await next.getByRole('button', { name: 'Enclosure is needed' }).click()
  await expect(page.getByLabel('Enclosure', { exact: true })).toBeFocused()
  await page.keyboard.type('Paddock')
  await page.keyboard.press('Enter')
  await expect(next).toHaveCount(0)
  await expect(page.getByText(animal.guidance)).toHaveCount(0)
  await saved(page)

  // A running field shows its newest value with its day, and adding one keeps the one before.
  await reach(page, 'Weight')
  await page.getByLabel('New value of Weight').fill('13.4')
  await page.keyboard.press('Enter')
  await expect(line(page, 'Weight')).toContainText(/13\.4\s*kg\s*today/)
  await expect(line(page, 'Weight').getByRole('button').first()).toBeFocused()
  const log = (await (await page.request.get(`/api/v1/entries/${goat.id}/log`)).json()).items
  expect(log.map((each: { value: unknown }) => each.value)).toEqual([13.4])
})

test('empty fields wait as buttons, and Add… adds a field for this one only, its kind guessed', async ({ page }) => {
  const type = await addType(page, animal)
  const goat = await addEntry(page, type, { name: 'Juniper', enclosure: 'Paddock' })
  await page.goto(`/entries/${goat.id}`)
  // The type's advice is for an entry that has nothing in it yet.
  await expect(page.getByText('Weigh each animal')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Add Arrived' })).toBeVisible()
  await expect(line(page, 'Arrived')).toHaveCount(0)

  // A day being changed stays in its grid column, so that the page does not jump to a full-width row.
  await reach(page, 'Arrived')
  const lines = (await page.locator('[data-slot=field-lines]').boundingBox())!
  await expect(line(page, 'Arrived')).not.toHaveClass(/col-span-full/)
  expect((await line(page, 'Arrived').boundingBox())!.width).toBeLessThan(lines.width / 2)
  await page.keyboard.press('Escape')
  await pickDate(page, 'Arrived', '2026-09-28')
  await expect(line(page, 'Arrived')).toBeVisible()
  await page.getByRole('button', { name: 'Add Diet' }).click()
  await expect(page.getByLabel('Diet')).toBeFocused()
  await page.keyboard.type('Hay, and no bread.')

  await page.getByRole('combobox', { name: 'Add…' }).click()
  await expect(page.getByRole('combobox', { name: 'Name a field' })).toBeFocused()
  await page.keyboard.type('Arr')
  // A field of the type that is there already isn't offered again.
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['“Arr”, for this one only'])
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('Microchip')
  await page.keyboard.press('Enter')
  await page.keyboard.type('12.5')
  await expect(page.getByLabel('Kind of Microchip')).toHaveValue('number')
  await page.keyboard.press('Enter')
  await expect(line(page, 'Microchip')).toContainText('only here')
  await saved(page)
  let stored = await read(page, goat.id)
  expect(stored.values).toMatchObject({ arrived: '2026-09-28', diet: 'Hay, and no bread.' })
  expect(stored.extra).toMatchObject([{ name: 'Microchip', kind: 'number', value: 12.5 }])

  // Taking it out again can be undone with the keyboard.
  await page.getByRole('button', { name: 'Change the field Microchip' }).click()
  await page.getByRole('button', { name: 'Remove Microchip' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Removed Microchip' })).toBeVisible()
  await expect(line(page, 'Microchip')).toHaveCount(0)
  // In something being written, Ctrl or Cmd and Z belongs to what is written, and the notice waits.
  const title = page.getByRole('textbox', { name: 'Name', exact: true })
  await title.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await line(page, 'Microchip').count()).toBe(0)
  await title.blur()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(line(page, 'Microchip')).toBeVisible()
  await saved(page)
  stored = await read(page, goat.id)
  expect(stored.extra).toMatchObject([{ name: 'Microchip', value: 12.5 }])
})

test('a new entry starts in its name. Left with nothing written it is gone, and otherwise it asks', async ({
  page,
}) => {
  await addType(page, animal)
  await page.goto('/entries/new?type=animal')
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await expect(page.getByText('Weigh each animal')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Animals' }).click()
  await expect(page).toHaveURL(/\/t\/animal$/)

  await page.goto('/entries/new?type=animal')
  // A field that is needed is a line even while it is empty, and says so.
  await expect(line(page, 'Enclosure')).toContainText('Needed')
  await expect(page.getByRole('button', { name: 'Add Arrived' })).toBeVisible()
  await page.getByRole('button', { name: 'Enclosure is needed' }).click()
  await expect(page.getByLabel('Enclosure', { exact: true })).toBeFocused()
  await page.keyboard.type('Barn')
  await page.keyboard.press('Enter')
  await page.getByRole('main').getByRole('link', { name: 'Animals' }).click()
  const ask = page.getByRole('alertdialog', { name: 'Leave without a name?' })
  await expect(ask).toBeVisible()
  await expect(ask.getByRole('button', { name: 'Give it a name' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.keyboard.type('Pip')
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/entries\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').pop()!
  await saved(page)
  expect((await read(page, id)).values).toMatchObject({ name: 'Pip', enclosure: 'Barn' })
  await expect(page.getByText('Weigh each animal')).toBeHidden()
})

test('a link offers a new entry with the name typed, even when something else matches', async ({ page }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  await addEntry(page, person, { name: 'Ada Mensah' })
  const type = await addType(page, { ...animal, fields: [name, { name: 'Vet', kind: 'link', to: [person.id] }] })
  const goat = await addEntry(page, type, { name: 'Juniper' })
  await page.goto(`/entries/${goat.id}`)
  // Reaching for a link opens its search at once.
  await reach(page, 'Vet')
  await page.keyboard.type('Ada')
  await expect(page.getByRole('option', { name: 'Ada Mensah' })).toBeVisible()
  await page.getByRole('option', { name: 'New person: Ada' }).click()
  await expect(line(page, 'Vet').getByRole('link', { name: 'Ada', exact: true })).toBeVisible()
  await saved(page)
  const vet = (await read(page, goat.id)).linked[0]
  expect(vet).toMatchObject({ title: 'Ada', type: person.id })
  // It was kept at once, as everything on the page is. Undo puts it in the trash and unlinks it.
  const notice = page.getByRole('status').filter({ hasText: 'Added “Ada” to people.' })
  await notice.getByRole('button', { name: /Undo/ }).click()
  await expect(line(page, 'Vet').getByRole('link', { name: 'Ada', exact: true })).toHaveCount(0)
  await saved(page)
  expect((await read(page, goat.id)).values.vet ?? []).toEqual([])
  expect((await read(page, vet.id)).trashed).toBeTruthy()
})

test('Delete moves it to the trash at once, and Undo brings it back by keyboard', async ({ page }) => {
  const type = await addType(page, animal)
  const goat = await addEntry(page, type, { name: 'Juniper', enclosure: 'Paddock' })
  await addEntry(page, type, { name: 'Pip', enclosure: 'Barn' })
  await page.goto(`/entries/${goat.id}`)
  await page.getByRole('button', { name: 'More entry options' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page).toHaveURL(/\/t\/animal$/)
  const notice = page.getByRole('status').filter({ hasText: 'Moved “Juniper” to the trash.' })
  await expect(notice).toBeVisible()
  await expect(notice.getByRole('button', { name: /Undo/ })).toBeFocused()
  expect((await read(page, goat.id)).trashed).toBeTruthy()
  await page.keyboard.press('Enter')
  await expect(notice).toBeHidden()
  expect((await read(page, goat.id)).trashed).toBeUndefined()

  // In the trash it has the same page, with Restore at the top.
  await page.request.delete(`/api/v1/entries/${goat.id}`)
  await page.goto(`/entries/${goat.id}`)
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Juniper')
  await expect(page.getByRole('button', { name: 'Add Arrived' })).toBeHidden()
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Juniper')
})

test('someone who may only look sees the same page, without anything that changes it', async ({ page, browser }) => {
  const type = await addType(page, animal)
  const goat = await addEntry(page, type, { name: 'Juniper', enclosure: 'Paddock', stage: 'settled' })
  const viewer = await invite(page, browser, 'Vic', {})
  await viewer.goto(`/entries/${goat.id}`)
  await expect(viewer.getByRole('heading', { level: 1 })).toHaveText('Juniper')
  await expect(line(viewer, 'Enclosure')).toContainText('Paddock')
  await expect(line(viewer, 'Enclosure').getByRole('button')).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: 'Settled' })).toBeDisabled()
  await expect(viewer.getByRole('button', { name: 'Settled' })).toHaveAttribute('aria-current', 'step')
  await expect(viewer.getByRole('button', { name: /^Add / })).toHaveCount(0)
  await expect(viewer.getByRole('combobox', { name: 'Add…' })).toHaveCount(0)
  await expect(viewer.getByRole('textbox')).toHaveCount(0)
  await expect(viewer.getByText('Weigh each animal')).toBeHidden()
  await viewer.getByRole('button', { name: 'More entry options' }).click()
  await expect(viewer.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0)
})

test('what is typed straight after pressing Add… or reaching a link lands in its search', async ({ page }) => {
  const type = await addType(page, {
    ...animal,
    fields: [...animal.fields, { name: 'Vet', kind: 'link', to: [] }],
  })
  const goat = await addEntry(page, type, { name: 'Juniper' })
  await page.goto(`/entries/${goat.id}`)
  await page.getByRole('combobox', { name: 'Add…' }).click()
  await page.keyboard.type('Colour')
  await expect(page.getByRole('combobox', { name: 'Name a field' })).toHaveValue('Colour')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add Vet' }).click()
  await page.keyboard.type('Jun')
  await expect(page.getByRole('combobox', { name: 'Find something to link to' })).toHaveValue('Jun')
})

// On a busy page, as while the first save of a new entry is under way, frames come late. Then the search opens a
// while after Add… is pressed, and a line that closed gives the focus back a while after Enter. Someone typing fast has
// moved on by then, and neither may take the next keys from where they are.
test('what is typed straight after Add… is kept while the page is slow and the first save is under way', async ({
  page,
}) => {
  const type = await addType(page, animal)
  await page.addInitScript(() => {
    const frame = requestAnimationFrame.bind(window)
    const late = new Map<number, ReturnType<typeof setTimeout>>()
    let last = 0
    window.requestAnimationFrame = each => {
      const id = ++last
      late.set(
        id,
        setTimeout(() => late.delete(id) && frame(each), 150),
      )
      return id
    }
    window.cancelAnimationFrame = id => {
      clearTimeout(late.get(id))
      late.delete(id)
    }
  })
  await page.route('**/api/v1/entries', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    const answer = await route.fetch()
    await new Promise(done => setTimeout(done, 1000))
    await route.fulfill({ response: answer })
  })
  await page.goto(`/entries/new?type=${type.key}`)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Juniper')
  for (const n of [1, 2]) {
    await page.getByRole('combobox', { name: 'Add…' }).click()
    await page.keyboard.type(`Colour ${n}`)
    await page.keyboard.press('Enter')
    // A moment later, once the late frame has come.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(done)))
    await page.keyboard.type(`Red ${n}`)
    await page.keyboard.press('Enter')
    await expect(line(page, `Colour ${n}`)).toContainText(`Red ${n}`)
  }
  await page.waitForURL(/\/entries\/[0-9a-f-]{36}$/)
  await saved(page)
  expect((await read(page, page.url().split('/').pop()!)).extra).toMatchObject([
    { name: 'Colour 1', value: 'Red 1' },
    { name: 'Colour 2', value: 'Red 2' },
  ])
})

test('a new entry keeps its page, and what is typed in it, when it is first saved', async ({ page }) => {
  const type = await addType(page, animal)
  // Reading the entry back is slow, so typing goes on while its new address would fetch it.
  await page.route('**/api/v1/entries/*', async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    await new Promise(done => setTimeout(done, 1500))
    await route.fallback()
  })
  await page.goto(`/entries/new?type=${type.key}`)
  const title = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(title).toBeFocused()
  await page.keyboard.type('Harbour lights')
  await title.evaluate(box => {
    box.dataset.first = 'yes'
  })
  await page.waitForURL(/\/entries\/[0-9a-f-]{36}$/)
  await page.keyboard.type(' at night')
  await expect(title).toHaveValue('Harbour lights at night')
  // The same box, not one drawn again in its place.
  await expect(title).toHaveAttribute('data-first', 'yes')
  await saved(page)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  expect((await read(page, page.url().split('/').pop()!)).title).toBe('Harbour lights at night')
})

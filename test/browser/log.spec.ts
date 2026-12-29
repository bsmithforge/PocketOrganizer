import { expect, type Locator, type Page, test } from '@playwright/test'
import { addOwn, line, reach } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page, context }) => {
  await context.setOffline(false)
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true }
const weight = { name: 'Weight', kind: 'number', unit: 'kg', running: true, inList: true }
const goat = { name: 'Goat', plural: 'Goats', fields: [name, { name: 'Born', kind: 'date' }, weight] }
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const part = (page: Page, name: string) => line(page, name)
/** The value of a line, which is what has the focus when the line is left. */
const value = (page: Page, name: string) => part(page, name).locator('[data-back]').first()
/** Leads from a running field to its values in the log. Its name starts with when it was last added. */
const values = (where: Page | Locator, text: string) => where.getByRole('button', { name: new RegExp(`${text}$`) })
const log = (page: Page) => page.getByRole('region', { name: 'Story' })
/** The notes and values in the story, without its other items. */
const items = (page: Page) =>
  log(page).locator('[data-slot=story-items] > li:is([data-kind=note], [data-kind=reading])')
/** Narrows the story. */
const only = (page: Page, name: string) =>
  log(page).getByRole('group', { name: 'Show in the story' }).getByRole('button', { name, exact: true })
const read = async (page: Page, path: string) => (await page.request.get(`/api/v1${path}`)).json()
async function say(page: Page, id: string, said: object) {
  const answer = await page.request.post(`/api/v1/entries/${id}/log`, { data: said })
  expect(answer.status(), await answer.text()).toBe(201)
}
/** Opens the menu of one thing in the log. */
async function choose(page: Page, item: Locator, what: string) {
  await item.getByRole('button', { name: /^Change what/ }).click()
  await page.getByRole('menuitem', { name: what }).click()
}

test('a running field is recorded, and a mistake in it corrected', async ({ page }) => {
  const type = await addType(page, goat)
  const { id } = await addEntry(page, type, { name: 'Juniper' })
  await say(page, id, { field: 'weight', value: 12.4, at: '2026-01-12', text: 'after worming' })
  await page.goto(`/entries/${id}`)
  const field = part(page, 'Weight')
  await expect(field).toContainText('12.4 kg')

  // Nothing is saved while typing. Enter adds it, with the moment it was added.
  await reach(page, 'Weight')
  await expect(page.getByLabel('New value of Weight')).toBeFocused()
  await page.keyboard.type('31')
  await page.waitForTimeout(2500)
  expect((await read(page, `/entries/${id}`)).last.weight.count).toBe(1)
  await page.keyboard.press('Enter')
  await expect(field).toContainText('31 kg')
  await expect(value(page, 'Weight')).toBeFocused()
  await expect(items(page)).toHaveCount(2)

  // One from earlier doesn't replace the newest.
  await reach(page, 'Weight')
  await page.keyboard.type('11,2')
  await field.getByLabel('A remark about it').fill('first time')
  await button(field, 'When: now').click()
  await field.getByLabel('Day', { exact: true }).fill('2025-11-03')
  await button(field, 'Add').click()
  await expect(items(page)).toHaveCount(3)
  await expect(field).toContainText('31 kg')
  await expect(items(page).last()).toContainText('11.2 kg')
  await expect(items(page).last()).toContainText('first time')

  // The log can be narrowed to this field, and the mistake leaves a trace.
  await log(page).getByLabel('Note', { exact: true }).fill('Trimmed her hooves')
  await button(log(page), 'Add note').click()
  await expect(items(page)).toHaveCount(4)
  await log(page).getByLabel('Note', { exact: true }).fill('Not finished')
  await values(field, 'All 3 values').click()
  await expect(items(page)).toHaveCount(3)
  await expect(only(page, 'Weight')).toBeFocused()
  await expect(only(page, 'Weight')).toHaveAttribute('aria-pressed', 'true')
  await only(page, 'Notes').click()
  await expect(items(page)).toHaveCount(1)
  await expect(log(page).getByLabel('Note', { exact: true })).toHaveText('Not finished')
  await log(page).getByLabel('Note', { exact: true }).fill('')
  await only(page, 'Weight').click()
  await expect(items(page)).toHaveCount(3)
  await choose(page, items(page).first(), 'Correct')
  await expect(log(page).getByLabel('Weight')).toBeFocused()
  await log(page).getByLabel('Weight').fill('heavy')
  await page.keyboard.press('Enter')
  await expect(log(page).getByText('Enter a number, such as 120 or 13.1.')).toBeVisible()
  await log(page).getByLabel('Weight').fill('13.1')
  await button(log(page), 'Save').click()
  await expect(field).toContainText('13.1 kg')
  await items(page).first().getByText('Corrected once').click()
  await expect(items(page).first()).toContainText(/Until Sam Lee corrected it, .*31 kg/)

  // Everywhere else shows the newest too.
  await page.getByRole('link', { name: 'Goats' }).first().click()
  await expect(page.getByRole('cell', { name: '13.1 kg' })).toBeVisible()
})

test('the story is one timeline, and Enter adds a note', async ({ page }) => {
  const { id } = await addEntry(page, await addType(page, goat), { name: 'Juniper' })
  await say(page, id, { field: 'weight', value: 12.4, at: '2026-01-12' })
  await page.goto(`/entries/${id}`)
  const all = log(page).locator('[data-slot=story-items] > li')
  await expect(all).toHaveText([
    /^Today\s*Added · Sam Lee$/,
    /^(12 Jan|Jan 12)(,? 2026)?\s*Weight:\s*12.4 kg\s*· Sam Lee wrote it down on /,
  ])
  await expect(only(page, 'All')).toHaveAttribute('aria-pressed', 'true')

  // One line to start with. Shift and Enter start another, and Enter adds it.
  const note = log(page).getByLabel('Note', { exact: true })
  await expect(note).toHaveJSProperty('rows', 1)
  await note.click()
  await expect(log(page).getByRole('toolbar', { name: 'Formatting' })).toBeVisible()
  await page.keyboard.type('Ate the fence.')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Again.')
  await expect(items(page)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(items(page)).toHaveCount(2)
  await expect(note).toHaveText('')
  await expect(items(page).first()).toContainText('Ate the fence.')
  await expect(items(page).first().locator('br')).toHaveCount(1)
  expect((await read(page, `/entries/${id}/log`)).items[0].text).toMatch(/^Ate the fence\.\\?\n\s*Again\.$/)

  // It narrows to notes, to each running field, and to changes.
  await only(page, 'Notes').click()
  await expect(all).toHaveCount(1)
  await only(page, 'Weight').click()
  await expect(all).toHaveText([/Weight: 12.4 kg/])
  await only(page, 'Changes').click()
  await expect(all).toHaveText([/Added · Sam Lee$/])
  await expect(note).toBeHidden()
})

test('on a phone, a day of another year stays on one line, in a column of days', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const { id } = await addEntry(page, await addType(page, goat), { name: 'Juniper' })
  await say(page, id, { text: 'Arrived at the farm', at: '2020-09-30' })
  await page.goto(`/entries/${id}`)
  const days = log(page).locator('[data-slot=story-items] > li > time')
  await expect(days).toHaveText(['Today', /2020/])
  const boxes = await days.evaluateAll(all =>
    all.map(each => ({
      ...each.getBoundingClientRect().toJSON(),
      line: Number.parseFloat(getComputedStyle(each).lineHeight),
    })),
  )
  for (const { height, line } of boxes) expect(height).toBeLessThanOrEqual(line + 1)
  const marks = await log(page)
    .locator('[data-slot=story-mark]')
    .evaluateAll(all => all.map(each => each.getBoundingClientRect().x))
  expect(new Set(marks).size).toBe(1)
})

test('a note shows up on what it links to, and can be taken back', async ({ page, browser }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  const mara = await addEntry(page, person, { name: 'Mara Quill' })
  const { id } = await addEntry(page, await addType(page, goat), { name: 'Juniper' })
  await page.goto(`/entries/${id}`)
  const note = log(page).getByLabel('Note', { exact: true })
  await expect(button(log(page), 'Add note')).toBeDisabled()
  await note.fill('Mara came by.\nShe brings hay on Friday.')
  await log(page).getByRole('combobox', { name: 'What the note links to' }).click()
  await expect(page.getByLabel('Find something to link to').last()).toBeFocused()
  await page.keyboard.type('mara')
  await expect(page.getByRole('option', { name: 'Mara Quill' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(log(page).getByRole('link', { name: 'Mara Quill' })).toBeVisible()
  await note.press('ControlOrMeta+Enter')
  await expect(items(page)).toHaveCount(1)
  await expect(note).toHaveText('')
  await items(page).getByRole('link', { name: 'Mara Quill' }).click()
  await expect(page).toHaveURL(new RegExp(mara.id))
  await expect(items(page)).toContainText('She brings hay on Friday.')
  await expect(items(page)).toContainText('Written in')
  await expect(items(page).getByRole('button')).toHaveCount(0)

  const jo = await invite(page, browser, 'Jo', {})
  await jo.goto(`/entries/${mara.id}`)
  await expect(items(jo)).toContainText('She brings hay on Friday.')
  await expect(log(jo).getByRole('textbox')).toHaveCount(0)

  // What was removed is only still there for those who could put it back.
  await items(page).getByRole('link', { name: 'Juniper' }).click()
  await expect(page).toHaveURL(new RegExp(id))
  await choose(page, items(page), 'Remove')
  await items(page)
    .getByText(/^Removed by Sam Lee/)
    .click()
  await expect(items(page)).toContainText('Mara came by.')
  await jo.reload()
  await expect(jo.getByRole('heading', { name: 'Mara Quill' })).toBeVisible()
  await expect(items(jo)).toHaveCount(0)
  await button(items(page), 'Put back').click()
  await expect(items(page).getByText(/^Removed by/)).toHaveCount(0)
  await jo.reload()
  await expect(items(jo)).toContainText('Mara came by.')

  await choose(page, items(page), 'Remove')
  await items(page)
    .getByText(/^Removed by Sam Lee/)
    .click()
  await button(items(page), 'Delete for good').click()
  await button(page.getByRole('dialog'), 'Delete for good').click()
  await expect(items(page)).toHaveCount(0)
})

test('a field of links that keeps every value asks before it goes, also with nothing to show', async ({ page }) => {
  const type = await addType(page, goat)
  const { id } = await addEntry(page, type, { name: 'Juniper' }, [{ name: 'Den', kind: 'link', running: true }])
  await page.goto(`/entries/${id}`)
  const field = page.locator('[data-part^=extra]')
  await page.getByRole('button', { name: 'Change the field Den' }).click()
  await button(field, 'Remove Den').click()
  // Whoever sees nothing in it may not be allowed to see what it was given.
  const asked = page.getByRole('alertdialog', { name: 'Remove Den and its values?' })
  await expect(asked).toContainText("Any links it was given go from the story with it, and can't come back.")
  await asked.getByRole('button', { name: 'Remove Den' }).click()
  await expect(field).toHaveCount(0)
})

test('a field of one entry starts to run, and later belongs to all of them', async ({ page }) => {
  const type = await addType(page, goat)
  const extra = [{ name: 'Medication', kind: 'text', value: 'none' }]
  const { id } = await addEntry(page, type, { name: 'Juniper' }, extra)
  await addEntry(page, type, { name: 'Clover' }, extra)
  await addEntry(page, type, { name: 'Fern' })
  await page.goto(`/entries/${id}`)
  const field = page.locator('[data-part^=extra]')
  await expect(field).toContainText('none')
  await page.getByRole('button', { name: 'Change the field Medication' }).click()
  await page.getByRole('switch', { name: 'Keep every value' }).click()
  // The line shows the box for the next value now, until it is put away.
  await button(field, 'Cancel').click()
  await expect(values(field, '1 value')).toBeVisible()
  await reach(page, 'Medication')
  await page.keyboard.type('drops')
  await page.keyboard.press('Enter')
  await expect(values(field, 'All 2 values')).toBeVisible()
  // It can become empty too, but not by accident.
  await reach(page, 'Medication')
  await expect(button(field, 'Add')).toBeDisabled()
  await button(field, 'Clear Medication').click()
  await expect(field).toContainText('Empty')
  await expect(items(page)).toHaveCount(3)
  // Its values would go from the story with it, so that asks first, and staying keeps everything.
  await page.getByRole('button', { name: 'Change the field Medication' }).click()
  await button(field, 'Remove Medication').click()
  const asked = page.getByRole('alertdialog', { name: 'Remove Medication and its values?' })
  await expect(asked).toContainText('Its 3 values in the story go with it')
  await expect(asked.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await asked.getByRole('button', { name: 'Keep it' }).click()
  await expect(field).toHaveCount(1)
  await expect(items(page)).toHaveCount(3)
  // Taking away a field that the log was narrowed to brings back everything else.
  await addOwn(page, 'Horns')
  await page.getByLabel('Kind of Horns').selectOption({ label: 'Number' })
  await page.getByRole('textbox', { name: 'Horns' }).fill('1')
  await page.getByRole('textbox', { name: 'Horns' }).press('Enter')
  const second = field.last()
  await page.getByRole('button', { name: 'Change the field Horns' }).click()
  await second.getByRole('switch', { name: 'Keep every value' }).click()
  await button(second, 'Cancel').click()
  await reach(page, 'Horns')
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await values(second, 'All 2 values').click()
  // The first value it was given is in the log too, because a field has to have one to be added.
  await expect(items(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Change the field Horns' }).click()
  await button(second, 'Remove Horns').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove Horns' }).click()
  await expect(page.locator('section[role="status"]')).toBeVisible()
  await expect(field).toHaveCount(1)
  await expect(items(page)).toHaveCount(3)

  // Opening the field says who else has it.
  await page.getByRole('button', { name: 'Change the field Medication' }).click()
  await expect(field).toContainText('1 other entry has this too.')
  await field.getByRole('link', { name: 'Add it to all Goats' }).click()
  await expect(page.getByRole('heading', { name: 'Change Goats' })).toBeVisible()
  // This saves at once, so it waits until other changes are saved.
  await page.getByLabel('What is one of them called?').fill('Goatling')
  await expect(button(page, 'Add Medication to all')).toBeDisabled()
  await button(page, 'Cancel').click()
  await button(page, 'Add Medication to all').click()
  await expect(page.getByText('Medication is a field of the type now. 2 entries had it.')).toBeVisible()

  // An ordinary field becomes a running one in its settings.
  await button(page, 'Settings of Born').click()
  await page.getByRole('switch', { name: 'Keep every value' }).click()
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  const changed = await read(page, `/types/${type.id}`)
  expect(changed.fields.map((each: { running?: true }) => each.running)).toEqual([undefined, true, true, true])
  await page.goto(`/entries/${id}`)
  await expect(page.locator('[data-part^=extra]')).toHaveCount(0)
  await expect(values(page, 'All 3 values')).toBeVisible()

  // Which of them had nothing new for a while?
  await reach(page, 'Weight')
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect(part(page, 'Weight')).toContainText('12 kg')
  await page.goto('/t/goat')
  await button(page, 'Filter').click()
  const condition = page.getByRole('group', { name: 'Condition 1' })
  await condition.getByLabel('Field').selectOption({ label: 'Weight, last added' })
  await condition.getByLabel('What Weight, last added is compared with').fill('30')
  await expect(page.getByRole('table').getByRole('cell').getByRole('link')).toHaveText(['Fern', 'Clover'])
})

test('what is not in the log yet is never lost', async ({ page, context }) => {
  const type = await addType(page, goat)
  await page.goto('/entries/new?type=goat')
  await reach(page, 'Weight')
  await page.keyboard.type('4.2')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Give the entry a name first.')).toBeVisible()
  await page.getByRole('textbox', { name: /^Name/ }).fill('Pip')
  await button(part(page, 'Weight'), 'Add').click()
  await page.waitForURL(/\/entries\/[0-9a-f-]{36}$/)
  await expect(part(page, 'Weight')).toContainText('4.2 kg')
  const id = page.url().split('/').at(-1)!

  // Without a connection it stays where it was typed, and trying again adds it once.
  await context.setOffline(true)
  await reach(page, 'Weight')
  await page.keyboard.type('4.4')
  await page.keyboard.press('Enter')
  await expect(page.getByText("The server can't be reached.")).toBeVisible()
  let asked = ''
  page.once('dialog', dialog => {
    asked = dialog.message()
    return dialog.dismiss()
  })
  await page.getByRole('link', { name: 'Home' }).click()
  await expect.poll(() => asked).toContain("isn't added yet")
  await context.setOffline(false)
  await expect(page.getByText('Not everything is saved.')).toHaveCount(0, { timeout: 10_000 })
  await expect(page.getByLabel('New value of Weight')).toHaveValue('4.4')
  await button(part(page, 'Weight'), 'Add').click()
  await expect(part(page, 'Weight')).toContainText('4.4 kg')
  expect((await read(page, `/entries/${id}`)).last.weight.count).toBe(2)

  // Someone makes it a running field while it is being filled in.
  await reach(page, 'Born')
  const fields = type.fields.map((each: { key: string }) => (each.key === 'born' ? { ...each, running: true } : each))
  await page.request.patch(`/api/v1/types/${type.id}`, { data: { marker: type.marker, fields } })
  await page.getByLabel('Born', { exact: true }).fill('2026-03-04')
  await expect(button(part(page, 'Born'), 'Add')).toBeVisible()
  await expect(page.getByLabel('New value of Born')).toHaveValue('2026-03-04')
  await button(part(page, 'Born'), 'Add').click()
  await expect(values(part(page, 'Born'), '1 value')).toBeVisible()
  await expect(page.getByText('Not everything is saved.')).toHaveCount(0)
})

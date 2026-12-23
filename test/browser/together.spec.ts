import { expect, type Page, test } from '@playwright/test'
import { line, reach } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await removeTypes(page)
  await removeOthers(page)
})

/** Pages ask again when they come into view, which is also how a person coming back sees what changed. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('visibilitychange'))
  })
const name = (page: Page) => page.getByRole('textbox', { name: /^Name/ })
/** The box of the field called Note, which there is only while it is being written in. The log has a Note box too. */
const note = (page: Page) => page.getByLabel('Note', { exact: true }).and(page.locator('input'))

async function twoOnOneEntry(page: Page, browser: Parameters<typeof invite>[1]) {
  const type = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Note', kind: 'text' },
    ],
  })
  const entry = await addEntry(page, type, { name: 'Harbour lights' })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await page.goto(`/entries/${entry.id}`)
  await expect(name(page)).toHaveValue('Harbour lights')
  return { entry, jo }
}

test('each sees that the other has it open, until one leaves', async ({ page, browser }) => {
  const { entry, jo } = await twoOnOneEntry(page, browser)
  await expect(page.getByText('also has this open')).toHaveCount(0)
  await jo.goto(`/entries/${entry.id}`)
  await expect(jo.getByText('Sam Lee also has this open')).toBeVisible()
  await comeBack(page)
  await expect(page.getByText('Jo also has this open')).toBeVisible()

  await jo.goto('/')
  await comeBack(page)
  await expect(page.getByText('also has this open')).toHaveCount(0)
})

test('a change by one arrives on the other screen, without losing what is being typed there', async ({
  page,
  browser,
}) => {
  const { entry, jo } = await twoOnOneEntry(page, browser)
  await jo.goto(`/entries/${entry.id}`)
  await expect(name(jo)).toHaveValue('Harbour lights')
  await name(jo).fill('Harbour lights, slower')
  await expect(jo.getByText('Saved', { exact: true })).toBeVisible()

  // Sam is in the middle of another field.
  await reach(page, 'Note')
  await page.keyboard.type('half a thought')
  await comeBack(page)
  await expect(name(page)).toHaveValue('Harbour lights, slower')
  await expect(note(page)).toHaveValue('half a thought')
  await expect(note(page)).toBeFocused()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  // Both are kept.
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()).values)
    .toMatchObject({ name: 'Harbour lights, slower', note: 'half a thought' })
  await page.reload()
  await expect(name(page)).toHaveValue('Harbour lights, slower')
  await expect(line(page, 'Note')).toContainText('half a thought')
})

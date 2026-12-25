import { expect, type Page, test } from '@playwright/test'
import { fromMenu, pickDate } from './lines.ts'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

let type: { id: string }
test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  type = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Born', kind: 'date' },
    ],
  })
})
test.afterEach(async ({ page }) => {
  // Back to one language, so that the next test starts as the first did.
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Languages' })
const title = (page: Page) => page.getByRole('textbox', { name: /^Name/ })

/** Exactly one is current, whatever it is. A tab's name may go on to say it is not written yet. */
async function expectCurrent(page: Page, name: string) {
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveCount(1)
  await expect(tabs(page).getByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute('aria-current', 'page')
}

test('writes an entry in a second language, and each language keeps its own', async ({ page }) => {
  const { id } = await addEntry(page, type, { name: 'Juniper' })

  // Nothing about languages shows until a type asks for them.
  await page.goto(`/entries/${id}`)
  await expect(title(page)).toHaveValue('Juniper')
  await expect(tabs(page)).toHaveCount(0)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Languages' })).toHaveCount(0)

  // Switch them on for the type, and add French from there.
  await page.goto('/t/goat')
  await page.getByRole('link', { name: 'Change this type' }).click()
  await page.getByRole('switch', { name: 'Written in several languages' }).click()
  await expect(page.getByText('Entries are written in English.')).toBeVisible()
  await page.getByLabel('Add a language').selectOption({ label: 'French' })
  await button(page, 'Add').click()
  await expect(page.getByLabel('Written first in')).toHaveValue('en')
  // The title always varies, so it has no switch. A date starts shared, and formatted text starts varying.
  await button(page, 'Settings of Name').click()
  await expect(page.getByRole('switch', { name: 'Varies by language' })).toHaveCount(0)
  await button(page, 'Settings of Born').click()
  await expect(page.getByRole('switch', { name: 'Varies by language' })).not.toBeChecked()
  await button(page, 'Add a field').click()
  await page.getByRole('menuitem', { name: /^Formatted text/ }).click()
  await expect(page.getByLabel('Field name').last()).toBeFocused()
  await page.keyboard.type('Story')
  await expect(page.getByRole('switch', { name: 'Varies by language' })).toBeChecked()
  await expect(page.getByText('Entries are written in English and French.', { exact: false })).toBeVisible()
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)

  // Turned off, it says that the French is kept. Turned on again, it says which languages, and nothing is left to save.
  await page.goto('/t/goat')
  await page.getByRole('link', { name: 'Change this type' }).click()
  const several = page.getByRole('switch', { name: 'Written in several languages' })
  await several.click()
  await expect(page.getByRole('button', { name: /^Written in several languages/ })).toContainText(
    'What is written in French is kept',
  )
  await expect(button(page, 'Save')).toBeVisible()
  await several.click()
  await expect(page.getByText('Entries are written in English and French.', { exact: false })).toBeVisible()
  await expect(button(page, 'Save')).toHaveCount(0)

  // Only one tab is current, though English has no language in its address.
  await page.goto(`/entries/${id}`)
  // Nothing is written in French yet, and its tab says so.
  await expect(tabs(page).getByRole('link')).toHaveText(['English', 'French'])
  await expect(tabs(page).getByRole('link').last()).toHaveAccessibleName('French: not written yet')
  await expect(tabs(page).getByRole('link').last()).toHaveAttribute('title', 'French: not written yet')
  await expectCurrent(page, 'English')
  await expect(title(page)).toHaveValue('Juniper')
  await expect(button(page, 'Add Born')).toBeVisible()
  // In the first language, nothing needs saying about what is shared.
  await expect(page.getByText(/same in every language/)).toHaveCount(0)

  // Each language stays where it is on every side, so that a second click finds it.
  const place = async () => (await tabs(page).getByRole('link').last().boundingBox())!
  const before = await place()
  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page).toHaveURL(/\?language=fr$/)
  await expectCurrent(page, 'French')
  await expect(title(page)).toHaveValue('')
  await expect(title(page)).toHaveAccessibleName('Name in French')
  // Once the French page shows, rather than while it loads.
  await expect(tabs(page).getByRole('link').last()).toBeVisible()
  expect(await place()).toEqual(before)
  await title(page).fill('Genévrier')
  await title(page).press('Enter')
  await saved(page)
  // What every language shares is written in the first one.
  await expect(button(page, 'Add Born')).toHaveCount(0)

  await page.reload()
  await expectCurrent(page, 'French')
  await expect(title(page)).toHaveValue('Genévrier')

  // English has its own title, and the date that all languages share.
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page).not.toHaveURL(/language=/)
  await expectCurrent(page, 'English')
  await expect(title(page)).toHaveValue('Juniper')
  await pickDate(page, 'Born', '2026-03-04')
  await saved(page)
  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page.getByText('Born is the same in every language.')).toBeVisible()

  // History has the same tabs, and the French one lists the French change.
  await fromMenu(page, 'See earlier versions')
  await expect(page).toHaveURL(/\/history\?language=fr$/)
  await expectCurrent(page, 'French')
  await expect(
    page
      .getByRole('list', { name: /^Earlier versions of / })
      .locator(':scope > li')
      .first(),
  ).toContainText('Genévrier')
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expectCurrent(page, 'English')
  await expect(page).not.toHaveURL(/language=/)

  // Settings lists them once there are two.
  await page.goto('/settings')
  const list = page.getByRole('region', { name: 'Languages' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(list.getByRole('listitem').first()).toContainText('English')
  await expect(list.getByRole('listitem').first()).toContainText('Default')
  await expect(list.getByRole('listitem').nth(1)).toContainText('French')
})

test('the other language can be reached and opened by keyboard', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const sheep = await addType(page, {
    name: 'Sheep',
    plural: 'Sheep',
    languages: true,
    language: 'en',
    fields: [{ name: 'Name', kind: 'text', title: true, perLanguage: true }],
  })
  const { id } = await addEntry(page, sheep, { name: 'Dolly' })
  await page.goto(`/entries/${id}`)
  await expect(title(page)).toHaveValue('Dolly')
  const french = tabs(page).getByRole('link', { name: 'French' })
  await tabs(page).getByRole('link', { name: 'English' }).focus()
  await page.keyboard.press('Tab')
  await expect(french).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\?language=fr$/)
  await expectCurrent(page, 'French')
})

test('a field that every language shares says so when another language is written', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const sheep = await addType(page, {
    name: 'Sheep',
    plural: 'Sheep',
    languages: true,
    language: 'en',
    fields: [
      { name: 'Name', kind: 'text', title: true, perLanguage: true },
      { name: 'Born', kind: 'date' },
      { name: 'Weight', kind: 'number' },
    ],
  })
  const { id } = await addEntry(page, sheep, { name: 'Dolly', born: '2026-03-04' })
  await page.goto(`/entries/${id}`)
  await expect(page.getByText(/same in every language/)).toHaveCount(0)
  await page.goto(`/entries/${id}?language=fr`)
  // Only what has something in it is named.
  await expect(page.getByText('Born is the same in every language.')).toBeVisible()
  await page.getByRole('link', { name: 'Change it in English' }).click()
  await expect(page).toHaveURL(new RegExp(`/entries/${id}$`))
  await expect(page.getByRole('button', { name: /^Born/ })).toBeVisible()
})

import { expect, type Page, test } from '@playwright/test'
import { fillIn, line, reach } from './lines.ts'
import { addEntry, addType, openAsOwner, openSection, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
})
test.afterEach(async ({ page }) => {
  // Back to one language, so that the next test starts as the first did.
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Languages' })

// The title at the top says Dolly too, so look only below it.
const english = (page: Page) => page.locator('article').getByText('Dolly', { exact: true })
const stageName = (page: Page) => page.getByRole('textbox', { name: 'Stage in French', exact: true })

const sheep = (page: Page, fields: object[], name = 'Sheep') =>
  addType(page, { name, plural: name, languages: true, language: 'en', fields })

test('French shows the English beside it, and starts from it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Story', kind: 'long_text', perLanguage: true },
    { name: 'Born', kind: 'date' },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', story: 'Born in a field', born: '2026-03-04' })

  await page.goto(`/entries/${id}`)
  await expect(tabs(page).getByRole('link', { name: 'French' })).toContainText('Not written yet')
  // The first language has nothing beside it.
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('Born in a field')
  await expect(button(page, 'Start from English')).toHaveCount(0)

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page).toHaveURL(/\?language=fr$/)
  // Nothing is written in it yet: its Story waits as a button, and is not a second box with the English in it.
  await expect(button(page, 'Add Story')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveCount(0)

  await button(page, 'Start from English').click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('Born in a field')
  await expect(button(page, 'Start from English')).toHaveCount(0)
  await expect(tabs(page).getByRole('link', { name: 'French' })).not.toContainText('Not written yet')

  // It is saved, not only shown.
  await page.reload()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(tabs(page).getByRole('link', { name: 'French' })).not.toContainText('Not written yet')

  // Written over, English stays as it was.
  await page.getByRole('textbox', { name: /^Name/ }).fill('Dolly la brebis')
  await saved(page)
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
})

// What was beside each field when writing another language: the English as text to read, and what is shared.
test('French shows the English text of each field beside it, and says what every language shares', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Story', kind: 'long_text', perLanguage: true },
    { name: 'Born', kind: 'date' },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', story: 'Born in a field', born: '2026-03-04' })
  await page.goto(`/entries/${id}?language=fr`)
  // The English is read-only text, not a second box to type in.
  await expect(page.getByText('Born in a field')).toBeVisible()
  await expect(english(page)).toBeVisible()
  await expect(page.getByText('Born in a field')).not.toHaveAttribute('contenteditable')
  // A date that every language shares has no English beside it.
  await expect(page.getByText('The same in every language')).toBeVisible()
})

test('names in other languages are saved in the builder and shown on the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Finished' }] },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', stage: undefined })

  await page.goto('/t/sheep')
  await page.getByRole('link', { name: 'Change this type' }).click()
  await expect(page.getByRole('heading', { name: /^In other languages/ })).toBeVisible()
  await openSection(page, 'In other languages')
  await page.getByLabel('One of them in French').fill('Mouton')
  await stageName(page).fill('Étape')
  await page.getByLabel('Finished, an option of Stage in French').fill('Terminé')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)

  await page.goto(`/entries/${id}?language=fr`)
  await expect(button(page, 'Add Étape')).toBeVisible()
  // Adding it opens its line, with the choices.
  await reach(page, 'Étape')
  const stage = page.getByLabel('Étape', { exact: true })
  await expect(stage.getByRole('option', { name: 'Terminé' })).toHaveCount(1)
  await expect(stage.getByRole('option', { name: 'Idea' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  // English is untouched.
  await page.goto(`/entries/${id}`)
  await reach(page, 'Stage')
  await expect(page.getByLabel('Stage', { exact: true }).getByRole('option', { name: 'Finished' })).toHaveCount(1)
  await page.keyboard.press('Escape')

  // Clearing one takes it away, and the original shows again.
  await page.goto('/t/sheep')
  await page.getByRole('link', { name: 'Change this type' }).click()
  await openSection(page, 'In other languages')
  await stageName(page).fill('')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  await page.goto(`/entries/${id}?language=fr`)
  await expect(button(page, 'Add Stage')).toBeVisible()
  await expect(button(page, 'Add Étape')).toHaveCount(0)
  await reach(page, 'Stage')
  await expect(page.getByLabel('Stage', { exact: true }).getByRole('option', { name: 'Terminé' })).toHaveCount(1)
})

test('a phone shows one language at a time', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const type = await sheep(page, [{ name: 'Name', kind: 'text', title: true, perLanguage: true }])
  const { id } = await addEntry(page, type, { name: 'Dolly' })

  // Still empty: the way to start is there, and the English is not.
  await page.goto(`/entries/${id}?language=fr`)
  await expect(button(page, 'Start from English')).toBeVisible()
  await expect(english(page)).toBeHidden()

  await button(page, 'Start from English').click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(button(page, 'Start from English')).toHaveCount(0)
  await page.getByRole('textbox', { name: /^Name/ }).fill('Dolly la brebis')
  await saved(page)
  // Started: only the French is there.
  await expect(english(page)).toBeHidden()
  await expect(page.getByText('Empty', { exact: true })).toBeHidden()
})

test('a text field of one entry keeps its English when written in French', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [{ name: 'Name', kind: 'text', title: true, perLanguage: true }])
  const { id } = await addEntry(page, type, { name: 'Dolly' }, [{ name: 'Memo', kind: 'text', value: 'Hello' }])

  await page.goto(`/entries/${id}?language=fr`)
  const memo = page.getByLabel('Memo', { exact: true }).and(page.locator('input'))
  await reach(page, 'Memo')
  await expect(memo).toHaveValue('')
  await fillIn(page, 'Memo', 'Salut')
  await saved(page)

  await page.reload()
  await expect(line(page, 'Memo')).toContainText('Salut')
  await page.goto(`/entries/${id}`)
  await expect(line(page, 'Memo')).toContainText('Hello')
})

test('what a field of one entry says in English is shown when writing it in French', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [{ name: 'Name', kind: 'text', title: true, perLanguage: true }])
  const { id } = await addEntry(page, type, { name: 'Dolly' }, [{ name: 'Memo', kind: 'text', value: 'Hello' }])
  await page.goto(`/entries/${id}?language=fr`)
  await expect(page.getByText('In English: Hello')).toBeVisible()
})

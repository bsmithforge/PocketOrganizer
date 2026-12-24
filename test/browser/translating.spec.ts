import { expect, type Page, test } from '@playwright/test'
import { line, reach } from './lines.ts'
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
  await expect(tabs(page).getByRole('link', { name: 'French' })).toHaveAccessibleName('French: not written yet')
  // The first language has nothing beside it.
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('Born in a field')
  await expect(button(page, 'Start from English')).toHaveCount(0)

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page).toHaveURL(/\?language=fr$/)
  // Nothing is written in it yet: its Story is empty, beside the English, which is only to read.
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('')
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveAttribute('placeholder', 'Write it in French')
  await expect(page.getByRole('textbox', { name: 'Name in French' })).toHaveValue('')
  await expect(page.locator('[data-slot=face]')).toContainText('In English: Dolly')

  await button(page, 'Start from English').click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('Born in a field')
  await expect(button(page, 'Start from English')).toHaveCount(0)
  await expect(tabs(page).getByRole('link', { name: 'French' })).toHaveAccessibleName('French')

  // It is saved, not only shown.
  await page.reload()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(tabs(page).getByRole('link', { name: 'French' })).toHaveAccessibleName('French')

  // Written over, English stays as it was.
  await page.getByRole('textbox', { name: /^Name/ }).fill('Dolly la brebis')
  await saved(page)
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
})

test('back in English, the entry knows what was just written in French', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Story', kind: 'long_text', perLanguage: true },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', story: 'Born in a field' })
  await page.goto(`/entries/${id}`)
  const french = tabs(page).getByRole('link', { name: 'French' })
  await expect(french).toHaveAccessibleName('French: not written yet')
  await french.click()
  await page.getByRole('textbox', { name: 'Name in French' }).fill('Dolly la brebis')
  await saved(page)
  await expect(french).toHaveAccessibleName('French: 1 of 2 written')
  // English opens on what is there now, not on the copy that was beside the French.
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(french).toHaveAccessibleName('French: 1 of 2 written')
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
  const story = page.locator('[data-slot=pair]').filter({ hasText: 'Born in a field' })
  const [first, second] = [story.getByText('Born in a field'), story.getByRole('textbox', { name: 'Story' })]
  // English is on the start side, and French beside it.
  expect((await first.boundingBox())!.x).toBeLessThan((await second.boundingBox())!.x)
  // A date that every language shares has no English beside it, only a sentence.
  await expect(page.getByText('Born is the same in every language.')).toBeVisible()
})

test('each French value is on the same line as its English one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Code', kind: 'text', perLanguage: true },
    { name: 'Story', kind: 'long_text', perLanguage: true },
    { name: 'Body', kind: 'rich_text', perLanguage: true },
  ])
  const values = { name: 'Dolly', code: 'dolly', story: 'Born in a field', body: 'She likes the hill.' }
  const { id } = await addEntry(page, type, values)
  const fr = await (await page.request.get(`/api/v1/entries/${id}?language=fr`)).json()
  const french = { name: 'Dolly', code: 'dolly-fr', story: 'Née dans un champ', body: 'Elle aime la colline.' }
  await page.request.patch(`/api/v1/entries/${id}?language=fr`, { data: { marker: fr.marker, values: french } })
  await page.goto(`/entries/${id}?language=fr`)
  const pairs = page.locator('[data-slot=pair]')
  await expect(pairs).toHaveCount(3)
  await expect(pairs.last()).toContainText('Elle aime la colline.')
  // Where the first line of a value starts: in a box, inside its edge and padding, or else its first words that show
  // after the field's name, less half the space between lines.
  const tops = await pairs.evaluateAll(all =>
    all.map(pair =>
      [...pair.children].map(side => {
        const box = side.querySelector('textarea')
        if (box) {
          const style = getComputedStyle(box)
          const { top } = box.getBoundingClientRect()
          return top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop)
        }
        const words: Text[] = []
        const walker = document.createTreeWalker(side, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const text = walker.currentNode as Text
          if (text.textContent?.trim() && text.parentElement?.getClientRects().length) words.push(text)
        }
        const range = document.createRange()
        range.selectNodeContents(words[1]!)
        const rect = range.getClientRects()[0]!
        const line = Number.parseFloat(getComputedStyle(words[1]!.parentElement!).lineHeight)
        return rect.top - (line - rect.height) / 2
      }),
    ),
  )
  for (const [english, french] of tops)
    expect(Math.abs(english! - french!), `${english} and ${french}`).toBeLessThan(1.5)
})

test('names in other languages are saved in the builder and shown on the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Stage', kind: 'choice', steps: true, options: [{ name: 'Idea' }, { name: 'Finished' }] },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', stage: undefined })
  const steps = (page: Page, name: string) => page.getByRole('group', { name, exact: true })

  await page.goto('/t/sheep')
  await page.getByRole('link', { name: 'Change this type' }).click()
  await expect(page.getByRole('heading', { name: /^In other languages/ })).toBeVisible()
  await openSection(page, 'In other languages')
  await page.getByLabel('One of them in French').fill('Mouton')
  await stageName(page).fill('Étape')
  await page.getByLabel('Finished, an option of Stage in French').fill('Terminé')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)

  // The steps on the face are in French, and choosing one works for every language.
  await page.goto(`/entries/${id}?language=fr`)
  await expect(steps(page, 'Étape').getByRole('button', { name: 'Terminé' })).toBeVisible()
  await expect(steps(page, 'Étape').getByRole('button', { name: 'Idea' })).toBeVisible()
  await steps(page, 'Étape').getByRole('button', { name: 'Terminé' }).click()
  await expect(steps(page, 'Étape').getByRole('button', { name: 'Terminé' })).toHaveAttribute('aria-pressed', 'true')
  await saved(page)
  // English is untouched.
  await page.goto(`/entries/${id}`)
  await expect(steps(page, 'Stage').getByRole('button', { name: 'Finished' })).toHaveAttribute('aria-pressed', 'true')

  // Clearing one takes it away, and the original shows again.
  await page.goto('/t/sheep')
  await page.getByRole('link', { name: 'Change this type' }).click()
  await openSection(page, 'In other languages')
  await stageName(page).fill('')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  await page.goto(`/entries/${id}?language=fr`)
  await expect(steps(page, 'Stage').getByRole('button', { name: 'Terminé' })).toBeVisible()
  await expect(steps(page, 'Étape')).toHaveCount(0)
})

test('on a phone each pair stacks, with French first', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const type = await sheep(page, [
    { name: 'Name', kind: 'text', title: true, perLanguage: true },
    { name: 'Story', kind: 'long_text', perLanguage: true },
  ])
  const { id } = await addEntry(page, type, { name: 'Dolly', story: 'Born in a field' })

  await page.goto(`/entries/${id}?language=fr`)
  await expect(button(page, 'Start from English')).toBeVisible()
  const french = page.getByRole('textbox', { name: 'Story' })
  const english = page.getByText('In English: Born in a field')
  await expect(english).toBeVisible()
  expect((await french.boundingBox())!.y).toBeLessThan((await english.boundingBox())!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

  await button(page, 'Start from English').click()
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('Dolly')
  await expect(button(page, 'Start from English')).toHaveCount(0)
  await page.getByRole('textbox', { name: /^Name/ }).fill('Dolly la brebis')
  await saved(page)
  await expect(page.locator('[data-slot=face]')).toContainText('In English: Dolly')
})

test('a text field of one entry keeps its English when written in French', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [{ name: 'Name', kind: 'text', title: true, perLanguage: true }])
  const { id } = await addEntry(page, type, { name: 'Dolly' }, [{ name: 'Memo', kind: 'text', value: 'Hello' }])

  await page.goto(`/entries/${id}?language=fr`)
  const memo = page.getByRole('textbox', { name: 'Memo' })
  await expect(memo).toHaveValue('')
  await memo.fill('Salut')
  await memo.press('Enter')
  await saved(page)

  await page.reload()
  await expect(memo).toHaveValue('Salut')
  await page.goto(`/entries/${id}`)
  await expect(line(page, 'Memo')).toContainText('Hello')
})

test('what a field of one entry says in English is shown when writing it in French', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await sheep(page, [{ name: 'Name', kind: 'text', title: true, perLanguage: true }])
  const { id } = await addEntry(page, type, { name: 'Dolly' }, [{ name: 'Memo', kind: 'text', value: 'Hello' }])
  await page.goto(`/entries/${id}?language=fr`)
  await expect(page.locator('[data-slot=pair]').filter({ hasText: 'Hello' })).toContainText('Memo')
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.getByText('In English: Hello')).toBeVisible()
})

test('where a date ends begins at its start in French too', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const type = await addType(page, {
    name: 'Show',
    plural: 'Shows',
    languages: true,
    language: 'en',
    calendar: true,
    fields: [
      { name: 'Name', kind: 'text', title: true, perLanguage: true },
      { name: 'Start', kind: 'date_time', perLanguage: true },
      { name: 'End', kind: 'date_time', perLanguage: true },
    ],
    dates: [{ field: 'Start', end: 'End' }],
  })
  const { id } = await addEntry(page, type, {
    name: 'Gala',
    start: { at: '2026-12-30T18:00:00.000Z', zone: 'Europe/Paris' },
  })
  await page.goto(`/entries/${id}?language=fr`)
  await button(page, 'Start from English').click()
  await expect(line(page, 'Start')).toContainText('Dec 30, 2026')
  await reach(page, 'End')
  await expect(page.getByLabel('End', { exact: true }).and(page.locator('input'))).toHaveValue('2026-12-30')
  await expect(page.getByLabel('Time of End', { exact: true })).toHaveValue('19:00')
})

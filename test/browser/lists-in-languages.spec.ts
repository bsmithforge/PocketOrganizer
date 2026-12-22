import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  // Back to one language, so that the next test starts as the first did.
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Languages of the list' })
const views = (page: Page) => page.getByRole('navigation', { name: 'Views' })
/** The names in a list, from top to bottom. */
const names = (page: Page) => page.getByRole('table').getByRole('cell').getByRole('link')

/** Songs written in English first, with French names for the type, a field and its options. */
async function addSongs(page: Page) {
  const type = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    languages: true,
    language: 'en',
    translations: { fr: { name: 'Chanson', plural: 'Chansons' } },
    fields: [
      { name: 'Name', kind: 'text', title: true, perLanguage: true, translations: { fr: { name: 'Titre' } } },
      {
        name: 'Stage',
        kind: 'choice',
        inList: true,
        translations: { fr: { name: 'Étape' } },
        options: [
          { name: 'Idea', translations: { fr: { name: 'Idée' } } },
          { name: 'Finished', translations: { fr: { name: 'Terminé' } } },
        ],
      },
      { name: 'Lyrics', kind: 'long_text', perLanguage: true, translations: { fr: { name: 'Paroles' } } },
    ],
  })
  return type
}

/** Writes an entry's French, the way the form does. */
async function writeFrench(page: Page, id: string, values: object) {
  const read = await page.request.get(`/api/v1/entries/${id}?language=fr`)
  const { marker } = await read.json()
  const done = await page.request.patch(`/api/v1/entries/${id}?language=fr`, { data: { marker, values } })
  expect(done.status(), await done.text()).toBe(200)
}

test('a list has tabs for its languages, and keeps its view, filter and search', async ({ page }) => {
  const type = await addSongs(page)
  const tide = await addEntry(page, type, { name: 'Tide', stage: 'Idea' })
  await addEntry(page, type, { name: 'Salt', stage: 'Finished' })
  await writeFrench(page, tide.id, { name: 'Marée' })
  const view = await page.request.post('/api/v1/views', {
    data: { type: type.id, name: 'Ideas', shape: { conditions: [{ field: 'name', is: 'contains', value: 'e' }] } },
  })
  expect(view.status(), await view.text()).toBe(201)
  const { id } = await view.json()

  await page.goto(`/t/song?view=${id}&text=tide`)
  await expect(tabs(page).getByRole('link', { name: 'English' })).toHaveAttribute('aria-current', 'page')
  await expect(names(page)).toHaveText(['Tide'])

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page).toHaveURL(new RegExp(`view=${id}.*language=fr|language=fr.*view=${id}`))
  await expect(page).toHaveURL(/text=tide/)
  await expect(tabs(page).getByRole('link', { name: 'French' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('searchbox')).toHaveValue('tide')
  await expect(names(page)).toHaveText(['Marée'])

  // Back to the first language leaves nothing about it in the address, and keeps the rest.
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page).not.toHaveURL(/language/)
  await expect(page).toHaveURL(/text=tide/)
  await expect(page).toHaveURL(new RegExp(`view=${id}`))
  await expect(tabs(page).getByRole('link', { name: 'English' })).toHaveAttribute('aria-current', 'page')

  // A filter made in one language is still there in the other.
  await page.goto('/t/song?language=fr')
  await button(page, 'Filter').click()
  const first = page.getByRole('group', { name: 'Condition 1' })
  await first.getByLabel('Field').selectOption('Titre')
  await first.getByLabel('How to compare').selectOption('contains')
  await first.getByLabel(/^What Titre/).fill('Sal')
  await expect(names(page)).toHaveCount(1)
  await tabs(page).getByRole('link', { name: 'English' }).click()
  await expect(page).not.toHaveURL(/language/)
  await expect(page).toHaveURL(/shape=/)
  await expect(names(page)).toHaveText(['Salt'])

  // A type written in one language has no tabs, and an address that asks for one goes without it.
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await page.goto('/t/song')
  await expect(names(page)).toHaveCount(2)
  await expect(tabs(page)).toHaveCount(0)
  await page.goto('/t/song?language=fr')
  await expect(page).not.toHaveURL(/language/)
  await expect(names(page)).toHaveCount(2)
})

test('a type without languages shows no tabs', async ({ page }) => {
  const type = await addType(page, {
    name: 'Tool',
    plural: 'Tools',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await addEntry(page, type, { name: 'Saw' })
  await page.goto('/t/tool')
  await expect(names(page)).toHaveText(['Saw'])
  await expect(tabs(page)).toHaveCount(0)
})

test('the French list uses French names, and falls back to English titles', async ({ page }) => {
  const type = await addSongs(page)
  const tide = await addEntry(page, type, { name: 'Tide', stage: 'Idea' })
  const salt = await addEntry(page, type, { name: 'Salt', stage: 'Finished' })
  await writeFrench(page, tide.id, { name: 'Marée' })

  await page.goto('/t/song')
  await expect(page.getByRole('columnheader', { name: 'Stage' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible()

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(page.getByRole('columnheader', { name: 'Étape' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Stage' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Chansons' })).toBeVisible()
  const table = page.getByRole('table')
  await expect(table.getByRole('row', { name: /Marée/ })).toContainText('Idée')
  await expect(table.getByRole('row', { name: /Salt/ })).toContainText('Terminé')

  // Only the one without French says where its title comes from.
  await expect(table.getByRole('row', { name: /Marée/ })).not.toContainText('in English')
  const row = table.getByRole('row', { name: /Salt/ })
  await expect(row).toContainText('in English')
  await expect(row.getByRole('link')).toHaveAttribute('href', new RegExp(`/entries/${salt.id}\\?language=fr`))

  await row.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/entries/${salt.id}\\?language=fr`))
  await expect(
    page.getByRole('navigation', { name: 'Languages' }).getByRole('link', { name: /^French/ }),
  ).toHaveAttribute('aria-current', 'page')
})

test('"Written in" finds what has no French yet', async ({ page }) => {
  const type = await addSongs(page)
  const tide = await addEntry(page, type, { name: 'Tide' })
  await addEntry(page, type, { name: 'Salt' })
  await addEntry(page, type, { name: 'Moon' })
  await writeFrench(page, tide.id, { name: 'Marée' })

  await page.goto('/t/song?language=fr')
  await expect(names(page)).toHaveCount(3)
  await button(page, 'Filter').click()
  const first = page.getByRole('group', { name: 'Condition 1' })
  await first.getByLabel('Field').selectOption('Written in')
  await first.getByLabel('How to compare').selectOption('is none of')
  await first.getByLabel('French').check()
  await expect(names(page)).toHaveCount(2)
  await expect(page.getByRole('table')).not.toContainText('Marée')
  await expect(page.getByRole('table')).toContainText('Salt')
  await expect(page.getByRole('table')).toContainText('Moon')

  // Writing French on one of them takes it out of the list.
  const salt = (await (await page.request.get(`/api/v1/entries?type=${type.id}&text=Salt`)).json()).items[0]
  await writeFrench(page, salt.id, { name: 'Sel' })
  await page.reload()
  await expect(names(page)).toHaveCount(1)
  await expect(page.getByRole('table')).toContainText('Moon')
  await expect(page.getByRole('table')).not.toContainText('Salt')
})

test('search finds words that are only in French, and opens the entry in French', async ({ page }) => {
  const type = await addSongs(page)
  const tide = await addEntry(page, type, { name: 'Tide', lyrics: 'A lantern in the bay' })
  await writeFrench(page, tide.id, { name: 'Marée', lyrics: 'Une lanterne dans la baie' })
  await addEntry(page, type, { name: 'Salt', lyrics: 'Grains of it' })

  await page.goto('/search')
  await page.getByRole('searchbox').fill('lanterne')
  const result = page.getByRole('link', { name: /Tide/ })
  await expect(result).toHaveCount(1)
  // Where the words are is said below its card, outside the link.
  const line = page.getByRole('listitem').filter({ has: result })
  await expect(line).toContainText('in French:')
  await expect(line).toContainText('Une lanterne dans la baie')
  await expect(page.getByRole('link', { name: /Salt/ })).toHaveCount(0)

  // Words in the first language read as they always did.
  await page.getByRole('searchbox').fill('lantern')
  await expect(page.getByRole('link', { name: /Tide/ })).toBeVisible()

  await page.getByRole('searchbox').fill('lanterne')
  await page.getByRole('link', { name: /Tide/ }).click()
  await expect(page).toHaveURL(new RegExp(`/entries/${tide.id}\\?language=fr`))
  await expect(page.getByRole('textbox', { name: /^Paroles/ })).toHaveValue('Une lanterne dans la baie')
})

test('a view with a French name has it in the French list', async ({ page }) => {
  const type = await addSongs(page)
  await addEntry(page, type, { name: 'Tide' })
  const view = await page.request.post('/api/v1/views', {
    data: { type: type.id, name: 'Ideas', translations: { fr: { name: 'Idées' } } },
  })
  expect(view.status(), await view.text()).toBe(201)
  const { id } = await view.json()

  await page.goto(`/t/song?view=${id}`)
  await expect(views(page).getByRole('link', { name: 'Ideas' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Ideas' })).toBeVisible()

  await tabs(page).getByRole('link', { name: 'French' }).click()
  await expect(views(page).getByRole('link', { name: 'Idées' })).toHaveAttribute('aria-current', 'page')
  await expect(views(page).getByRole('link', { name: 'Ideas' })).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Idées' })).toBeVisible()
})

import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name })
/** The names in a list, from top to bottom. */
const names = (page: Page) => page.getByRole('table').getByRole('cell').getByRole('link')
/** The headings of the groups in it. */
const groups = (page: Page) => page.getByRole('table').getByRole('rowheader')
const fits = (page: Page) => page.getByRole('main').getByRole('status').first()

/** Songs with a place each, of which one is in a type that only some can see. */
async function addSongs(page: Page) {
  const title = { name: 'Name', kind: 'text', title: true }
  const place = await addType(page, { name: 'Place', plural: 'Places', fields: [title] })
  const mill = await addEntry(page, place, { name: 'Old mill' })
  const barn = await addEntry(page, place, { name: 'The barn' })
  const type = await addType(page, {
    name: 'Song',
    plural: 'Songs',
    fields: [
      title,
      { name: 'Stage', kind: 'choice', options: [{ name: 'Idea' }, { name: 'Finished' }], inList: true },
      { name: 'Tempo', kind: 'number', unit: 'bpm', inList: true },
      { name: 'Moods', kind: 'tags' },
      { name: 'Played at', kind: 'link', to: [place.id] },
      { name: 'Lyrics', kind: 'rich_text' },
    ],
  })
  const about = { stage: 'Idea', played_at: mill.id }
  await addEntry(page, type, { name: 'Tide', ...about, tempo: 90, moods: ['slow'], lyrics: 'A **lantern** in the bay' })
  await addEntry(page, type, { name: 'Élan', stage: 'Finished', tempo: 130, moods: ['fast', 'loud'] })
  await addEntry(page, type, { name: 'Moon', ...about, tempo: 60, played_at: barn.id }, [
    { name: 'Dedicated to', kind: 'text', value: 'Aunt Rosa' },
  ])
  await addEntry(page, type, { name: 'Salt', ...about })
  return type
}

test('a list is filtered, and kept as a view that others share', async ({ page, browser }) => {
  const type = await addSongs(page)
  await page.goto('/t/song')
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Élan', 'Tide'])
  await expect(fits(page)).toHaveText('4 entries')

  // It starts with the one thing to choose: a field.
  await button(page, 'Filter').click()
  const first = page.getByRole('group', { name: 'Condition 1' })
  await expect(first.getByRole('combobox')).toHaveCount(1)
  await expect(button(page, 'Remove condition 1')).toHaveCount(0)
  await expect(button(page, 'Add a condition')).toHaveCount(0)
  await first.getByLabel('Field').selectOption('Stage')
  await first.getByLabel('Idea').check()
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Tide'])
  await button(page, 'Add a condition').click()
  const second = page.getByRole('group', { name: 'Condition 2' })
  await second.getByLabel('Field').selectOption('Tempo')
  await second.getByLabel('How to compare').selectOption('is more than')
  await second.getByLabel('What Tempo is compared with').fill('60')
  await expect(names(page)).toHaveText(['Tide'])
  await expect(fits(page)).toHaveText('1 entry')
  await page.getByLabel('Which conditions have to fit').selectOption('Any of these fit')
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Élan', 'Tide'])
  await page.getByLabel('Which conditions have to fit').selectOption('All of these fit')
  await expect(names(page)).toHaveText(['Tide'])

  // The address holds it all, so it is still there after loading the page again.
  await page.reload()
  await expect(names(page)).toHaveText(['Tide'])
  await button(page, 'Filter 2').click()
  await expect(page.getByLabel('What Tempo is compared with')).toHaveValue('60')

  await button(page, 'Save as a new view').click()
  await page.getByLabel('Name of the view').fill('Quick ideas')
  await page.getByRole('switch', { name: 'For everyone' }).click()
  await button(page, 'Save the view').click()
  await expect(tab(page, 'Quick ideas')).toHaveAttribute('aria-current', 'page')
  await expect(tab(page, 'All')).not.toHaveAttribute('aria-current')
  await expect(button(page, 'Save as a new view')).toHaveCount(0)

  // Someone who can only look uses it, changes it for themselves, and keeps that as their own.
  const al = await invite(page, browser, 'Al', {})
  await al.goto('/t/song')
  await tab(al, 'Quick ideas').click()
  await expect(names(al)).toHaveText(['Tide'])
  await expect(button(al, 'Change this view')).toHaveCount(0)
  await expect(button(al, 'Delete this view')).toHaveCount(0)
  await button(al, 'Filter 2').click()
  await button(al, 'Remove condition 2').click()
  await expect(names(al)).toHaveText(['Salt', 'Moon', 'Tide'])
  await expect(button(al, 'Save changes')).toHaveCount(0)
  await button(al, 'Save as a new view').click()
  await expect(al.getByLabel('Name of the view')).toBeVisible()
  await expect(al.getByRole('switch')).toHaveCount(0)
  await al.getByLabel('Name of the view').fill('All ideas')
  await al.keyboard.press('Enter')
  await expect(tab(al, 'All ideas')).toHaveAttribute('aria-current', 'page')
  await page.reload()
  await expect(tab(page, 'Quick ideas')).toBeVisible()
  await expect(tab(page, 'All ideas')).toHaveCount(0)

  // Its maker changes it for everyone, and then takes it away.
  await button(page, 'Filter 2').click()
  await page.getByLabel('What Tempo is compared with').fill('50')
  await expect(names(page)).toHaveText(['Moon', 'Tide'])
  await button(page, 'Undo changes').click()
  await expect(names(page)).toHaveText(['Tide'])
  await expect(page.getByLabel('What Tempo is compared with')).toHaveValue('60')
  await page.getByLabel('What Tempo is compared with').fill('50')
  await button(page, 'Save changes').click()
  await expect(button(page, 'Save changes')).toHaveCount(0)
  await tab(al, 'All').first().click()
  await al.reload()
  await tab(al, 'Quick ideas').click()
  await expect(names(al)).toHaveText(['Moon', 'Tide'])
  await button(page, 'Delete this view').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete this view' }).click()
  await expect(names(page)).toHaveCount(4)
  await al.reload()
  await expect(al.getByText('This view was deleted, or is no longer for everyone.')).toBeVisible()

  // A view that uses something that has gone says so, instead of showing nothing or too much.
  await tab(al, 'All ideas').click()
  await expect(names(al)).toHaveCount(3)
  const { marker, fields } = type
  const hidden = fields.map((each: { name: string }) => (each.name === 'Stage' ? { ...each, hidden: true } : each))
  await page.request.patch(`/api/v1/types/${type.id}`, { data: { marker, fields: hidden } })
  await al.reload()
  await expect(al.getByRole('alert')).toContainText('something that has changed or was removed since')
  await button(al, 'Filter 1').click()
  await expect(al.getByLabel('Field')).toHaveText(/Something that was removed/)
  await button(al, 'Remove condition 1').click()
  await expect(names(al)).toHaveCount(4)
  await expect(al.getByLabel('Field')).toHaveValue('')
  await expect(button(al, 'Add a condition')).toHaveCount(0)
})

test('a list is sorted, grouped, and shows the columns that were chosen', async ({ page }) => {
  await addSongs(page)
  await page.goto('/t/song')
  const tempo = page.getByRole('columnheader', { name: 'Tempo' })
  await tempo.getByRole('button').click()
  await expect(tempo).toHaveAttribute('aria-sort', 'ascending')
  await expect(names(page)).toHaveText(['Moon', 'Tide', 'Élan', 'Salt'])
  await tempo.getByRole('button').click()
  await expect(tempo).toHaveAttribute('aria-sort', 'descending')
  // Those without one stay last.
  await expect(names(page)).toHaveText(['Élan', 'Tide', 'Moon', 'Salt'])
  await tempo.getByRole('button').click()
  await expect(tempo).toHaveAttribute('aria-sort', 'none')
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Élan', 'Tide'])

  await button(page, 'Sort').click()
  await page.getByLabel('Sort by').selectOption('Stage')
  await button(page, 'Add another').click()
  await page.getByLabel('Then sort by').selectOption('Name')
  await page.getByLabel('Direction').nth(1).selectOption('Z to A')
  await expect(names(page)).toHaveText(['Tide', 'Salt', 'Moon', 'Élan'])

  await button(page, 'Group').click()
  await page.getByLabel('Group by').selectOption('Moods')
  // With two moods it is in two groups.
  await expect(groups(page)).toHaveText(['fast 1', 'loud 1', 'slow 1', 'No Moods 2'])
  await expect(names(page)).toHaveText(['Élan', 'Élan', 'Tide', 'Salt', 'Moon'])
  await expect(fits(page)).toHaveText('4 entries')
  await page.getByLabel('Group by').selectOption('Played at')
  await expect(groups(page)).toHaveText(['Old mill 2', 'The barn 1', 'No Played at 1'])
  await page.getByLabel('Group by').selectOption('Stage')
  await page.getByLabel('Direction').selectOption('Last option first')
  await expect(groups(page)).toHaveText(['Finished 1', 'Idea 3'])

  await button(page, 'Columns').click()
  await page.getByLabel('Dedicated to').check()
  await page.getByLabel('Last changed').uncheck()
  await expect(page.getByRole('columnheader')).toHaveText(['', 'Name', 'Stage', 'Tempo', 'Dedicated to'])
  await expect(page.getByRole('row', { name: 'Moon' })).toContainText('Aunt Rosa')

  // Back to the way it was in one go.
  await button(page, 'Undo changes').click()
  await expect(groups(page)).toHaveCount(0)
  await expect(page.getByRole('columnheader')).toHaveText(['', 'Name', 'Stage', 'Tempo', 'Last changed'])
})

test('a condition stays while someone takes their time over it', async ({ page }) => {
  await addSongs(page)
  await page.goto('/t/song')
  await button(page, 'Filter').click()
  const condition = page.getByRole('group', { name: 'Condition 1' })
  await condition.getByLabel('Field').selectOption('Stage')
  // Longer than the list waits for more before it asks again, as when someone looks for the option they want.
  await page.waitForTimeout(600)
  await condition.getByLabel('Idea').check()
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Tide'])
  await expect(condition.getByLabel('Field')).toHaveValue(/.+/)
  await condition.getByLabel('How to compare').selectOption('is empty')
  await page.waitForTimeout(600)
  await expect(names(page)).toHaveCount(0)
  await condition.getByLabel('How to compare').selectOption('is filled in')
  await expect(names(page)).toHaveCount(4)
  await expect(button(page, 'Filter 1')).toBeVisible()
})

test('a filter follows links, tags, and fields that only one entry has', async ({ page }) => {
  await addSongs(page)
  await page.goto('/t/song')
  await button(page, 'Filter').click()
  const condition = page.getByRole('group', { name: 'Condition 1' })
  await condition.getByLabel('Field').selectOption('Played at')
  await condition.getByRole('combobox').last().click()
  await page.keyboard.type('barn')
  await page.getByRole('option', { name: 'The barn' }).click()
  await expect(names(page)).toHaveText(['Moon'])
  await condition.getByLabel('Field').selectOption('Moods')
  await condition.getByLabel('loud').check()
  await expect(names(page)).toHaveText(['Élan'])
  await condition.getByLabel('How to compare').selectOption('is none of')
  await expect(names(page)).toHaveText(['Salt', 'Moon', 'Tide'])
  await condition.getByLabel('Field').selectOption('Dedicated to')
  await condition.getByLabel('What Dedicated to is compared with').fill('rosa')
  await expect(names(page)).toHaveText(['Moon'])
  await condition.getByLabel('Field').selectOption('Added by')
  await condition.getByLabel('Sam Lee').check()
  await expect(names(page)).toHaveCount(4)

  await page.getByRole('searchbox', { name: 'Search in these' }).fill('LANTERN')
  await expect(names(page)).toHaveText(['Tide'])
  await page.getByRole('searchbox', { name: 'Search in these' }).fill('nowhere')
  await expect(page.getByText('Nothing fits what you are looking for.')).toBeVisible()
  await button(page, 'Show everything').click()
  await expect(names(page)).toHaveCount(4)
  await expect(page.getByRole('searchbox', { name: 'Search in these' })).toHaveValue('')
})

test('searching looks through everything someone can see', async ({ page, browser }) => {
  await addSongs(page)
  const title = { name: 'Name', kind: 'text', title: true }
  const secret = await addType(page, { name: 'Secret', plural: 'Secrets', private: true, fields: [title] })
  await addEntry(page, secret, { name: 'Lantern keeper' })
  const results = (page: Page) => page.getByRole('main').getByRole('listitem')
  const look = async (page: Page) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Search' }).click()
    await expect(page.getByRole('searchbox')).toBeFocused()
    await page.keyboard.type('lantern')
  }
  await look(page)
  await expect(results(page)).toHaveCount(2)
  await expect(results(page).first()).toContainText('Lantern keeper')
  await expect(results(page).last()).toContainText('Lyrics: A lantern in the bay')
  await page.reload()
  await expect(results(page)).toHaveCount(2)
  const al = await invite(page, browser, 'Al', {})
  await look(al)
  await expect(results(al)).toHaveCount(1)
  await results(al).getByRole('link').click()
  await expect(al.getByRole('heading', { name: 'Tide' })).toBeVisible()
  await al.goBack()
  await expect(al.getByRole('searchbox')).toHaveValue('lantern')
})

test('a long list on a phone', async ({ page }) => {
  const fields = [
    { name: 'Name', kind: 'text', title: true },
    { name: 'Tempo', kind: 'number', unit: 'bpm', inList: true },
  ]
  const type = await addType(page, { name: 'Song', plural: 'Songs', fields })
  for (let i = 1; i <= 53; i++) await addEntry(page, type, { name: `Song ${i}`, tempo: i })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/t/song')
  await expect(names(page)).toHaveCount(50)
  await expect(page.getByRole('row', { name: 'Song 53' })).toContainText('Tempo: 53 bpm')
  await button(page, 'Show more').click()
  await expect(names(page)).toHaveCount(53)
  await expect(names(page).last()).toHaveText('Song 1')
  for (const panel of ['Filter', 'Sort', 'Group', 'Columns']) {
    await button(page, panel).click()
    await expect(page.getByRole('region', { name: panel })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), panel).toBe(360)
  }
})

// A folder made into a new type, its languages and what was sent before, and everything out and back in, from New type
// and Settings.

import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { addChannel, addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

const sample = (path: string) => fileURLToPath(new URL(`../folders/samples/${path}`, import.meta.url))
const posts = sample('blog-minima/files/_posts')
const inLanguages = sample('multilingual-kubernetes/files/content')

const reset = async (page: Page) => {
  await removeTypes(page)
  await removeOthers(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
}
test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  await reset(page)
})
test.afterEach(({ page }) => reset(page))

const review = (page: Page) => page.locator('[data-part=import-review]')
const bar = (page: Page) => page.locator('[data-part=import-bar]')
const part = (page: Page, name: RegExp) => review(page).getByRole('region', { name })
const field = (page: Page, key: string) => review(page).locator(`[data-field="${key}"]`)
const tiles = (page: Page) => part(page, /^New \d/).locator('[data-card=tile]')
const notice = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })
const items = async (page: Page, path: string) => (await (await page.request.get(`/api/v1${path}`)).json()).items
const types = (page: Page) => items(page, '/types')
const languages = async (page: Page) => (await (await page.request.get('/api/v1/languages')).json()).languages

async function chooseWith(page: Page, button: string, files: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: button }).click(),
  ])
  await chooser.setFiles(files)
}

async function newFromFolder(page: Page, folder: string) {
  await page.goto('/types/new')
  await page.getByRole('button', { name: 'Bring in a folder…' }).click()
  await chooseWith(page, 'Choose a folder', folder)
  await expect(review(page).getByRole('region', { name: 'A new type' })).toBeVisible()
}

/** Changes are asked about again, and the button waits until the answer is in. */
const settled = (button: Locator) => expect(button).toBeEnabled()

async function inFields(page: Page) {
  await newFromFolder(page, posts)
  await field(page, 'categories').getByRole('textbox').fill('Topic')
  await field(page, 'categories').getByRole('textbox').press('Enter')
  await expect(page.getByRole('combobox', { name: 'Kind of Topic' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Kind of Topic' }).selectOption({ label: 'Short text' })
  await page.getByRole('button', { name: 'Leave out Layout' }).click()
  await expect(field(page, 'layout')).toContainText('Layout is left out. It stays in the files.')
}

test('makes a type from a folder, with a field changed and one left out, and takes it back', async ({ page }) => {
  await inFields(page)
  await expect(review(page)).toContainText('New entries will show as added by you.')
  await expect(tiles(page)).toHaveCount(6)
  const make = bar(page).getByRole('button', { name: 'Make Posts, with 6 entries' })
  await settled(make)
  await make.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Posts')
  const [made] = await types(page)
  const names = made.fields.map((each: { name: string }) => each.name)
  expect(names).toContain('Topic')
  expect(names).not.toContain('Layout')
  expect(made.fields.find((each: { name: string }) => each.name === 'Topic').kind).toBe('text')
  await notice(page, 'Added 6 posts').getByRole('button', { name: /Undo/ }).click()
  await expect.poll(() => types(page)).toHaveLength(0)
})

for (const add of [true, false])
  test(`brings in a folder in several languages, ${add ? 'adding' : 'without'} those it lacks`, async ({ page }) => {
    await newFromFolder(page, inLanguages)
    const region = part(page, /^Languages/)
    await expect(region).toContainText('which this place doesn’t have yet')
    await expect(region.getByRole('radio', { name: 'Add the languages' })).toBeChecked()
    if (!add) {
      await region.getByText('Leave them out').click()
      await expect(region.getByRole('radio', { name: 'Leave them out' })).toBeChecked()
    }
    const make = bar(page).getByRole('button', { name: /^Make Home, with/ })
    await settled(make)
    await make.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home')
    const said = notice(page, /stayed out/)
    if (add) {
      expect((await languages(page)).sort()).toEqual(['en', 'fa', 'fr', 'zh-CN'])
      await expect(said).toHaveCount(0)
    } else {
      expect(await languages(page)).toEqual(['en'])
      await expect(said).toContainText('Persian')
    }
  })

test('offers to leave out languages when a folder is brought into a list', async ({ page }) => {
  const type = await addType(page, {
    name: 'Page',
    plural: 'Pages',
    languages: true,
    fields: [{ name: 'Title', kind: 'text', title: true }],
  })
  await page.goto(`/t/${type.key}`)
  await page.getByRole('button', { name: 'More for Pages' }).click()
  await page.getByRole('menuitem', { name: 'Bring in files…' }).click()
  await chooseWith(page, 'Choose a folder', inLanguages)
  const region = part(page, /^Languages/)
  await region.getByText('Leave them out').click()
  await settled(bar(page).getByRole('button', { name: 'Add 2 pages' }))
  await bar(page).getByRole('button', { name: 'Add 2 pages' }).click()
  await expect(notice(page, /stayed out/)).toBeVisible()
  expect(await languages(page)).toEqual(['en'])
})

test('asks once for each channel where the posts of a folder were sent before', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const news = await addChannel(page, { name: 'Newsletter' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    channels: [{ id: blog.id }, { id: news.id }],
    fields: [{ name: 'Title', kind: 'text', title: true }],
  })
  await page.goto(`/t/${type.key}`)
  await page.getByRole('button', { name: 'More for Posts' }).click()
  await page.getByRole('menuitem', { name: 'Bring in files…' }).click()
  await chooseWith(page, 'Choose a folder', posts)
  const region = part(page, /^Were these sent before/)
  const onBlog = region.getByRole('radiogroup', { name: 'Blog' })
  await expect(onBlog.getByRole('radio', { name: 'Not planned' })).toBeChecked()
  await expect(region).toContainText('Marked as not going to Newsletter.')
  await onBlog.getByText('Already sent').click()
  await region.getByRole('radiogroup', { name: 'Newsletter' }).getByText('Not going', { exact: true }).click()
  await bar(page).getByRole('button', { name: 'Add 6 posts' }).click()
  await expect(notice(page, 'Added 6 posts')).toBeVisible()
  const [first] = await items(page, `/entries?type=${type.id}`)
  const releases = JSON.stringify(await (await page.request.get(`/api/v1/entries/${first.id}/releases`)).json())
  expect(releases).toContain('"times":1')
  expect(releases).toContain('"going":false')
})

test('downloads everything, and brings it all into a place with no entries', async ({ page }, info) => {
  const goats = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await addEntry(page, goats, { name: 'Juniper' })
  await addEntry(page, goats, { name: 'Bramble' })
  await page.goto('/settings')
  await expect(page.getByRole('main')).toContainText('Not in it: people, history')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download everything' }).click(),
  ])
  const zip = info.outputPath('everything.zip')
  await file.saveAs(zip)
  await removeTypes(page)
  const settings = async () => (await page.request.get('/api/v1/brand')).json()
  const before = await settings()
  const moved = await page.request.patch('/api/v1/brand', {
    data: { marker: before.marker, timeZone: 'Asia/Tokyo' },
  })
  expect(moved.ok(), await moved.text()).toBe(true)

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Bring in everything…' }).click()
  await chooseWith(page, 'Choose a zip', zip)
  await expect(part(page, /^This place/)).toContainText('Makes a new type: Goats.')
  const zone = before.timeZone.split('/').at(-1).replaceAll('_', ' ')
  await expect(part(page, /^This place/)).toContainText(`The time zone changes to ${zone}`)
  await expect(review(page)).toContainText('Not in it: people, history')
  await expect(review(page)).toContainText('Notes and sends keep who wrote them')
  await bar(page).getByRole('button', { name: 'Bring in everything: 1 type and 2 entries' }).click()
  await expect(notice(page, 'Added 2 goats')).toBeVisible()
  expect((await types(page)).map((each: { plural: string }) => each.plural)).toEqual(['Goats'])
  expect((await settings()).timeZone).toBe(before.timeZone)
})

test('tells someone who may change entries but not types what stays out', async ({ page, browser }) => {
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    fields: [{ name: 'Title', kind: 'text', title: true }],
  })
  const kim = await invite(page, browser, 'Kim', { role: 'editor', usual: 'edit' })
  await kim.goto('/types/new')
  await expect(kim.getByRole('button', { name: 'Bring in a folder…' })).toHaveCount(0)
  await kim.goto(`/t/${type.key}`)
  await kim.getByRole('button', { name: 'More for Posts' }).click()
  await kim.getByRole('menuitem', { name: 'Bring in files…' }).click()
  await chooseWith(kim, 'Choose a folder', inLanguages)
  await expect(review(kim)).toContainText('Only people who may change types can add languages. Files in them stay out.')
  await expect(review(kim)).toContainText('Only someone who may change types can add these to Posts.')
  await expect(part(kim, /^Languages/)).toHaveCount(0)
  await kim.context().close()
})

test('makes a type from a folder by keyboard alone', async ({ page }) => {
  await page.goto('/types/new')
  await page.getByRole('button', { name: 'Bring in a folder…' }).focus()
  await page.keyboard.press('Enter')
  const choose = page.getByRole('button', { name: 'Choose a folder' })
  await choose.focus()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')])
  await chooser.setFiles(inLanguages)
  const add = page.getByRole('radio', { name: 'Add the languages' })
  await add.focus()
  await page.keyboard.press('ArrowDown')
  const leave = page.getByRole('radio', { name: 'Leave them out' })
  await expect(leave).toBeChecked()
  // Working it out again keeps the place in the page.
  await expect(leave).toBeFocused()
  const leaveOut = page.getByRole('button', { name: 'Leave out Weight' })
  await leaveOut.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Bring back Weight' })).toBeFocused()
  const make = bar(page).getByRole('button', { name: /^Make Home, with/ })
  await settled(make)
  await make.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home')
  expect(await languages(page)).toEqual(['en'])
})

test('fits a phone, with the button at the bottom in reach and Undo after', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await inFields(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const make = bar(page).getByRole('button', { name: 'Make Posts, with 6 entries' })
  await settled(make)
  await expect(make).toBeInViewport()
  // Nothing covers it: a press at its middle reaches it.
  await make.click({ trial: true })
  await make.click()
  await expect(notice(page, 'Added 6 posts').getByRole('button', { name: /Undo/ })).toBeInViewport()
})

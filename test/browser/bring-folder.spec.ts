// A folder made into a new type, its languages, and everything out and back in, from New type
// and Settings.

import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

const sample = (path: string) => fileURLToPath(new URL(`../folders/samples/${path}`, import.meta.url))
const posts = sample('blog-minima/files/_posts')
const vault = sample('notes-para-vault/files')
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
  // Its list is gone, so this is where the folder was chosen again.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add a type')
})

test('takes a new type back from the menu of its own list, and goes to where the folder was chosen', async ({
  page,
}) => {
  await newFromFolder(page, posts)
  await makes(page).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Posts')
  await page.reload()
  await page.getByRole('button', { name: 'More for Posts' }).click()
  await page.getByRole('menuitem', { name: /^Undo bringing in / }).click()
  await expect(notice(page, /^Undid bringing in /)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add a type')
  expect(await types(page)).toHaveLength(0)
})

/** Makes working it out take a while, and keeps what was asked and how many were on their way at once. */
async function slowly(page: Page) {
  const seen = { asked: [] as { shape?: Record<string, object> }[], most: 0 }
  let now = 0
  await page.route('**/api/v1/imports/*/choices', async route => {
    seen.asked.push(route.request().postDataJSON())
    seen.most = Math.max(seen.most, ++now)
    const answer = await route.fetch()
    await new Promise(done => setTimeout(done, 300))
    now--
    await route.fulfill({ response: answer })
  })
  return seen
}

/** The button that makes the type, and how many entries it says. */
const makes = (page: Page) => bar(page).getByRole('button', { name: /^Make / })
const countOn = async (page: Page) => Number(/with (\d+) entries/.exec(await makes(page).innerText())![1])

test('counts a name typed and a folder left out by the same press, asking one at a time', async ({ page }) => {
  await newFromFolder(page, vault)
  await expect(field(page, 'folder')).toContainText(/The folder each file is in: .*, and \d+ more/)
  const before = await countOn(page)
  const seen = await slowly(page)
  await page.getByLabel('One of them is called').fill('Note')
  // The box is left by this press, so both ask at once.
  await page.getByRole('button', { name: 'Leave out 04 Archive' }).click()
  await expect(review(page)).toContainText('04 Archive is left out, with its files')
  await expect(makes(page)).toBeDisabled()
  await settled(makes(page))
  expect(seen.most).toBe(1)
  expect(Object.values(seen.asked.at(-1)!.shape!)).toEqual([{ name: 'Note', leave: ['04 Archive'] }])
  expect(await countOn(page)).toBe(before - 1)
  await makes(page).click()
  await expect(notice(page, `Added ${before - 1} `)).toBeVisible()
  expect((await types(page))[0].name).toBe('Note')
})

test('brings nothing in with old numbers after asking failed, and looks again with what was chosen', async ({
  page,
}) => {
  await newFromFolder(page, vault)
  const before = await countOn(page)
  const busy = { code: 'is_running', message: 'Something else is being brought in here. Try again in a moment.' }
  await page.route('**/api/v1/imports/*/choices', route => route.fulfill({ status: 409, json: { errors: [busy] } }), {
    times: 1,
  })
  await page.getByRole('button', { name: 'Leave out 04 Archive' }).click()
  await expect(bar(page)).toContainText('Something else is being brought in here.')
  await expect(makes(page)).toHaveCount(0)
  // The keys press what is there, which only looks again.
  await page.keyboard.press('Control+Enter')
  await settled(makes(page))
  expect(await countOn(page)).toBe(before - 1)
  expect(await types(page)).toHaveLength(0)
})

test('makes the type with Ctrl and Enter from anywhere, once what is typed was counted', async ({ page }) => {
  await newFromFolder(page, vault)
  await slowly(page)
  const box = page.getByLabel('One of them is called')
  await box.fill('Note')
  await page.keyboard.down('Control')
  await page.keyboard.down('Enter')
  await expect(makes(page)).toBeDisabled()
  await settled(makes(page))
  // Still held down, it does nothing more.
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await page.keyboard.up('Control')
  await expect(makes(page)).toBeEnabled()
  // An emptied box goes back to what it was, which is something to see first too.
  await box.fill('')
  await page.keyboard.press('Control+Enter')
  await expect(box).toHaveValue('Note')
  await expect(makes(page)).toBeEnabled()
  expect(await types(page)).toHaveLength(0)
  // From a switch, which Enter would turn.
  await review(page).getByRole('switch', { name: 'Private' }).focus()
  await page.keyboard.press('Control+Enter')
  await expect(notice(page, /^Added \d+/)).toBeVisible()
  const [made] = await types(page)
  expect(made).toMatchObject({ name: 'Note', private: false })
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
    const make = bar(page).getByRole('button', { name: /^Make Docs, with/ })
    await settled(make)
    await make.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Docs')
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

test('downloads everything, and brings it all into a place with no entries', async ({ page }, info) => {
  const goats = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await addEntry(page, goats, { name: 'Juniper' })
  await addEntry(page, goats, { name: 'Bramble' })
  await page.goto('/settings')
  await expect(page.getByRole('main')).toContainText('Not in it: members, history')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download everything' }).click(),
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

  // A place with no types yet offers it where someone starts.
  await page.goto('/types/new')
  await page.getByRole('button', { name: 'Bring in everything…' }).click()
  await chooseWith(page, 'Choose a zip', zip)
  await expect(part(page, /^This place/)).toContainText('Makes a new type: Goats.')
  const zone = before.timeZone.split('/').at(-1).replaceAll('_', ' ')
  await expect(part(page, /^This place/)).toContainText(`The time zone changes to ${zone}`)
  await expect(review(page)).toContainText('Not in it: members, history')
  await expect(review(page)).toContainText('Notes by other people keep their names')
  await bar(page).getByRole('button', { name: 'Bring in everything: 1 type and 2 entries' }).click()
  await expect(notice(page, 'Added 2 goats and made 1 type, from everything.zip.')).toBeVisible()
  expect((await types(page)).map((each: { plural: string }) => each.plural)).toEqual(['Goats'])
  expect((await settings()).timeZone).toBe(before.timeZone)

  // Once the notice is gone, Settings has Undo.
  await page.goto('/types/new')
  await expect(page.getByRole('button', { name: 'Bring in a folder…' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bring in everything…' })).toHaveCount(0)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Undo bringing in everything.zip' }).click()
  await expect(notice(page, 'Undid bringing in everything.zip.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Undo bringing in/ })).toHaveCount(0)
  expect(await types(page)).toHaveLength(0)
})

test('tells someone who may change entries but not types what stays out', async ({ page, browser }) => {
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    languages: true,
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
  // The browser has to be told to hand the window for choosing files to the test, which a key press can outrun.
  page.on('filechooser', () => {})
  await page.goto('/types/new')
  await page.getByRole('button', { name: 'Bring in a folder…' }).focus()
  await page.keyboard.press('Enter')
  // The window puts someone on its first choice.
  await expect(page.getByRole('button', { name: 'Choose a folder' })).toBeFocused()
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
  const make = bar(page).getByRole('button', { name: /^Make Docs, with/ })
  await settled(make)
  await make.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Docs')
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

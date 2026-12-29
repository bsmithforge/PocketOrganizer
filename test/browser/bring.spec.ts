// A list out as files and back in: Download as files and Bring in files in its "⋯" menu, files dropped on it, the page
// that shows what they would do, and Undo once it is done.

import { readFileSync } from 'node:fs'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { pack } from '../../src/web/files/pack.ts'
import { inMemory } from '../server/zip-making.ts'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
})

async function goats(page: Page) {
  const type = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Weight', kind: 'number', unit: 'kg' },
      { name: 'Paddock', kind: 'text' },
    ],
  })
  const juniper = await addEntry(page, type, { name: 'Juniper', weight: 13, paddock: 'Top' })
  await addEntry(page, type, { name: 'Bramble', paddock: 'Field' })
  await addEntry(page, type, { name: 'Hazel', paddock: 'Barn' })
  await page.goto(`/t/${type.key}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')
  return { type, juniper }
}

const more = (page: Page) => page.getByRole('button', { name: 'More for Goats' })

/** Downloads the list from its menu, and gives the files in the zip. */
async function download(page: Page) {
  await more(page).click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download as files' }).click(),
  ])
  const zip = await openZip(inMemory(readFileSync((await file.path())!)), zipLimits(10 * 1024 * 1024))
  const files = new Map<string, string>()
  for (const each of zip.files) files.set(each.path, (await zip.read(each)).toString())
  return files
}

const pathOf = (files: Map<string, string>, name: string) => {
  const found = [...files.keys()].find(path => path.endsWith(`/${name}.md`))
  expect(found, [...files.keys()].join(', ')).toBeTruthy()
  return found!
}

async function zipOf(files: Map<string, string>) {
  const zip = await pack([...files].map(([path, text]) => ({ path, file: new Blob([text]) })))
  return { name: 'goats.zip', mimeType: 'application/zip', buffer: Buffer.from(await zip.arrayBuffer()) }
}

/** Chooses a zip with Bring in files, as the computer's own window would. */
async function choose(page: Page, files: Map<string, string>) {
  await more(page).click()
  await page.getByRole('menuitem', { name: 'Bring in files…' }).click()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose files or a zip' }).click(),
  ])
  await chooser.setFiles(await zipOf(files))
}

/** Drops files on the page, as the browser would. */
async function drop(page: Page, files: [string, string][], how: 'drop' | 'dragover' = 'drop') {
  await page.evaluate(
    ({ files, how }) => {
      const data = new DataTransfer()
      for (const [name, text] of files) data.items.add(new File([text], name, { type: 'text/markdown' }))
      for (const type of how === 'drop' ? ['dragover', 'drop'] : ['dragover'])
        document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
    },
    { files, how },
  )
}

const review = (page: Page) => page.locator('[data-part=import-review]')
const bar = (page: Page) => page.locator('[data-part=import-bar]')
const part = (page: Page, name: RegExp) => review(page).getByRole('region', { name })
const notice = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const listed = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name, exact: true })

const weightOf = async (page: Page, entry: { id: string }) =>
  (await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()).values.weight

/** Changes what was downloaded: a clash for Juniper, a name Goats don't have, a new one, one missing and one broken. */
async function changedOutside(page: Page, juniper: { id: string }) {
  const files = await download(page)
  const its = pathOf(files, 'juniper')
  const folder = its.slice(0, its.lastIndexOf('/'))
  files.set(its, files.get(its)!.replace('weight: 13', 'weight: 14'))
  const bramble = pathOf(files, 'bramble')
  files.set(bramble, files.get(bramble)!.replace('paddock: Field', 'paddock: Orchard\ntemperament: Curious'))
  files.delete(pathOf(files, 'hazel'))
  files.set(`${folder}/nettle.md`, '---\nname: Nettle\npaddock: Field\n---\n')
  files.set(`${folder}/pip.md`, '---\nname: Pip\n')
  files.set('notes/todo.txt', 'Buy hay')
  // Someone changes Juniper here after the download.
  const now = await (await page.request.get(`/api/v1/entries/${juniper.id}`)).json()
  const saved = await page.request.patch(`/api/v1/entries/${juniper.id}`, {
    data: { marker: now.marker, values: { weight: 15 } },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  await page.reload()
  return files
}

test('takes a list out and brings it back with nothing changed', async ({ page }) => {
  await goats(page)
  const files = await download(page)
  expect([...files.keys()].filter(path => /(juniper|bramble|hazel)\.md$/.test(path))).toHaveLength(3)

  await choose(page, files)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring in goats.zip')
  await expect(part(page, /^The same/)).toContainText('3 goats are the same as here')
  await expect(bar(page)).toContainText('Everything in it is the same as here.')
  await expect(bar(page).getByRole('button')).toHaveText(['Close'])
  await part(page, /^The same/)
    .getByRole('button', { name: 'Show them' })
    .click()
  await expect(part(page, /^The same/).locator('[data-card=row]')).toHaveCount(3)

  // Opened again, it is still there.
  await page.reload()
  await expect(part(page, /^The same/)).toContainText('3 goats are the same as here')
  await bar(page).getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')
})

test('shows what a changed export would do, does what was chosen, and Undo takes it back', async ({ page }) => {
  const { juniper } = await goats(page)
  const files = await changedOutside(page, juniper)
  await choose(page, files)
  // Opened again, it is worked out again, also with a name that waits for a choice.
  await expect(part(page, /^Not in Goats/)).toBeVisible()
  await page.reload()

  const pick = part(page, /^Choose which to keep/)
  await expect(pick).toContainText('Weight changed here too, after you downloaded it.')
  await expect(part(page, /^Not in Goats/)).toContainText('“Curious”, in 1 file: Bramble')
  await expect(part(page, /^New/).locator('[data-card=tile]')).toContainText('Nettle')
  await expect(part(page, /^Changed/)).toContainText('Orchard')
  await expect(part(page, /^Missing from goats.zip/)).toContainText('Hazel')
  await expect(part(page, /^Can’t be read/)).toContainText('pip.md')
  await expect(part(page, /^Not brought in/)).toContainText('notes/todo.txt')

  const button = bar(page).getByRole('button').last()
  await expect(bar(page)).toContainText('Choose which Weight to keep for Juniper first.')
  await expect(button).toBeDisabled()
  await expect(button).toHaveText('Add 1 goat and change 1')
  await pick.getByRole('radio', { name: /The file’s/ }).click()
  await expect(bar(page)).toContainText('Juniper changes too, since you keep the file’s Weight.')
  await expect(button).toHaveText('Add 1 goat and change 2')
  await pick.getByRole('radio', { name: /Here now/ }).click()
  await expect(bar(page)).toContainText('Juniper keeps the Weight it has here.')
  await expect(button).toHaveText('Add 1 goat and change 1')
  await pick.getByRole('radio', { name: /The file’s/ }).click()
  await page.getByRole('switch', { name: 'Move Hazel to the trash' }).click()
  await expect(button).toHaveText('Add 1 goat, change 2, and move 1 to the trash')
  await button.click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')
  const done = notice(page, 'Added 1 goat, changed 2, and moved 1 to the trash, from goats.zip.')
  await expect(done).toBeVisible()
  await expect(listed(page, 'Nettle')).toBeVisible()
  await expect(listed(page, 'Hazel')).toHaveCount(0)
  await expect.poll(() => weightOf(page, juniper)).toBe(14)

  await done.getByRole('button', { name: 'Undo' }).click()
  await expect(listed(page, 'Hazel')).toBeVisible()
  await expect(listed(page, 'Nettle')).toHaveCount(0)
  await expect.poll(() => weightOf(page, juniper)).toBe(15)
})

test('takes files dropped on the list, and offers to look again when something changed since', async ({ page }) => {
  const { juniper } = await goats(page)
  const files = await download(page)
  const text = files.get(pathOf(files, 'juniper'))!.replace('paddock: Top', 'paddock: Orchard')

  await drop(page, [['juniper.md', text]], 'dragover')
  await expect(page.getByText('Drop to bring it into Goats')).toBeVisible()
  await drop(page, [['juniper.md', text]])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring in juniper.md')
  await expect(part(page, /^Changed/)).toContainText('Orchard')

  const now = await (await page.request.get(`/api/v1/entries/${juniper.id}`)).json()
  const saved = await page.request.patch(`/api/v1/entries/${juniper.id}`, {
    data: { marker: now.marker, values: { weight: 16 } },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  await bar(page).getByRole('button', { name: 'Change 1 goat' }).click()
  await expect(bar(page)).toContainText('Something changed here since this was worked out, so nothing was brought in.')
  await bar(page).getByRole('button', { name: 'Look again' }).click()
  await expect(part(page, /^Changed/)).toContainText('16 kg')
})

test('refuses a whole zip with each reason, on a phone, with its buttons on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await goats(page)
  const unsafe = new Map<string, string>()
  for (let i = 0; i < 12; i++) {
    unsafe.set(`notes/Kid number ${i}.md`, 'a')
    unsafe.set(`notes/kid number ${i}.md`, 'b')
  }
  await choose(page, unsafe)
  const dialog = page.getByRole('dialog', { name: 'goats.zip can’t be brought in' })
  await expect(dialog).toContainText('Nothing from it was brought in.')
  await expect(dialog.getByRole('listitem')).toHaveCount(12)
  await expect(dialog.getByRole('button', { name: 'Choose another' })).toBeInViewport({ ratio: 1 })
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click()
  await expect(dialog).toBeHidden()
})

test('brings in on a phone, with the bar clear, and shows Undo after', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { juniper } = await goats(page)
  await choose(page, await changedOutside(page, juniper))
  await part(page, /^Choose which to keep/)
    .getByRole('radio', { name: /The file’s/ })
    .click()
  const button = bar(page).getByRole('button', { name: 'Add 1 goat and change 2' })
  await expect(button).toBeInViewport({ ratio: 1 })
  expect(await isOnTop(button)).toBe(true)
  await button.click()
  const done = notice(page, 'Added 1 goat and changed 2, from goats.zip.')
  await expect(done.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 })
  await done.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('main')).not.toContainText('Nettle')
})

/** Whether a press on its middle would reach it. */
const isOnTop = (button: Locator) =>
  button.evaluate(element => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })

/** Presses Tab until this has the focus. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate(element => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reached ${target}`)
}

test('works by keyboard alone', async ({ page }) => {
  // The browser has to be told to hand the window for choosing files to the test, which a key press can outrun.
  page.on('filechooser', () => {})
  const { juniper } = await goats(page)
  const files = await changedOutside(page, juniper)

  await tabTo(page, more(page))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Download as files' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByRole('button', { name: 'Choose files or a zip' }))
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')])
  await chooser.setFiles(await zipOf(files))

  const pick = part(page, /^Choose which to keep/)
  await tabTo(page, pick.getByRole('radio').first())
  await page.keyboard.press('Space')
  await expect(pick.getByRole('radio').first()).toBeChecked()
  await tabTo(page, page.getByRole('switch', { name: 'Move Hazel to the trash' }))
  await page.keyboard.press('Space')
  await tabTo(page, bar(page).getByRole('button', { name: 'Add 1 goat, change 2, and move 1 to the trash' }))
  await page.keyboard.press('Enter')
  await expect(notice(page, 'Added 1 goat').getByRole('button', { name: 'Undo' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(listed(page, 'Hazel')).toBeVisible()
})

test('gives someone who may only look the download alone', async ({ page, browser }) => {
  const { type } = await goats(page)
  const other = await invite(page, browser, 'Kim', { role: 'viewer', usual: 'view' })
  await other.goto(`/t/${type.key}`)
  await more(other).click()
  await expect(other.getByRole('menuitem')).toHaveText(['Download as files'])
  await other.keyboard.press('Escape')
  await drop(other, [['juniper.md', '---\nname: Juniper\n---\n']])
  await expect(notice(other, 'You may only look at Goats, so files can’t change them.')).toBeVisible()
  await expect(other.getByRole('dialog')).toHaveCount(0)
  await other.context().close()
})

test('shows many cards 50 at a time, and brings them all in', async ({ page }) => {
  await goats(page)
  const kids = Array.from({ length: 60 }, (_, i) => [`goats/kid-${i}.md`, `---\nname: Kid ${i}\n---\n`] as const)
  await choose(page, new Map(kids))
  const tiles = part(page, /^New/).locator('[data-card=tile]')
  await expect(tiles).toHaveCount(50)
  await part(page, /^New/).getByRole('button', { name: 'Show more' }).click()
  await expect(tiles).toHaveCount(60)
  await bar(page).getByRole('button', { name: 'Add 60 goats' }).click()
  await expect(page.getByRole('main')).toContainText('63 entries')
})

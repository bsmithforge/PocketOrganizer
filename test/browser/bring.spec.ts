// A list out as files and back in: Download as files and Bring in files in its "⋯" menu, files dropped on it, the page
// that shows what they would do, and Undo once it is done.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { pack } from '../../src/web/files/pack.ts'
import { inMemory } from '../server/zip-making.ts'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await removeTypes(page)
  await removeOthers(page)
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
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
  await expect(button).toHaveAccessibleName('Add 1 goat and change 1')
  await pick.getByRole('radio', { name: /The file’s/ }).click()
  await expect(bar(page)).toContainText('Juniper changes too, since you keep the file’s Weight.')
  await expect(button).toHaveAccessibleName('Add 1 goat and change 2')
  await pick.getByRole('radio', { name: /Here now/ }).click()
  await expect(bar(page)).toContainText('Juniper keeps the Weight it has here.')
  await expect(button).toHaveAccessibleName('Add 1 goat and change 1')
  await pick.getByRole('radio', { name: /The file’s/ }).click()
  await page.getByRole('switch', { name: 'Move Hazel to the trash' }).click()
  await expect(button).toHaveAccessibleName('Add 1 goat, change 2, and move 1 to the trash')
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

const nettle: [string, string] = ['nettle.md', '---\nname: Nettle\npaddock: Field\n---\n']
const undoItem = (page: Page, name = 'nettle.md') =>
  page.getByRole('menuitem', { name: `Undo bringing in ${name}`, exact: true })

/** Brings one new goat into the list, and waits until it is there. */
async function bringNettle(page: Page) {
  await drop(page, [nettle])
  await expect(bar(page)).toContainText('You can undo it for 10 minutes, in the “⋯” menu of Goats.')
  await bar(page).getByRole('button', { name: 'Add 1 goat' }).click()
  await expect(notice(page, 'Added 1 goat, from nettle.md.')).toBeVisible()
  await expect(listed(page, 'Nettle')).toBeVisible()
}

/** What the list's menu offers, which is closed again. */
async function offered(page: Page) {
  // One that was just used is gone first, and then a notice has taken the focus.
  await expect(page.getByRole('menu')).toHaveCount(0)
  // By key, which puts the focus in the menu, so that Escape closes that and nothing else.
  await more(page).press('Enter')
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  const names = await page.getByRole('menuitem').allTextContents()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  return names
}

test('offers Undo in the list’s menu after a reload, until it is undone', async ({ page }) => {
  await goats(page)
  await bringNettle(page)
  await page.reload()
  await more(page).click()
  await undoItem(page).click()
  await expect(notice(page, 'Undid bringing in nettle.md.')).toBeVisible()
  await expect(listed(page, 'Nettle')).toHaveCount(0)
  expect(await offered(page)).toEqual(['Download as files', 'Bring in files…'])
})

test('takes Undo out of the list’s menu after 10 minutes, and once the notice undid it', async ({ page }) => {
  await page.clock.install()
  await goats(page)
  await bringNettle(page)
  expect(await offered(page)).toContain('Undo bringing in nettle.md')
  await page.clock.fastForward('09:00')
  expect(await offered(page)).toContain('Undo bringing in nettle.md')
  await page.clock.fastForward('01:00')
  expect(await offered(page)).toEqual(['Download as files', 'Bring in files…'])

  await drop(page, [['fern.md', '---\nname: Fern\n---\n']])
  await bar(page).getByRole('button', { name: 'Add 1 goat' }).click()
  await notice(page, 'Added 1 goat, from fern.md.').getByRole('button', { name: /Undo/ }).click()
  await expect(listed(page, 'Fern')).toHaveCount(0)
  expect(await offered(page)).toEqual(['Download as files', 'Bring in files…'])
})

test('says when it can’t be undone any more, and then offers it no longer', async ({ page }) => {
  const { type } = await goats(page)
  await bringNettle(page)
  const { items } = await (await page.request.get(`/api/v1/entries?type=${type.id}`)).json()
  const { id, marker } = items.find((each: { title: string }) => each.title === 'Nettle')
  const saved = await page.request.patch(`/api/v1/entries/${id}`, { data: { marker, values: { weight: 9 } } })
  expect(saved.status(), await saved.text()).toBe(200)
  await page.reload()
  await more(page).click()
  await undoItem(page).click()
  await expect(
    notice(
      page,
      'Something that came in with nettle.md was changed or linked to since, so it can’t be undone any more.',
    ),
  ).toBeVisible()
  await expect(listed(page, 'Nettle')).toBeVisible()
  expect(await offered(page)).toEqual(['Download as files', 'Bring in files…'])
})

test('offers Undo to nobody else who signs in there', async ({ page, browser }) => {
  await goats(page)
  await bringNettle(page)
  const kim = await invite(page, browser, 'Kim', { role: 'editor', usual: 'edit' })
  await kim.context().close()
  const signedIn = await page.request.post('/api/v1/session', {
    data: { email: 'kim@example.com', password: 'another password' },
  })
  expect(signedIn.ok()).toBe(true)
  await page.goto('/t/goat')
  await expect(page.getByRole('link', { name: /Kim$/ })).toBeVisible()
  expect(await offered(page)).toEqual(['Download as files', 'Bring in files…'])
  // The one who brought it in still can.
  await openAsOwner(page)
  await page.goto('/t/goat')
  expect(await offered(page)).toContain('Undo bringing in nettle.md')
})

test('leaves nothing in the browser’s history that is over, and says why when someone still gets there', async ({
  page,
}) => {
  await goats(page)
  await drop(page, [nettle])
  await expect(bar(page).getByRole('button', { name: 'Add 1 goat' })).toBeEnabled()
  await bar(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')

  await drop(page, [nettle])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring in nettle.md')
  const address = page.url()
  await bar(page).getByRole('button', { name: 'Add 1 goat' }).click()
  await expect(notice(page, 'Added 1 goat')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Goats')

  await page.goto(address)
  await expect(page.getByRole('alert')).toContainText(
    'They go once they are brought in, when you cancel, and after an hour.',
  )
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring in files')
  await page.getByRole('main').getByRole('link', { name: 'Goats' }).click()
  await expect(listed(page, 'Nettle')).toBeVisible()
})

test('shows a name of its own on the card that gains it, as was chosen for it', async ({ page }) => {
  await goats(page)
  const files = await download(page)
  const its = pathOf(files, 'bramble')
  await drop(page, [['bramble.md', files.get(its)!.replace('paddock: Field', 'paddock: Field\ntemperament: Curious')]])
  const card = part(page, /^Changed 1/)
    .getByRole('listitem')
    .first()
  await expect(card).toContainText('temperament')
  await expect(card).toContainText('Curious')
  await expect(card).toContainText('Only on Bramble')
  const choice = page.getByRole('combobox', { name: 'What to do with temperament' })
  await choice.selectOption({ label: 'Add it to Goats, as short text' })
  await expect(card).toContainText('Added to Goats as a field')
  await expect(card).not.toContainText('Only on Bramble')
  await choice.selectOption({ label: 'Leave it out' })
  await expect(card).not.toContainText('temperament')
  await expect(card).toContainText('Nothing changes in it.')
})

test('says who wrote a note that a file brought in', async ({ page }) => {
  await goats(page)
  const log = [
    '  - { at: 2025-12-02 09:00, by: Alex Kim, text: Ate the fence }',
    '  - { at: 2025-12-01 09:00, by: Sam Lee, text: Arrived }',
  ]
  // Only a file that the app wrote says who wrote what.
  const top = 'type: goat\nid: 01a2c2e8-0be3-7000-997c-fba5c9e6fae8\nkey: fern\nname: Fern'
  await drop(page, [['fern.md', `---\n${top}\nlog:\n${log.join('\n')}\n---\n`]])
  await bar(page).getByRole('button', { name: 'Add 1 goat' }).click()
  await listed(page, 'Fern').click()
  const story = page.locator('[data-slot=story-item]')
  const theirs = story.filter({ hasText: 'Ate the fence' })
  await expect(theirs).toContainText('· Alex Kim, from a file')
  await expect(theirs).not.toContainText('Sam Lee')
  await expect(theirs.locator('[data-slot=story-by]')).toHaveAttribute('title', /^Brought in by Sam Lee, /)
  await expect(theirs.getByRole('button', { name: /^Change what Alex Kim wrote/ })).toBeVisible()
  // One that whoever brings it wrote is theirs, as always.
  await expect(story.filter({ hasText: 'Arrived' })).not.toContainText('from a file')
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

/** Drops a folder of this computer on the page. Only the browser itself can make one that can be walked through. */
async function dropFolder(page: Page, folder: string) {
  const session = await page.context().newCDPSession(page)
  const data = { items: [], files: [folder], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await session.send('Input.dispatchDragEvent', { type, x: 400, y: 400, data })
}

test('takes a download of everything dropped on a list, and only that list’s type', async ({ page }, info) => {
  await goats(page)
  const hens = await addType(page, {
    name: 'Hen',
    plural: 'Hens',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await addEntry(page, hens, { name: 'Dot' })
  await page.goto('/settings')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download everything' }).click(),
  ])
  const zip = info.outputPath('everything.zip')
  await file.saveAs(zip)
  await page.goto('/t/goat')
  await expect(more(page)).toBeVisible()
  const bytes = readFileSync(zip).toString('base64')
  await page.evaluate(bytes => {
    const data = new DataTransfer()
    const held = Uint8Array.from(atob(bytes), each => each.charCodeAt(0))
    data.items.add(new File([held], 'everything.zip', { type: 'application/zip' }))
    for (const type of ['dragover', 'drop'])
      document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
  }, bytes)
  await expect(review(page)).toContainText('This list holds goats only.')
  await expect(part(page, /^The same 3/)).toBeVisible()
  await expect(bar(page).getByRole('button', { name: 'Close' })).toBeVisible()
})

test('takes a folder dropped on a list, with the folders inside it', async ({ page }, info) => {
  const { type } = await goats(page)
  const folder = info.outputPath('herd')
  mkdirSync(`${folder}/new`, { recursive: true })
  writeFileSync(`${folder}/nettle.md`, '---\nname: Nettle\npaddock: Field\n---\n')
  writeFileSync(`${folder}/new/clover.md`, '---\nname: Clover\n---\n')
  await dropFolder(page, folder)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring in herd')
  await bar(page).getByRole('button', { name: 'Add 2 goats' }).click()
  await expect(listed(page, 'Nettle')).toBeVisible()
  await expect(listed(page, 'Clover')).toBeVisible()
  const { items } = await (await page.request.get(`/api/v1/entries?type=${type.id}`)).json()
  expect(items).toHaveLength(5)
})

test('knows one downloaded file dropped by itself, and offers none of what says so as fields', async ({ page }) => {
  await goats(page)
  const files = await download(page)
  const file = files.get(pathOf(files, 'juniper'))!
  expect(file).toMatch(/^type: /m)

  for (const [text, is] of [
    [file, /^The same 1/],
    [file.replace('weight: 13', 'weight: 14'), /^Changed 1/],
  ] as const) {
    await page.goto('/t/goat')
    await expect(more(page)).toBeVisible()
    await drop(page, [['juniper.md', text]])
    await expect(part(page, is)).toBeVisible()
    await expect(part(page, /^Not in/)).toHaveCount(0)
    await expect(part(page, /^New/)).toHaveCount(0)
  }
})

test('chooses a clash in the second language’s file, and brings it in', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const type = await addType(page, {
    name: 'Goat',
    plural: 'Goats',
    languages: true,
    language: 'en',
    fields: [
      { name: 'Name', kind: 'text', title: true, perLanguage: true },
      { name: 'Story', kind: 'long_text', perLanguage: true },
    ],
  })
  const goat = await addEntry(page, type, { name: 'Juniper', story: 'Born here' })
  const read = async () => (await page.request.get(`/api/v1/entries/${goat.id}?language=fr`)).json()
  const writeFrench = async (story: string) => {
    const { marker } = await read()
    const done = await page.request.patch(`/api/v1/entries/${goat.id}?language=fr`, {
      data: { marker, values: { name: 'Genièvre', story } },
    })
    expect(done.status(), await done.text()).toBe(200)
  }
  await writeFrench('Née ici')
  await page.goto('/t/goat')
  const files = await download(page)
  const its = [...files.keys()].find(path => path.endsWith('/fr.md'))!
  files.set(its, files.get(its)!.replace('Née ici', 'Née là-bas'))
  await writeFrench('Née ailleurs')

  await choose(page, files)
  const clash = part(page, /^Choose which to keep/).getByRole('radiogroup')
  await expect(clash).toContainText('Story (French)')
  const add = bar(page).getByRole('button', { name: /^Change 1/ })
  await expect(bar(page)).toContainText('Story (French)')
  await clash.getByText('Née là-bas').click()
  await expect(add).toBeEnabled()
  await add.click()
  await expect.poll(async () => (await read()).values.story).toBe('Née là-bas')
})

test('says why a download can’t be made, and saves no file', async ({ page }) => {
  await goats(page)
  let saved = 0
  page.on('download', () => saved++)
  await page.route('**/api/v1/export*', route =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ errors: [{ code: 'not_allowed', message: 'No.' }] }),
    }),
  )
  for (const from of ['list', 'settings']) {
    if (from === 'list') {
      await more(page).click()
      await page.getByRole('menuitem', { name: 'Download as files' }).click()
    } else {
      await page.goto('/settings')
      await page.getByRole('button', { name: 'Download everything' }).click()
    }
    await expect(notice(page, "You don't have permission to do this.")).toBeVisible()
  }
  expect(saved).toBe(0)
})

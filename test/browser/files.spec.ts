import { expect, type Locator, type Page, test } from '@playwright/test'
import { addOwn, line, reach } from './lines.ts'
import { addEntry, addType, invite, openAsOwner, removeOthers, removeTypes } from './people.ts'

let type: { id: string }
test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  type = await addType(page, goat)
})
test.afterEach(async ({ page }) => {
  await removeOthers(page)
  await removeTypes(page)
})

interface Sample {
  name: string
  mimeType: string
  buffer: Buffer
}

const goat = {
  name: 'Goat',
  plural: 'Goats',
  fields: [
    { name: 'Name', kind: 'text', title: true },
    { name: 'Photo', kind: 'file' },
    { name: 'Papers', kind: 'file', many: true },
    { name: 'Growth', kind: 'file', running: true },
    { name: 'Story', kind: 'rich_text' },
  ],
}
const story = (page: Page) => page.getByRole('textbox', { name: 'Story' })
const note = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true })
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
/** The button that chooses a file: it says both what the field is called and what it does. */
const adder = (page: Page | Locator, field: string) =>
  page.getByRole('button', { name: new RegExp(`^${field}:? (Choose|Add)`) })
/** The picture of a file in the line of its field, where the one on the face of the entry is not meant. */
const about = (page: Page, field: string, name: string) => button(line(page, field), `About ${name}`)
const shows = (page: Page | Locator) => page.getByRole('textbox', { name: 'What does it show?' })
/** Beside a picture that was just chosen in a field, where it reads as something to add if you like. */
const described = (page: Page | Locator) => page.getByRole('textbox', { name: 'What it shows, if you like' })
/** An empty field for files asks for them at once. */
const pill = (page: Page, field: string) => button(page, `Add ${field}`)
/** Without those that the editor adds for itself. */
const picturesIn = (text: Locator) => text.locator('img[src]')

const words = (name: string): Sample => ({ name, mimeType: 'text/plain', buffer: Buffer.from(`This is ${name}`) })
/** A real picture: part of what is on screen. */
const picture = async (page: Page, name: string, width = 400): Promise<Sample> => ({
  name,
  mimeType: 'image/png',
  buffer: await page.screenshot({ clip: { x: 0, y: 0, width, height: 300 } }),
})
/** Twenty seconds of silence. */
function sound(name: string): Sample {
  const [rate, size] = [8000, 8000 * 20]
  const buffer = Buffer.alloc(44 + size, 128)
  buffer.write('RIFF')
  buffer.writeUInt32LE(36 + size, 4)
  buffer.write('WAVEfmt ', 8)
  for (const [at, value] of [
    [16, 16],
    [24, rate],
    [28, rate],
    [40, size],
  ] as const)
    buffer.writeUInt32LE(value, at)
  for (const [at, value] of [
    [20, 1],
    [22, 1],
    [32, 1],
    [34, 8],
  ] as const)
    buffer.writeUInt16LE(value, at)
  buffer.write('data', 36)
  return { name, mimeType: 'audio/wav', buffer }
}

async function upload(page: Page, { name, buffer }: Sample): Promise<string> {
  const answer = await page.request.post(`/api/v1/files?name=${encodeURIComponent(name)}`, { data: buffer })
  expect(answer.status(), await answer.text()).toBe(201)
  return (await answer.json()).id
}

/** Opens a new goat with these values. */
async function open(page: Page, values: object = {}) {
  const { id } = await addEntry(page, type, { name: 'Juniper', ...values })
  await page.goto(`/entries/${id}`)
  await expect(note(page)).toBeVisible()
  await expect(story(page)).toBeVisible()
  return id as string
}

const read = async (page: Page, id: string) => (await page.request.get(`/api/v1/entries/${id}`)).json()
/** Waits for what is saved, because that happens a little after the last change. */
const expectStory = (page: Page, id: string, text: string | RegExp) =>
  expect
    .poll(async () => (await read(page, id)).values.story, { timeout: 8000 })
    .toEqual(typeof text === 'string' ? text : expect.stringMatching(text))
const expectFiles = (page: Page, id: string, names: string[]) =>
  expect
    .poll(async () => (await read(page, id)).files.map((each: { name: string }) => each.name), { timeout: 8000 })
    .toEqual(names)

async function choose(page: Page, press: Locator, files: Sample | Sample[]) {
  const chooser = page.waitForEvent('filechooser')
  await press.click()
  await (await chooser).setFiles(files)
}

/** As if these were copied or dragged from another program. Says whether the page took care of it. */
const give = (target: Locator, how: 'drop' | 'paste', files: Sample[], text: Record<string, string> = {}) =>
  target.evaluate(
    (element, { how, files, text }) => {
      const data = new DataTransfer()
      for (const { name, type, content } of files)
        data.items.add(new File([Uint8Array.from(atob(content), each => each.charCodeAt(0))], name, { type }))
      for (const [type, value] of Object.entries(text)) data.setData(type, value)
      const { x, y } = element.getBoundingClientRect()
      const about = { bubbles: true, cancelable: true, clientX: x + 3, clientY: y + 3 }
      if (how === 'paste') return !element.dispatchEvent(new ClipboardEvent('paste', { ...about, clipboardData: data }))
      element.dispatchEvent(new DragEvent('dragover', { ...about, dataTransfer: data }))
      return !element.dispatchEvent(new DragEvent('drop', { ...about, dataTransfer: data }))
    },
    {
      how,
      text,
      files: files.map(each => ({ name: each.name, type: each.mimeType, content: each.buffer.toString('base64') })),
    },
  )

/** Keeps files on their way until the function that this gives is called. */
async function hold(page: Page) {
  let go = () => {}
  const wait = new Promise<void>(done => {
    go = done
  })
  await page.route('**/api/v1/files?name=*', async route => {
    await wait
    await route.continue()
  })
  return () => go()
}

test('a picture is chosen before an entry is saved, described, replaced and taken out', async ({ page }) => {
  await page.goto('/entries/new?type=goat')
  await choose(page, pill(page, 'Photo'), await picture(page, 'snow.png'))
  await described(page).fill('A goat in the snow')
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Name' }).fill('Fern')
  await page.waitForURL(/entries\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').at(-1)!
  await expectFiles(page, id, ['snow.png'])

  await page.reload()
  await about(page, 'Photo', 'A goat in the snow').click()
  await expect(shows(page)).toHaveValue('A goat in the snow')
  await page.keyboard.press('Escape')
  await button(page, 'Change Photo').click()
  await choose(page, adder(page, 'Photo'), await picture(page, 'barn.png'))
  await expectFiles(page, id, ['barn.png'])
  await button(page, 'Take out barn.png').click()
  await expectFiles(page, id, [])
})

test('several files each arrive once, in order', async ({ page }) => {
  const id = await open(page)
  const names = ['one.txt', 'two.txt', 'three.txt', 'four.txt', 'five.txt']
  await choose(page, pill(page, 'Papers'), names.map(words))
  await expect(button(page, 'Take out five.txt').first()).toBeVisible()
  await expectFiles(page, id, names)
})

test('a file that is refused says why, and one that did not arrive can be tried again', async ({ page }) => {
  const id = await open(page)
  const add = adder(page, 'Papers')
  await choose(page, pill(page, 'Papers'), { ...words('plan.svg'), mimeType: 'image/svg+xml' })
  await expect(page.getByText('This kind of file can run as a program or a script')).toBeVisible()
  await button(page, 'Take out plan.svg').click()
  await choose(page, add, { ...words('nothing.txt'), buffer: Buffer.alloc(0) })
  await expect(page.getByText('This file is empty.')).toBeVisible()
  await button(page, 'Take out nothing.txt').click()

  await page.route('**/api/v1/files?name=*', route => route.abort())
  await choose(page, add, words('hay.txt'))
  await expect(page.getByText("The server can't be reached.")).toBeVisible()
  await page.unroute('**/api/v1/files?name=*')
  await button(page, 'Try hay.txt again').click()
  await expectFiles(page, id, ['hay.txt'])
})

test('files that follow each other, or one that failed, each arrive once', async ({ page }) => {
  const id = await open(page)
  const add = adder(page, 'Papers')
  await choose(page, pill(page, 'Papers'), ['a.txt', 'b.txt'].map(words))
  await expect(button(page, 'Take out b.txt')).toBeVisible()
  await choose(page, add, words('c.txt'))
  await expectFiles(page, id, ['a.txt', 'b.txt', 'c.txt'])

  // The first of two fails, the second still goes, and trying the first again doesn't send the second again.
  let sent = 0
  await page.route('**/api/v1/files?name=*', route => (++sent === 1 ? route.abort() : route.continue()))
  await choose(page, add, ['d.txt', 'e.txt'].map(words))
  await expect(button(page, 'Take out e.txt')).toBeVisible()
  await expect(page.getByText("The server can't be reached.")).toBeVisible()
  // A file that only failed doesn't hold anyone back.
  let asked = 0
  page.on('dialog', each => {
    asked++
    void each.dismiss()
  })
  await page.getByRole('link', { name: 'Goats' }).last().click()
  await expect(page).toHaveURL(/\/t\/goat/)
  expect(asked).toBe(0)
  await page.goBack()
  await expect(note(page)).toBeVisible()
  await expectFiles(page, id, ['a.txt', 'b.txt', 'c.txt', 'e.txt'])
})

test('a file that is refused, empty or too large can only be left out', async ({ page }) => {
  await open(page)
  const [svg, empty, large] = [
    { ...words('plan.svg'), mimeType: 'image/svg+xml' },
    { ...words('nothing.txt'), buffer: Buffer.alloc(0) },
    { ...words('big.bin'), buffer: Buffer.alloc(26 * 1024 * 1024) },
  ]
  await choose(page, pill(page, 'Papers'), [svg, empty, large])
  await expect(page.getByText(/Up to 25 MB/).first()).toBeVisible()
  await expect(page.getByText('A file can have up to 25 MB.')).toBeVisible()
  await expect(button(page, 'Take out plan.svg')).toBeVisible()
  await expect(button(page, 'Take out nothing.txt')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Try / })).toHaveCount(0)
})

test('a running field keeps every picture', async ({ page }) => {
  const id = await open(page)
  for (const name of ['may.png', 'june.png']) {
    await reach(page, 'Growth')
    await choose(page, button(page, 'New value of Growth: Choose a file'), await picture(page, name))
    await expect(page.getByText(name)).toBeVisible()
    // The text below has a button with this name too.
    await button(page, 'Add').first().click()
    await expectFiles(page, id, [name])
  }
  await expect(page.getByRole('button', { name: 'All 2 values' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Story' }).getByRole('button', { name: /^About/ })).toHaveCount(2)
})

test('a file goes into the text while writing goes on, and opens again as it was', async ({ page }) => {
  const id = await open(page, { story: 'One\n\nTwo' })
  const arrive = await hold(page)
  // Asked for early: Playwright starts to catch the chooser a moment after this call, and a key pressed right away can beat it.
  const chooser = page.waitForEvent('filechooser')
  await story(page).getByText('One').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' /photo')
  // On a slow machine Enter could arrive before the menu, and start a new line instead.
  await expect(page.getByRole('listbox', { name: 'Add' }).getByRole('option')).toHaveText(['Picture or file'])
  await page.keyboard.press('Enter')
  await (await chooser).setFiles(await picture(page, 'snow.png'))
  await expect(story(page).getByText('snow.png …')).toBeVisible()
  await page.keyboard.type('and more')
  arrive()
  await expect(picturesIn(story(page))).toHaveCount(1)
  await shows(page).fill('A [goat]')
  await page.keyboard.press('Enter')
  await expect(shows(page)).toHaveCount(0)
  await expectStory(page, id, /^One and more\n\n!\[A \\\[goat\\\]\]\(file:[0-9a-f-]{36}\)\n\nTwo$/)

  // Anything but a picture becomes a link, here before the part it was dropped on.
  await give(story(page).getByText('Two'), 'drop', [sound('bleat.wav')])
  await expect(story(page).getByRole('link', { name: 'bleat.wav' })).toBeVisible()
  await expectStory(page, id, /\)\n\n\[bleat\.wav\]\(file:[0-9a-f-]{36}\)\n\nTwo$/)

  await page.reload()
  await picturesIn(story(page)).click()
  const box = page.getByRole('dialog', { name: 'Picture' })
  await expect(shows(box)).toHaveValue('A [goat]')
  await shows(box).fill('Fern')
  await page.keyboard.press('Enter')
  await expectStory(page, id, /^One and more\n\n!\[Fern\]/)
  await page.keyboard.press('ControlOrMeta+z')
  await expectStory(page, id, /^One and more\n\n!\[A \\\[goat\\\]\]/)
})

test('pasting takes the words from Word, and leaves out pictures of other websites', async ({ page }) => {
  const id = await open(page)
  await story(page).click()
  const look = await picture(page, 'image.png')
  await give(story(page), 'paste', [look], { 'text/html': '<p>Feed twice</p>', 'text/plain': 'Feed twice' })
  await expectStory(page, id, 'Feed twice')
  await page.keyboard.press('ControlOrMeta+a')
  await give(story(page), 'paste', [], { 'text/html': '<p>Hay <img src="https://example.com/hay.png"></p>' })
  await expect(page.getByText('1 picture was left out')).toBeVisible()
  await expectStory(page, id, 'Hay')
  // A picture that is copied by itself comes with its address, and is meant.
  await give(story(page), 'paste', [look], { 'text/html': '<img src="https://example.com/hay.png">' })
  await expectStory(page, id, /^Hay\n\n!\[\]\(file:/)
})

test('a note waits for its picture', async ({ page }) => {
  await open(page)
  const arrive = await hold(page)
  await note(page).click()
  await page.keyboard.type('Look')
  await give(note(page), 'paste', [await picture(page, 'snow.png')])
  await expect(button(page, 'Stop uploading snow.png')).toBeVisible()
  await expect(button(page, 'Add note')).toBeDisabled()
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(note(page)).toContainText('Look')
  arrive()
  await shows(page).fill('Fern')
  // This answers the question, and doesn't send the note yet.
  await page.keyboard.press('Enter')
  await expect(note(page)).toContainText('Look')
  await button(page, 'Add note').click()
  await expect(page.getByRole('region', { name: 'Story' }).getByRole('listitem').getByRole('img')).toHaveAccessibleName(
    'Fern',
  )
})

test('someone who can only look sees pictures, plays sound, and changes nothing', async ({ page, browser }) => {
  const [snow, bleat] = [await upload(page, await picture(page, 'snow.png')), await upload(page, sound('bleat.wav'))]
  await page.request.patch(`/api/v1/files/${snow}`, { data: { description: 'A goat in the snow' } })
  const id = await open(page, { photo: [snow], story: `[Listen](file:${bleat})` })
  const al = await invite(page, browser, 'Al', {})
  const refused: string[] = []
  al.on('console', each => each.text().includes('Content Security Policy') && refused.push(each.text()))
  await al.goto(`/entries/${id}`)
  const player = al.locator('audio')
  const at = await player.evaluate(async (audio: HTMLAudioElement) => {
    audio.muted = true
    await audio.play()
    audio.pause()
    const jumped = new Promise(done => audio.addEventListener('seeked', done, { once: true }))
    audio.currentTime = 15
    await jumped
    return audio.currentTime
  })
  expect(at).toBeCloseTo(15, 0)

  await about(al, 'Photo', 'A goat in the snow').click()
  const box = al.getByRole('dialog', { name: 'snow.png' })
  await expect(box.getByRole('link', { name: 'Juniper' })).toBeVisible()
  await expect(box.getByRole('textbox')).toHaveCount(0)
  await expect(button(box, 'Delete for good')).toHaveCount(0)
  const download = al.waitForEvent('download')
  await button(box, 'Download').click()
  expect((await download).suggestedFilename()).toBe('snow.png')
  const tab = al.waitForEvent('popup')
  await button(box, 'Open').click()
  await expect.poll(async () => (await tab).evaluate(() => document.images[0]?.naturalWidth)).toBe(400)
  expect(refused).toEqual([])
  await al.context().close()
})

test('keys in the window about a file do nothing to what is behind it', async ({ page }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  const id = await open(page, { photo: [snow] })
  await about(page, 'Photo', 'snow.png').click()
  const box = page.getByRole('dialog', { name: 'snow.png' })
  await box.getByRole('textbox', { name: 'Name' }).fill('winter')
  await page.keyboard.press('Enter')
  const renamed = page.getByRole('dialog', { name: 'winter.png', exact: true })
  await expect(renamed).toBeVisible()
  await button(renamed, 'Delete for good').click()
  const sure = page.getByRole('dialog', { name: 'Delete winter.png for good?' })
  await expect(sure).toContainText('It will disappear from 1 entry that uses it.')
  await page.keyboard.press('Escape')
  await expect(sure).toHaveCount(0)
  await expect(renamed).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(renamed).toHaveCount(0)
  await expect(about(page, 'Photo', 'winter.png')).toBeFocused()
  await expectFiles(page, id, ['winter.png'])
})

test('a file dropped on the window about another one changes nothing behind it', async ({ page }) => {
  await open(page, { photo: [await upload(page, await picture(page, 'snow.png'))] })
  await about(page, 'Photo', 'snow.png').click()
  const box = page.getByRole('dialog', { name: 'snow.png' })
  await expect(box.getByRole('link', { name: 'Juniper' })).toBeVisible()
  let sent = 0
  page.on('request', each => {
    if (each.url().includes('/files?name=')) sent++
  })
  await give(box.getByRole('heading', { name: 'snow.png' }), 'drop', [words('other.txt')])
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await button(page, 'Change Photo').click()
  await expect(button(page, 'Take out snow.png')).toBeVisible()
  expect(sent).toBe(0)
})

test('words typed about a file are kept when its window closes', async ({ page }) => {
  await open(page, { photo: [await upload(page, await picture(page, 'snow.png'))] })
  await about(page, 'Photo', 'snow.png').click()
  await shows(page.getByRole('dialog')).fill('Snow')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await about(page, 'Photo', 'Snow').click()
  await expect(shows(page)).toHaveValue('Snow')
})

test('a file that is deleted for good disappears from everything that is open', async ({ page }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  const id = await open(page, { photo: [snow], growth: [snow], story: `Hi\n\n![Fern](file:${snow})` })
  await button(page, 'About snow.png').first().click()
  await button(page, 'Delete for good').click()
  await button(page.getByRole('dialog', { name: 'Delete snow.png for good?' }), 'Delete for good').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, 'About snow.png')).toHaveCount(0)
  await story(page).getByText('Hi').click()
  await page.keyboard.type('!')
  await expectStory(page, id, /^(Hi!|!Hi|H!i)/)
  await expect(story(page).getByText('No longer here: Fern')).toBeVisible()
})

test('a file stays off a form that is only tried out, and off the rest of the page', async ({ page }) => {
  await open(page)
  const sent: string[] = []
  page.on('request', each => each.url().includes('/files?name=') && sent.push(each.url()))
  // Without this, the browser would open the file instead of the page. Here it fits two fields, so it asks which,
  // and nothing is sent yet: where it goes is in thrown.spec.ts.
  expect(await give(page.getByRole('heading', { name: 'Story' }), 'drop', [words('hay.txt')])).toBe(true)
  await expect(page.getByRole('dialog', { name: 'Where does it go?' })).toBeVisible()
  // Once a type is saved, Try the form opens a new entry of it. Before, it is only tried out.
  await page.goto('/types/new?from=person')
  await button(page, 'Try the form').click()
  const form = page.getByRole('dialog')
  await form.getByRole('button', { name: 'Photo Empty' }).click()
  await expect(adder(form, 'Photo')).toBeDisabled()
  await give(adder(form, 'Photo'), 'drop', [words('hay.txt')])
  await give(form.getByRole('textbox', { name: 'Bio' }), 'paste', [await picture(page, 'snow.png')])
  await expect(form.getByText('hay.txt')).toHaveCount(0)
  expect(sent).toEqual([])
})

test('leaving asks first while a file is on its way', async ({ page }) => {
  const id = await open(page)
  const arrive = await hold(page)
  await choose(page, pill(page, 'Papers'), words('hay.txt'))
  const asked = page.waitForEvent('dialog')
  const leave = page.getByRole('link', { name: 'Goats' }).last().click()
  expect((await asked).message()).toContain('A file is still on its way.')
  await (await asked).dismiss()
  await leave
  await expect(page).toHaveURL(new RegExp(id))
  arrive()
  await expectFiles(page, id, ['hay.txt'])
})

test('a list is filtered by whether there is a file', async ({ page }) => {
  await addEntry(page, type, { name: 'Fern', photo: [await upload(page, words('hay.txt'))] })
  await addEntry(page, type, { name: 'Moss' })
  await page.goto('/t/goat')
  await button(page, 'Filter').click()
  const first = page.getByRole('group', { name: 'Condition 1' })
  await first.getByLabel('Field').selectOption('Photo')
  await first.getByLabel('How to compare').selectOption('is empty')
  await expect(page.getByRole('cell', { name: 'Moss', exact: true })).toBeVisible()
  await expect(page.getByText('Fern')).toHaveCount(0)
  await first.getByLabel('How to compare').selectOption('is filled in')
  await expect(page.getByText('Fern')).toBeVisible()
  await expect(page.getByText('Moss')).toHaveCount(0)
})

test('nothing moves when a picture arrives', async ({ page, browser }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  const id = await open(page, { photo: [snow], growth: [snow], story: `![Fern](file:${snow})` })
  const al = await invite(page, browser, 'Al', {})
  let arrive = () => {}
  const wait = new Promise<void>(done => {
    arrive = done
  })
  await al.route('**/content', async route => {
    await wait
    await route.continue()
  })
  await al.goto(`/entries/${id}`, { waitUntil: 'domcontentloaded' })
  await expect(al.getByRole('img', { name: 'Fern' })).toBeAttached()
  const log = al.getByRole('heading', { name: 'Story' })
  const before = (await log.boundingBox())!.y
  arrive()
  await expect
    .poll(() => al.evaluate(() => [...document.images].every(each => each.complete && each.naturalWidth)))
    .toBe(true)
  expect((await log.boundingBox())!.y).toBeCloseTo(before, 0)
  await al.context().close()
})

test('words about a picture are kept after Escape, also while they are still being saved', async ({ page }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  const id = await open(page, { photo: [snow], story: `Hi\n\n![](file:${snow})\n\nEnd` })
  await page.route('**/api/v1/files/*', async route => {
    if (route.request().method() === 'PATCH') await new Promise(done => setTimeout(done, 800))
    await route.continue()
  })
  await button(page, 'About snow.png').first().click()
  const box = page.getByRole('dialog', { name: 'snow.png' })
  await shows(box).fill('one')
  await page.keyboard.press('Enter')
  await page.keyboard.type(' two')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await read(page, id)).files[0].description, { timeout: 8000 }).toBe('one two')
  await page.unroute('**/api/v1/files/*')

  await page.reload()
  await picturesIn(story(page)).click()
  const small = page.getByRole('dialog', { name: 'Picture' })
  await shows(small).fill('Fern')
  await page.keyboard.press('Escape')
  await expect(small).toHaveCount(0)
  await expectStory(page, id, /!\[Fern\]\(file:/)
})

test('files pasted one after the other end up below each other, where the cursor was', async ({ page }) => {
  const id = await open(page, { story: 'One\n\nTwo' })
  await page.route('**/api/v1/files?name=*', async route => {
    await new Promise(done => setTimeout(done, 300))
    await route.continue()
  })
  const arrived = (count: number) => expect(picturesIn(story(page))).toHaveCount(count)
  const names = async () => {
    const { files, values } = await read(page, id)
    const nameOf = new Map<string, string>(files.map((each: { id: string; name: string }) => [each.id, each.name]))
    return String(values.story).replace(/!\[[^\]]*\]\(file:([0-9a-f-]+)\)/g, (_, file) => `<${nameOf.get(file)}>`)
  }
  await story(page).getByText('One').click()
  await page.keyboard.press('End')
  await give(story(page), 'paste', [await picture(page, 'a.png', 300)])
  await arrived(1)
  await give(story(page), 'paste', [await picture(page, 'b.png', 310)])
  await arrived(2)
  // Typing in between, and undoing, leave the next one in its place.
  await page.keyboard.type(' more')
  await give(story(page), 'paste', [await picture(page, 'c.png', 320)])
  await arrived(3)
  await expect.poll(names, { timeout: 8000 }).toBe('One more\n\n<a.png>\n\n<b.png>\n\n<c.png>\n\nTwo')

  await story(page).getByText('Two').click()
  await page.keyboard.press('End')
  await give(story(page), 'paste', [await picture(page, 'd.png', 330)])
  await arrived(4)
  await page.keyboard.press('ControlOrMeta+z')
  await give(story(page), 'paste', [await picture(page, 'e.png', 340)])
  await arrived(4)
  await expect.poll(names, { timeout: 8000 }).toBe('One more\n\n<a.png>\n\n<b.png>\n\n<c.png>\n\nTwo\n\n<e.png>')
})

test('a picture in the text is reached with Tab and left again with the keyboard', async ({ page }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  const id = await open(page, { story: `One\n\n![](file:${snow})\n\nTwo` })
  const small = page.getByRole('dialog', { name: 'Picture' })
  const select = async () => {
    await story(page).getByText('One').click()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(small).toBeVisible()
  }
  await select()
  await page.keyboard.press('Tab')
  await expect(shows(small)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(small.getByRole('button', { name: 'Remove' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(story(page)).toBeFocused()
  for (const key of ['Escape', 'Enter']) {
    await page.keyboard.press('Escape')
    await select()
    await page.keyboard.press('Tab')
    await page.keyboard.type('Fern')
    await page.keyboard.press(key)
    await expect(story(page)).toBeFocused()
    await expect(small).toHaveCount(0)
  }
  await expectStory(page, id, /!\[FernFern\]/)

  // Links share this window, and Tab keeps its meaning in a list.
  const list = await open(page, { story: '- [one](https://one.example)\n- [two](https://two.example)\n' })
  await page.goto(`/entries/${list}`)
  await story(page).getByRole('link', { name: 'two' }).click()
  await page.keyboard.press('Tab')
  await expect(story(page).locator('ul ul')).toHaveCount(1)
  await expect(story(page)).toBeFocused()
  await page.reload()
  await story(page).getByRole('link', { name: 'one' }).click()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('dialog', { name: 'Link' }).getByRole('link')).toBeFocused()
})

test('the focus stays when a file is taken out, left out or asked about', async ({ page }) => {
  const snow = await upload(page, await picture(page, 'snow.png'))
  await open(page, { photo: [snow], story: 'One' })
  await button(page, 'Change Photo').click()
  await button(page, 'Take out snow.png').click()
  await expect(adder(page, 'Photo')).toBeFocused()
  await page.route('**/api/v1/files?name=*', route => route.abort())
  await choose(page, pill(page, 'Papers'), words('hay.txt'))
  await button(page, 'Take out hay.txt').click()
  await expect(adder(page, 'Papers')).toBeFocused()
  await page.unroute('**/api/v1/files?name=*')

  await story(page).getByText('One').click()
  await page.keyboard.press('End')
  for (const [name, answer] of [
    ['a.png', () => button(page, 'Not now').click()],
    [
      'b.png',
      async () => {
        await shows(page).fill('B')
        await page.keyboard.press('Enter')
      },
    ],
  ] as const) {
    await give(story(page), 'paste', [await picture(page, name, name === 'a.png' ? 300 : 310)])
    await expect(shows(page)).toBeVisible()
    await answer()
    await expect(story(page)).toBeFocused()
  }
})

test('the button that chooses a file is named after its field, in a log value and an extra field too', async ({
  page,
}) => {
  await open(page)
  // An empty field for files asks for them at once, and its line shows only once something is chosen.
  const chooser = page.waitForEvent('filechooser')
  await pill(page, 'Photo').click()
  expect((await chooser).isMultiple()).toBe(false)
  await expect(adder(page, 'Photo')).toHaveCount(0)
  await choose(page, pill(page, 'Papers'), words('hay.txt'))
  await expect(page.getByRole('button', { name: 'Papers: Add files' })).toBeVisible()
  await reach(page, 'Growth')
  await expect(page.getByRole('button', { name: 'New value of Growth: Choose a file' })).toBeVisible()
  await addOwn(page, 'Vet bill')
  await page.getByLabel('Kind of Vet bill').selectOption({ label: 'Image or file' })
  await expect(page.getByRole('button', { name: /^Vet bill.*(Choose a file|Add files)$/ })).toBeVisible()
})

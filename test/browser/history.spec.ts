import { type Browser, expect, type Locator, type Page, test } from '@playwright/test'
import { fromMenu, line } from './lines.ts'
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

const goat = {
  name: 'Goat',
  plural: 'Goats',
  fields: [
    { name: 'Name', kind: 'text', title: true },
    { name: 'Stage', kind: 'choice', options: [{ name: 'Kid' }, { name: 'Grown' }] },
    { name: 'Born', kind: 'date' },
    { name: 'Traits', kind: 'tags' },
    { name: 'Papers', kind: 'file', many: true },
    { name: 'Herd', kind: 'link', to: ['self'], many: true },
    { name: 'Story', kind: 'rich_text' },
  ],
}
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const story = (page: Page) => page.getByRole('textbox', { name: 'Story' })
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()
/** One for each version, without what is inside them. */
const versions = (page: Page, name = 'Juniper') =>
  page.getByRole('list', { name: `Earlier versions of ${name}` }).locator(':scope > li')
/** What a version says about what changed. */
const said = (version: Locator) => version.getByRole('listitem')
const restore = (page: Page) => button(page, 'Go back to this version')
const marks = (page: Page) => page.getByRole('main').locator('ins, del')

const read = async (page: Page, id: string) => (await page.request.get(`/api/v1/entries/${id}`)).json()
/** Changes an entry without using the form. */
async function change(page: Page, id: string, data: { values?: object; extra?: object[] }) {
  const { marker } = await read(page, id)
  const answer = await page.request.patch(`/api/v1/entries/${id}`, { data: { marker, ...data } })
  expect(answer.status(), await answer.text()).toBe(200)
  return answer.json()
}
/** What one person writes in a row is one version, so it takes a second one to get more of them. */
const inviteJo = (page: Page, browser: Browser) => invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
/** A goat that Sam added with the first text, and Jo changed to the second. */
async function changedStory(page: Page, browser: Browser, was: string, now: string) {
  const { id } = await addEntry(page, type, { name: 'Juniper', story: was })
  const jo = await inviteJo(page, browser)
  await change(jo, id, { values: { story: now } })
  return { id: id as string, jo }
}
async function openVersion(page: Page, id: string, at: number) {
  await page.goto(`/entries/${id}/history`)
  await versions(page).nth(at).getByRole('link').click()
  await expect(page.getByRole('navigation', { name: 'Earlier versions' })).toBeVisible()
}
async function upload(page: Page, name: string, data: Buffer = Buffer.from(`This is ${name}`)): Promise<string> {
  const answer = await page.request.post(`/api/v1/files?name=${name}`, { data })
  expect(answer.status(), await answer.text()).toBe(201)
  return (await answer.json()).id
}

test('what is written is found in the list, and the way leads back', async ({ page, browser }) => {
  await page.goto('/entries/new?type=goat')
  await expect(page.getByRole('textbox', { name: /^Name/ })).toBeFocused()
  await page.keyboard.type('Juniper')
  await page.waitForURL(/entries\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').at(-1)!
  // Going away at once still saves first.
  await story(page).fill('Likes hay')
  await fromMenu(page, 'See earlier versions')
  await expect(page.getByRole('heading', { name: 'Earlier versions', level: 1 })).toBeVisible()
  await expect(versions(page)).toHaveCount(1)
  await expect(versions(page)).toContainText('Sam Lee')
  await expect(versions(page)).toContainText('Now')
  await expect(versions(page)).toContainText('First version')
  expect((await read(page, id)).values.story).toBe('Likes hay')

  const jo = await inviteJo(page, browser)
  await jo.goto(`/entries/${id}`)
  await story(jo).fill('Likes oats')
  await saved(jo)
  await page.getByRole('link', { name: 'Juniper' }).click()
  await expect(story(page)).toHaveText('Likes oats')
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(2)
  await expect(versions(page).nth(0)).toContainText('Jo')
  await expect(versions(page).nth(0)).toContainText('Now')
  await expect(said(versions(page).nth(0))).toHaveText(['Changed Story'])
  await expect(versions(page).nth(1)).toContainText('First version')
  await expect(versions(page).nth(1)).not.toContainText('Now')
})

test('the list says in words what happened to each kind of field', async ({ page, browser }) => {
  const jo = await inviteJo(page, browser)
  const one = await upload(page, 'one.txt')
  // Until a file is used somewhere, only whoever sent it can put it there.
  const [two, three] = [await upload(jo, 'two.txt'), await upload(jo, 'three.txt')]
  const { id } = await addEntry(
    page,
    type,
    { name: 'Juniper', stage: 'Kid', born: '2026-01-05', traits: ['calm', 'small'], papers: [one], story: 'One' },
    [
      { name: 'Vet', kind: 'text', value: 'Dr. Hay' },
      { name: 'Weight', kind: 'number', unit: 'kg', value: 3 },
    ],
  )
  const { extra } = await read(page, id)
  await change(jo, id, {
    values: { name: 'June', stage: 'Grown', born: '2026-01-06', traits: ['small', 'loud'], papers: [two, three] },
    extra: [
      { id: extra[0].id, name: 'Doctor' },
      { id: extra[1].id, remove: true },
      { name: 'Barn', kind: 'text', value: 'North' },
    ],
  })
  await change(page, id, { values: { stage: null, born: null, traits: ['loud', 'small'], papers: [], story: null } })
  await change(jo, id, { values: { stage: 'Kid', born: '2026-02-28', story: 'New' } })

  await page.goto(`/entries/${id}/history`)
  const day = (text: string) =>
    page.evaluate(text => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(text)), text)
  const [fifth, sixth, last] = [
    await day('2026-01-05T12:00'),
    await day('2026-01-06T12:00'),
    await day('2026-02-28T12:00'),
  ]
  await expect(versions(page, 'June')).toHaveCount(4)
  await expect(said(versions(page, 'June').nth(0))).toHaveText([
    'Set Stage to “Kid”',
    `Set Born to “${last}”`,
    'Wrote Story',
  ])
  await expect(said(versions(page, 'June').nth(1))).toHaveText([
    'Emptied Stage. It was “Grown”',
    `Emptied Born. It was “${sixth}”`,
    'Put Traits in another order',
    'Took 2 files out of Papers',
    'Emptied Story',
  ])
  await expect(said(versions(page, 'June').nth(2))).toHaveText([
    'Changed Name from “Juniper” to “June”',
    'Changed Stage from “Kid” to “Grown”',
    `Changed Born from “${fifth}” to “${sixth}”`,
    'Added “loud” to Traits',
    'Took “calm” out of Traits',
    'Added 2 files to Papers',
    'Took 1 file out of Papers',
    'Renamed the field Vet to Doctor',
    'Added the field Barn',
    'Set Barn to “North”',
    'Removed the field Weight',
  ])
  await expect(said(versions(page, 'June').nth(3))).toHaveCount(0)

  // The version itself shows both, with a sign for each.
  await versions(page, 'June').nth(2).getByRole('link').click()
  const row = (name: string) => page.getByRole('definition').filter({ hasText: name })
  await expect(row('Grown')).toHaveText('KidGrown')
  await expect(row('Grown').getByRole('img', { name: 'Taken out' })).toBeVisible()
  await expect(row('Grown').getByRole('img', { name: 'Added' })).toBeVisible()
  await expect(row('3 kg').getByRole('img', { name: 'Taken out' })).toBeVisible()
  const renamed = page.getByRole('term').filter({ hasText: 'Doctor' })
  await expect(renamed.locator('del')).toHaveText('Vet')
  await expect(renamed.locator('ins')).toHaveText('Doctor')
  await page.getByRole('switch', { name: 'Show what changed' }).click()
  await expect(renamed).toHaveText('Doctor')
})

test('what changed in a text is marked, and the marks can be hidden', async ({ page, browser }) => {
  const snow = await upload(page, 'snow.png', await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }))
  const list = '- Hay\n- Water'
  const { id } = await changedStory(
    page,
    browser,
    `The goat likes hay.\n\n${list}\n\nThis goes away.\n\n![A goat](file:${snow})\n\nThe end.`,
    `The goat likes oats.\n\n${list}\n- Salt\n\nThe end.`,
  )
  await openVersion(page, id, 0)
  const main = page.getByRole('main')
  await expect(main.locator('p > del')).toHaveText(['hay'])
  await expect(main.locator('p > ins')).toHaveText(['oats'])
  await expect(main.locator('li ins')).toHaveText(['Salt'])
  await expect(main.locator('del').filter({ hasText: 'This goes away.' })).toBeVisible()
  await expect(main.locator('del').getByRole('img', { name: 'A goat' })).toBeVisible()
  // Words have a line through them, and a picture needs something of its own.
  await expect(main.locator('del').getByRole('img', { name: 'A goat' })).toHaveCSS('outline-style', 'solid')
  await expect(marks(page)).toHaveCount(5)

  await page.getByRole('switch', { name: 'Show what changed' }).click()
  await expect(marks(page)).toHaveCount(0)
  await expect(main.getByText('The goat likes oats.')).toBeVisible()
  await expect(main.getByText('This goes away.')).toHaveCount(0)
  await expect(main.getByRole('img', { name: 'A goat' })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Show what changed' }).click()
  await expect(marks(page)).toHaveCount(5)
})

test('every kind of block in a text can have marks', async ({ page, browser }) => {
  const table = (age: string, more = '') => `| Name | Age |\n| --- | --- |\n| Fern | ${age} |${more}`
  const { id } = await changedStory(
    page,
    browser,
    `## A quiet winter\n\n${table('3')}\n\n\`\`\`\nlet goats = 1\n\`\`\`\n\n> It was very cold\n\nSee [the barn](https://example.com/a).\n\n- [ ] Feed them`,
    `## A long winter\n\n${table('4', '\n| Moss | 1 |')}\n\n\`\`\`\nlet goats = 2\n\`\`\`\n\n> It was very warm\n\nSee [the barn](https://example.com/b).\n\n- [x] Feed them`,
  )
  await openVersion(page, id, 0)
  const main = page.getByRole('main')
  await expect(main.locator('h2 del')).toHaveText('quiet')
  await expect(main.locator('h2 ins')).toHaveText('long')
  await expect(main.locator('td del')).toHaveText('3')
  await expect(main.locator('td ins')).toHaveText(['4', 'Moss', '1'])
  await expect(main.locator('pre del')).toHaveText('1')
  await expect(main.locator('pre ins')).toHaveText('2')
  await expect(main.locator('blockquote del')).toHaveText('cold')
  await expect(main.locator('blockquote ins')).toHaveText('warm')
  // Only where it leads is different, which is still a change.
  await expect(main.locator('del a')).toHaveAttribute('href', 'https://example.com/a')
  await expect(main.locator('ins a')).toHaveAttribute('href', 'https://example.com/b')
  await expect(main.getByRole('checkbox', { name: 'Feed them' })).toHaveCount(2)
})

test('only the lines of code and the cells that changed are marked', async ({ page, browser }) => {
  const code = (...lines: string[]) => `\`\`\`\n${lines.join('\n')}\n\`\`\``
  const table = (...rows: string[]) => ['| Month | Weight | Notes |', '| --- | --- | --- |', ...rows].join('\n')
  const { id } = await changedStory(
    page,
    browser,
    [
      code('feed(2)', 'wait(12)', 'rest(1)'),
      code('open()', 'wait(12)'),
      table('| May | 31 | Fine |', '| June | 32 | Cough |'),
    ].join('\n\nThen\n\n'),
    [
      code('feed(2)', 'wait(12)', 'brush(now)', 'rest(1)'),
      code('open()', 'wait(12)', 'close(now)'),
      table('| May | 31 | Fine |', '| June | 33 | Better |'),
    ].join('\n\nThen\n\n'),
  )
  await openVersion(page, id, 0)
  const main = page.getByRole('main')
  await expect(main.locator('td del')).toHaveText(['32', 'Cough'])
  await expect(main.locator('td ins')).toHaveText(['33', 'Better'])
  await expect(main.locator('pre del')).toHaveCount(0)
  const added = await main.locator('pre ins').allTextContents()
  expect(added.map(each => each.trim())).toEqual(['brush(now)', 'close(now)'])
})

test('a line of code that stayed has no marks, also between others that changed', async ({ page, browser }) => {
  const code = (...lines: string[]) => `\`\`\`\n${lines.join('\n')}\n\`\`\``
  const { id } = await changedStory(
    page,
    browser,
    code('feed(juniper, 2)', 'wait(12)'),
    code('feed(juniper, 3)', 'wait(12)', 'brush(juniper)'),
  )
  await openVersion(page, id, 0)
  await expect(page.locator('pre del')).toHaveText(['2'])
  const added = await page.locator('pre ins').allTextContents()
  expect(added.map(each => each.trim())).toEqual(['3', 'brush(juniper)'])
})

test('a change that someone may not see is not in their list', async ({ page, browser }) => {
  const name = { name: 'Name', kind: 'text', title: true }
  const secret = await addType(page, { name: 'Secret', plural: 'Secrets', private: true, fields: [name] })
  const fields = [name, { name: 'About', kind: 'link', to: [secret.id], many: true }]
  const song = await addType(page, { name: 'Song', plural: 'Songs', fields })
  const first = await addEntry(page, secret, { name: 'Hush' })
  const second = await addEntry(page, secret, { name: 'Quiet' })
  const jo = await inviteJo(page, browser)
  const { id } = await addEntry(page, song, { name: 'Tide', about: [first.id] })
  await change(jo, id, { values: { name: 'High tide' } })
  await change(page, id, { values: { about: [first.id, second.id] } })
  await page.goto(`/entries/${id}/history`)
  await expect(said(versions(page, 'High tide').nth(0))).toHaveText(['Added “Quiet” to About'])
  await expect(versions(page, 'High tide')).toHaveCount(3)
  await jo.goto(`/entries/${id}/history`)
  await expect(versions(jo, 'High tide')).toHaveCount(2)
  await expect(versions(jo, 'High tide').nth(0)).toContainText('Now')
  await expect(jo.getByText('Quiet')).toHaveCount(0)
})

test('steps to older and newer versions, as far as there are any', async ({ page, browser }) => {
  const { id, jo } = await changedStory(page, browser, 'One', 'Two')
  await change(page, id, { values: { story: 'Three' } })
  await openVersion(page, id, 0)
  const main = page.getByRole('main')
  await expect(page.getByText('This is what it says now.')).toBeVisible()
  await expect(restore(page)).toHaveCount(0)
  await expect(button(page, 'Newer')).toBeDisabled()
  await main.getByRole('link', { name: 'Older' }).or(button(page, 'Older')).click()
  await expect(main.locator('ins')).toHaveText('Two')
  await expect(main.locator('del')).toHaveText('One')
  await expect(restore(page)).toBeVisible()
  await main.getByRole('link', { name: 'Older' }).or(button(page, 'Older')).click()
  await expect(page.getByText('First version')).toBeVisible()
  await expect(page.getByRole('switch')).toHaveCount(0)
  await expect(marks(page)).toHaveCount(0)
  await expect(main.getByText('One', { exact: true })).toBeVisible()
  await expect(button(page, 'Older')).toBeDisabled()
  await main.getByRole('link', { name: 'Newer' }).or(button(page, 'Newer')).click()
  await expect(main.locator('ins')).toHaveText('Two')
  await page.getByRole('link', { name: 'Earlier versions' }).click()
  await expect(versions(page)).toHaveCount(3)
  await jo.context().close()
})

test('a version comes back, and so does what was there before', async ({ page, browser }) => {
  const { id } = await changedStory(page, browser, 'One', 'Two')
  // The screen of the entry was open before, so it could still know the other text.
  await page.goto(`/entries/${id}`)
  await expect(story(page)).toHaveText('Two')
  await fromMenu(page, 'See earlier versions')
  await versions(page).nth(1).getByRole('link').click()
  await restore(page).click()
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toBeVisible()
  expect(await story(page).textContent()).toBe('One')

  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(3)
  await expect(versions(page).nth(0)).toContainText("Brought back Sam Lee's version from")
  await expect(said(versions(page).nth(0))).toHaveText(['Changed Story'])
  // The first one says the same as the entry does again, so there is nothing to go back to.
  await versions(page).nth(2).getByRole('link').click()
  await expect(page.getByText('This is what it says now.')).toBeVisible()
  await expect(restore(page)).toHaveCount(0)
  await page.goBack()
  await versions(page).nth(1).getByRole('link').click()
  await restore(page).click()
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toBeVisible()
  expect(await story(page).textContent()).toBe('Two')
  // Writing on is saved as usual.
  await story(page).fill('Two and more')
  await saved(page)
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(5)
  await expect(versions(page).nth(0)).not.toContainText('Brought back')
})

test('the list never shows how it was before, also when the answer takes a while', async ({ page, browser }) => {
  const { id } = await changedStory(page, browser, 'One', 'Two')
  await openVersion(page, id, 1)
  await restore(page).click()
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toHaveText('One')
  let answer = () => {}
  const wait = new Promise<void>(done => {
    answer = done
  })
  await page.route('**/api/v1/entries/*/history', async route => {
    await wait
    await route.continue()
  })
  const asked = page.waitForRequest('**/api/v1/entries/*/history')
  await fromMenu(page, 'See earlier versions')
  await asked
  await page.waitForURL('**/history')
  // Otherwise "Now" is at the wrong version, and all of them move down just when someone presses one.
  const early = await versions(page).count()
  answer()
  await expect(versions(page)).toHaveCount(3)
  expect(early).toBe(0)
})

test('says so when someone saves just before a version is brought back', async ({ page, browser }) => {
  const { id, jo } = await changedStory(page, browser, 'One', 'Two')
  await openVersion(page, id, 1)
  await expect(restore(page)).toBeVisible()
  await change(jo, id, { values: { story: 'Three' } })
  await restore(page).click()
  await expect(page.getByRole('alert')).toContainText('Someone changed it in the meantime.')
  expect((await read(page, id)).values.story).toBe('Three')
  await restore(page).click()
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toHaveText('One')
  // What Jo wrote just then is kept too.
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(3)
  await versions(page).nth(1).getByRole('link').click()
  await expect(page.getByRole('main').locator('ins')).toHaveText('Three')
})

test('what is given up for what someone else wrote can be used after all', async ({ page, browser }) => {
  const { id } = await addEntry(page, type, { name: 'Juniper', story: 'One', stage: 'Kid' })
  const jo = await inviteJo(page, browser)
  await page.goto(`/entries/${id}`)
  await expect(story(page)).toBeVisible()
  await change(jo, id, { values: { story: 'From Jo', stage: 'Grown' } })
  await story(page).fill('From Sam')
  const clash = page.getByRole('alert').filter({ hasText: 'Jo changed this too, to:' })
  await expect(clash).toContainText("The one you don't choose stays in the earlier versions.")
  await button(clash, 'Use theirs').click()
  await expect(clash).toHaveCount(0)
  await expect(story(page)).toHaveText('From Jo')
  await saved(page)

  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(3)
  const aside = versions(page).filter({ hasText: 'Written at the same time as someone else, and set aside' })
  await expect(aside).toContainText('Sam Lee')
  await expect(aside).not.toContainText('Now')
  await expect(versions(page).filter({ hasText: 'Now' })).toContainText('Jo')
  // Nothing came after what it says now, and what was set aside never came before anything.
  await versions(page).filter({ hasText: 'Now' }).getByRole('link').click()
  await expect(page.getByText('This is what it says now.')).toBeVisible()
  await expect(button(page, 'Newer')).toBeDisabled()
  await page.goBack()
  await aside.getByRole('link').click()
  await expect(page.getByRole('main').locator('ins')).toHaveText('Sam')
  await button(page, 'Use this after all').click()
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toHaveText('From Sam')
  // Everything else stays as it is now.
  expect((await read(page, id)).values).toMatchObject({ name: 'Juniper', story: 'From Sam' })
  await expect(line(page, 'Stage')).toContainText('Grown')
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(4)
  await aside.getByRole('link').click()
  await expect(page.getByText('This is what it says now.')).toBeVisible()
  await expect(button(page, 'Use this after all')).toHaveCount(0)
})

test('what is given up is kept too when leaving right after deciding', async ({ page, browser }) => {
  const { id } = await addEntry(page, type, { name: 'Juniper', story: 'One' })
  const jo = await inviteJo(page, browser)
  await page.goto(`/entries/${id}`)
  await expect(story(page)).toBeVisible()
  await change(jo, id, { values: { story: 'From Jo' } })
  await story(page).fill('From Sam')
  await button(page, 'Use theirs').click()
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(3)
  await expect(versions(page).filter({ hasText: 'and set aside' })).toHaveCount(1)
})

test('someone who can only view sees versions, but nothing to press and nothing given up', async ({
  page,
  browser,
}) => {
  const { id, jo } = await changedStory(page, browser, 'One', 'Two')
  const { marker } = await read(page, id)
  const asides = [{ id: crypto.randomUUID(), values: { story: 'Never used' } }]
  const answer = await page.request.patch(`/api/v1/entries/${id}`, { data: { marker, asides } })
  expect(answer.status(), await answer.text()).toBe(200)
  await page.goto(`/entries/${id}/history`)
  await expect(versions(page)).toHaveCount(3)
  const aside = await versions(page).filter({ hasText: 'set aside' }).getByRole('link').getAttribute('href')

  const al = await invite(page, browser, 'Al', {})
  await al.goto(`/entries/${id}`)
  await fromMenu(al, 'See earlier versions')
  await expect(versions(al)).toHaveCount(2)
  await expect(al.getByText('set aside')).toHaveCount(0)
  await versions(al).nth(1).getByRole('link').click()
  await expect(al.getByText('One', { exact: true })).toBeVisible()
  await expect(restore(al)).toHaveCount(0)
  await expect(al.getByText('What it says now stays here')).toHaveCount(0)
  await al.goto(aside!)
  await expect(al.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
  await jo.context().close()
})

test('a file that only an earlier version has says so, and comes back with it', async ({ page, browser }) => {
  const plan = await upload(page, 'plan.txt')
  const { id } = await addEntry(page, type, { name: 'Juniper', papers: [plan] })
  const jo = await inviteJo(page, browser)
  await change(jo, id, { values: { papers: [] } })
  await openVersion(page, id, 1)
  await button(page, 'About plan.txt')
    .or(page.getByRole('button', { name: /plan\.txt/ }))
    .first()
    .click()
  const box = page.getByRole('dialog', { name: 'plan.txt' })
  await expect(box.getByRole('listitem').filter({ hasText: 'Juniper' })).toContainText('Only an earlier version')
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await restore(page).click()
  await page.waitForURL(`**/entries/${id}`)
  await button(page, 'Change Papers').click()
  await expect(button(page, 'Take out plan.txt')).toBeVisible()
  expect((await read(page, id)).values.papers).toEqual([plan])
})

test('an entry in the trash still has its versions, but none can come back', async ({ page, browser }) => {
  const { id } = await changedStory(page, browser, 'One', 'Two')
  await page.request.delete(`/api/v1/entries/${id}`)
  await page.goto(`/entries/${id}/history`)
  await expect(versions(page)).toHaveCount(2)
  await versions(page).nth(1).getByRole('link').click()
  await expect(page.getByText('First version')).toBeVisible()
  await expect(restore(page)).toHaveCount(0)
  await page.goto(`/entries/${id}/history/${crypto.randomUUID()}`)
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
})

test('the page of an entry in the trash leads to its versions', async ({ page, browser }) => {
  const { id } = await changedStory(page, browser, 'One', 'Two')
  await page.request.delete(`/api/v1/entries/${id}`)
  await page.goto(`/entries/${id}`)
  await fromMenu(page, 'See earlier versions')
  await expect(versions(page)).toHaveCount(2)
})

test('everything works by keyboard', async ({ page, browser }) => {
  const { id } = await changedStory(page, browser, 'One', 'Two')
  await page.goto(`/entries/${id}`)
  await expect(story(page)).toBeVisible()
  /** Goes on with Tab until this has the focus, as someone without a mouse would. */
  const reach = async (target: Locator) => {
    await expect(target).toBeVisible()
    for (let i = 0; i < 80; i++) {
      if (await target.evaluate(each => each === document.activeElement)) return
      await page.keyboard.press('Tab')
    }
    throw new Error(`Tab never gets to ${target}`)
  }
  await reach(page.getByRole('button', { name: 'More entry options' }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'See earlier versions' })).toBeFocused()
  await page.keyboard.press('Enter')
  await reach(versions(page).nth(0).getByRole('link'))
  await page.keyboard.press('Enter')
  const mark = page.getByRole('switch', { name: 'Show what changed' })
  await reach(mark)
  await page.keyboard.press('Space')
  await expect(mark).not.toBeChecked()
  await page.goBack()
  await reach(versions(page).nth(1).getByRole('link'))
  await page.keyboard.press('Enter')
  await reach(restore(page))
  await page.keyboard.press('Enter')
  await page.waitForURL(`**/entries/${id}`)
  await expect(story(page)).toHaveText('One')
})

test('nothing is too wide on a phone, also from right to left', async ({ page, browser }) => {
  const long = 'Bartholomew'.repeat(12)
  const row = (word: string) => `| ${Array(8).fill(word).join(' | ')} |`
  const table = `${row('A long heading')}\n${row('---')}\n${row('word')}`
  const { id, jo } = await changedStory(page, browser, `${long}\n\n\`\`\`\n${long}\n\`\`\``, `${long}x\n\n${table}`)
  const { id: other } = await addEntry(page, type, { name: 'The old south barn behind the orchard, next to the river' })
  await change(jo, id, {
    values: { name: long, traits: [long.slice(0, 50)], herd: [other] },
    extra: [{ name: long.slice(0, 60), kind: 'text', value: long }],
  })
  await page.setViewportSize({ width: 360, height: 700 })
  await page.goto(`/entries/${id}/history`)
  const address = await versions(page, long).nth(0).getByRole('link').getAttribute('href')
  for (const [what, path] of [
    ['the list', `/entries/${id}/history`],
    ['a version', address!],
  ] as const)
    for (const dir of ['ltr', 'rtl']) {
      await page.goto(path)
      await page.getByRole('heading', { level: 1 }).waitFor()
      await page.evaluate(dir => document.documentElement.setAttribute('dir', dir), dir)
      const tooWide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      // Goes on, so that one run says everything that is too wide.
      expect.soft(tooWide, `${what}, ${dir}`).toBe(false)
    }
})

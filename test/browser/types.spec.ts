import { expect, type Page, test } from '@playwright/test'
import { line } from './lines.ts'
import {
  addChannel,
  addEntry,
  addType,
  invite,
  openAsOwner,
  openSection,
  otherPerson,
  removeOthers,
  removeTypes,
} from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
  await removeOthers(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const names = (page: Page) =>
  page.getByLabel('Field name').evaluateAll((all: HTMLInputElement[]) => all.map(each => each.value))

async function addField(page: Page, kind: string, name: string) {
  await button(page, 'Add a field').click()
  await page.getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click()
  // The new field has the focus, so its name can be typed straight away.
  await expect(page.getByLabel('Field name').last()).toBeFocused()
  await page.keyboard.type(name)
}

test('builds a type from nothing, puts its fields in order, and changes it later', async ({ page }) => {
  // High enough that the page doesn't scroll along while dragging.
  await page.setViewportSize({ width: 1100, height: 1200 })
  await page.getByRole('main').getByRole('link', { name: 'Add a type' }).click()
  await page.getByRole('link', { name: 'Blank' }).click()
  await page.keyboard.type('Story')
  await expect(page.getByLabel('What are several called?')).toHaveValue('Stories')
  await button(page, 'Choose an icon and colour').click()
  await page.getByRole('radio', { name: 'Purple' }).click()
  await page.getByRole('radio', { name: 'Book', exact: true }).click()
  await button(page, 'Done').click()

  await addField(page, 'One choice', 'Stage')
  await button(page, 'Add an option').click()
  await expect(page.getByLabel('Option 1')).toBeFocused()
  await page.keyboard.type('Idea')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Option 2')).toBeFocused()
  await page.keyboard.type('Finished')
  await addField(page, 'Number', 'Pages')
  await addField(page, 'Formatted text', 'Plot')

  // By keyboard, then by dragging
  await button(page, 'Move Plot').focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByText('Plot is now 3 of 4')).toBeAttached()
  await expect(button(page, 'Move Plot')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => names(page)).toEqual(['Name', 'Plot', 'Stage', 'Pages'])
  await button(page, 'Settings of Plot').click()
  await button(page, 'Settings of Plot').click()
  const from = (await button(page, 'Move Pages').boundingBox())!
  const to = (await button(page, 'Move Plot').boundingBox())!
  await page.mouse.move(from.x + 5, from.y + 5)
  await page.mouse.down()
  await page.mouse.move(to.x + 5, to.y, { steps: 10 })
  await expect(page.locator('li[style*=translateY]').first()).toBeVisible()
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual(['Name', 'Pages', 'Plot', 'Stage'])

  // Trying the form out changes nothing.
  await button(page, 'Preview').click()
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('Pages')).toBeVisible()
  await form.getByRole('button', { name: /^Stage/ }).click()
  await page.getByRole('menuitemradio', { name: 'Finished', exact: true }).click()
  await form.getByRole('button', { name: 'Close' }).click()

  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'Stories' })).toBeVisible()
  await page.getByRole('link', { name: 'Change this type' }).click()
  await expect.poll(() => names(page)).toEqual(['Name', 'Pages', 'Plot', 'Stage'])

  // Leaving with changes asks first. A removed field can come back.
  await button(page, 'Remove Pages').click()
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('heading', { name: 'Removed fields' })).toBeVisible()
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  await button(page, 'Bring back').click()
  await expect.poll(() => names(page)).toEqual(['Name', 'Plot', 'Stage', 'Pages'])
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)

  await button(page, 'Settings of Stage').click()
  await button(page, 'Change kind').click()
  await page.getByLabel('Change it to').selectOption('Short text')
  await expect(page.getByText('Nothing has been written down in it yet')).toBeVisible()
  await button(page, 'Change it').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ has: button(page, 'Move Stage') })).toContainText('Short text')

  await button(page, 'More type actions').click()
  await page.getByRole('menuitem', { name: 'Delete this type' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete this type' }).click()
  await expect(page.getByText('Nothing to keep track of yet')).toBeVisible()
})

test('points at every mistake, and at one that someone else made first', async ({ page }) => {
  const type = await addType(page, {
    name: 'Knot',
    plural: 'Knots',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  await page.goto('/types/new?from=blank')
  await button(page, 'Add this type').click()
  await expect(page.getByLabel('What is one of them called?')).toBeFocused()
  // Each says which box it is about.
  await expect(page.getByText('Give the type a name.')).toBeVisible()
  await expect(page.getByText('Say what several are called.')).toBeVisible()
  await page.keyboard.type('Knot')
  await addField(page, 'Number', 'name')
  await button(page, 'Add this type').click()
  await expect(page.getByText('There is already a type with this name.')).toBeVisible()
  await expect(page.getByText('Another field has this name.')).toBeVisible()

  page.once('dialog', dialog => dialog.accept())
  await page.goto(`/types/${type.id}`)
  await page.getByLabel('What are several called?').fill('Bends')
  await page.request.patch(`/api/v1/types/${type.id}`, { data: { marker: 1, guidance: 'Be brief.' } })
  await button(page, 'Save').click()
  await expect(page.getByText('Someone else changed this at the same time.')).toBeVisible()
  await expect(page.getByLabel('What are several called?')).toHaveValue('Bends')
})

test('a private type is only there for the people who were picked', async ({ page, browser }) => {
  const access = { role: 'viewer', usual: 'view', permissions: [], types: {} }
  const invited = await page.request.post('/api/v1/invitations', { data: { email: 'kim@example.com', access } })
  const kim = await otherPerson(browser)
  const token = (await invited.json()).link.split('#')[1]
  await kim.request.post('/api/v1/links/join', { data: { token, name: 'Kim Roy', password: 'another password' } })

  await page.goto('/types/new?from=person')
  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
  await kim.goto('/')
  await expect(kim.getByText("There's nothing here that you can see yet.")).toBeVisible()
  await kim.goto('/t/person')
  await expect(kim.getByRole('heading', { name: 'Nothing here' })).toBeVisible()

  await page.getByRole('link', { name: 'Change this type' }).click()
  await page.getByRole('radio', { name: 'Open' }).click()
  await expect(page.getByText('Once you save, everyone can see People')).toBeVisible()
  await button(page, 'Cancel').click()
  await page.getByLabel('Kim Roy').selectOption('View')
  await expect(page.getByLabel('Kim Roy')).toBeEnabled()
  await kim.reload()
  await expect(kim.getByRole('heading', { name: 'People' })).toBeVisible()
  await expect(kim.getByRole('link', { name: 'Change this type' })).toHaveCount(0)

  // The same choice, from the other side
  await page.getByRole('link', { name: 'Members' }).click()
  await page.getByRole('link', { name: 'Kim Roy' }).click()
  await page.getByLabel('People').selectOption('None')
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  await kim.reload()
  await expect(kim.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
  await button(page, 'Remove Kim Roy').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove Kim Roy' }).click()
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
})

const typeNamed = async (page: Page, name: string) =>
  (await (await page.request.get('/api/v1/types')).json()).items.find((each: { name: string }) => each.name === name)
const channelsNow = async (page: Page) =>
  (await (await page.request.get('/api/v1/channels')).json()).items as {
    id: string
    name: string
    removed: boolean
    marker: number
  }[]
/** Only channels of these tests are put away, so that the others stay as they were. */
const putAway = async (page: Page, names: string[]) => {
  for (const each of await channelsNow(page))
    if (names.includes(each.name) && !each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
}

test('a person starts on the calendar with a birthday every year', async ({ page }) => {
  await page.goto('/types/new?from=person')
  await expect(page.getByRole('switch', { name: 'On the calendar' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'On the calendar Birthday' })).toBeVisible()
  await openSection(page, 'On the calendar')
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(/./)
  await expect(page.getByLabel('Date', { exact: true }).locator('option:checked')).toHaveText('Birthday')
  await expect(page.getByRole('checkbox', { name: 'Every year' })).toBeChecked()
  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
  const saved = await typeNamed(page, 'Person')
  const birthday = saved.fields.find((each: { name: string }) => each.name === 'Birthday')
  expect(saved.calendar).toBe(true)
  expect(saved.dates).toEqual([{ field: birthday.id, yearly: true }])
})

test('an event starts on the calendar from start until end, at its location', async ({ page }) => {
  await page.goto('/types/new?from=event')
  await expect(page.getByRole('switch', { name: 'On the calendar' })).toBeChecked()
  await openSection(page, 'On the calendar')
  await expect(page.getByLabel('Date', { exact: true }).locator('option:checked')).toHaveText('Start')
  await expect(page.getByLabel('Until').locator('option:checked')).toHaveText('End')
  await expect(page.getByLabel('Where').locator('option:checked')).toHaveText('Location')
  await expect(page.getByRole('checkbox', { name: 'Every year' })).not.toBeChecked()
  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible()
  const saved = await typeNamed(page, 'Event')
  const id = (name: string) => saved.fields.find((each: { name: string }) => each.name === name).id
  expect(saved.dates).toEqual([{ field: id('Start'), end: id('End'), place: id('Location'), yearly: false }])
})

test('a blog post starts with the channels of the place, and saves without any', async ({ page, browser }) => {
  const mine = ['Zed Wire', 'Zed Letter', 'Zed Gone']
  await addChannel(page, { name: mine[0]! })
  await addChannel(page, { name: mine[1]! })
  // A removed one is left out.
  await addChannel(page, { name: mine[2]! })
  await putAway(page, [mine[2]!])
  try {
    const now = (await channelsNow(page)).filter(each => !each.removed).map(each => each.name)
    await page.goto('/types/new?from=post')
    await expect(page.getByRole('switch', { name: 'Sent somewhere' })).toBeChecked()
    await expect(page.getByRole('switch', { name: 'On the calendar' })).not.toBeChecked()
    await openSection(page, 'Sent somewhere')
    const listed = () =>
      page
        .getByRole('button', { name: /^Take .* away from this type$/ })
        .evaluateAll(all =>
          all.map(each => (each.getAttribute('aria-label') ?? '').replace(/^Take (.*) away.*$/, '$1')),
        )
    await expect.poll(listed).toEqual(now)
    await button(page, 'Add this type').click()
    await expect(page.getByRole('heading', { name: 'Blog posts' })).toBeVisible()
    const saved = await typeNamed(page, 'Blog post')
    const all = await channelsNow(page)
    expect(saved.channels.map((each: { id: string }) => all.find(one => one.id === each.id)?.name)).toEqual(now)

    // Without any channel it still saves, and says where to choose them.
    await page.getByRole('link', { name: 'Change this type' }).click()
    await openSection(page, 'Sent somewhere')
    for (const name of now) await button(page, `Take ${name} away from this type`).click()
    await expect(page.getByRole('button', { name: /^Take .* away from this type$/ })).toHaveCount(0)
    await button(page, 'Save').click()
    await expect(button(page, 'Save')).toHaveCount(0)
    const bare = await typeNamed(page, 'Blog post')
    expect(bare.channels).toEqual([])
    const { id } = await (
      await page.request.post('/api/v1/entries', { data: { type: bare.id, values: { title: 'Tide' }, extra: [] } })
    ).json()

    await page.goto(`/entries/${id}`)
    await expect(page.getByText('There is nowhere to send this yet.')).toBeVisible()
    await page.getByRole('link', { name: 'Choose channels for Blog posts' }).click()
    await expect(page).toHaveURL(new RegExp(`/types/${bare.id}$`))
    await expect(page.getByRole('switch', { name: 'Sent somewhere' })).toBeChecked()
    // With nowhere to go, it is open, ready to choose some.
    await expect(page.getByLabel('Add a channel to this type')).toBeVisible()

    // Someone who may only read or write entries sees the sentence, but not the way to change the type.
    const vera = await invite(page, browser, 'Vera', { role: 'viewer', usual: 'view', permissions: [] })
    const eli = await invite(page, browser, 'Eli', { role: 'editor', usual: 'edit', permissions: [] })
    for (const other of [vera, eli]) {
      await other.goto(`/entries/${id}`)
      await expect(other.getByText('There is nowhere to send this yet.')).toBeVisible()
      await expect(other.getByRole('link', { name: /^Choose channels/ })).toHaveCount(0)
    }
  } finally {
    await putAway(page, mine)
  }
})

test('a blog post is written in several languages only when the place has more than one', async ({ page }) => {
  await page.goto('/types/new?from=post')
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).not.toBeChecked()
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  await page.goto('/types/new?from=post')
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).toBeChecked()
  // A person has no use for them, whatever the place does.
  await page.goto('/types/new?from=person')
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).not.toBeChecked()
})

test('the builder keeps each switch to one line that says how it stands', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const channel = await addChannel(page, { name: 'Quick Blog' })
  const type = await addType(page, {
    name: 'Article',
    plural: 'Articles',
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: channel.id }],
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Body', kind: 'long_text', shared: true },
      { name: 'Contact', kind: 'email', shared: false },
      { name: 'Notes', kind: 'text', shared: false },
    ],
  })
  await page.goto(`/types/${type.id}`)
  // Closed, each is a heading with how it stands, and its switch beside it.
  const languages = page.getByRole('button', { name: /^Written in several languages/ })
  await expect(languages).toHaveText('Written in several languagesEnglish and French')
  await expect(languages).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('heading', { name: 'Written in several languages' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Written in several languages' })).toBeChecked()
  await expect(page.getByLabel('Written first in')).toBeHidden()
  await languages.click()
  await expect(page.getByLabel('Written first in')).toBeVisible()
  await expect(languages).toHaveText('Written in several languages')
  await expect(page.getByText('Written in several languages')).toHaveCount(1)

  const calendar = page.getByRole('switch', { name: 'On the calendar' })
  await expect(calendar).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'On the calendar', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await calendar.click()
  await expect(page.getByText('Add a field with a date first')).toBeVisible()

  const names = page.getByRole('button', { name: /^In other languages Names in French: 0 of/ })
  // Every line of the builder reaches the same end, switches and all.
  const ends = await Promise.all(
    [
      page.getByRole('switch', { name: 'Written in several languages' }),
      page.getByRole('switch', { name: 'Sent somewhere' }),
      calendar,
      names,
    ].map(async each => {
      const box = (await each.boundingBox())!
      return Math.round(box.x + box.width)
    }),
  )
  expect(new Set(ends).size, `ends at ${ends.join(', ')}`).toBe(1)
  await names.click()
  await expect(page.getByLabel('Name in French')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'In other languages' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Sent somewhere Quick Blog' })).toBeVisible()

  // A field says only what is not as usual for it: here, which are sent along with what is sent.
  const notes = page.locator('[data-field]')
  await expect(notes.nth(1)).toContainText('Long text · Varies by language')
  await expect(notes.nth(1)).not.toContainText('Sent along')
  await expect(notes.nth(2)).not.toContainText('Not sent along')
  await expect(notes.nth(3)).toContainText('Short text · Not sent along')
})

test('a type with one language says nothing about languages on its fields', async ({ page }) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    languages: true,
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Story', kind: 'long_text' },
    ],
  })
  await page.goto(`/types/${type.id}`)
  await expect(page.locator('[data-field]').nth(1)).toContainText('Long text')
  await expect(page.getByText('Varies by language')).toHaveCount(0)
})

test('a type with entries says in its menu why it cannot be deleted yet, and New plant opens a new one', async ({
  page,
}) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Watered', kind: 'date', default: 'now' },
    ],
  })
  await addEntry(page, type, { name: 'Fern' })
  await page.goto(`/types/${type.id}`)
  await page.getByRole('button', { name: 'More type actions' }).click()
  const item = page.getByRole('menuitem', { name: /Delete this type/ })
  await expect(item).toHaveText('Delete this typeThere is still 1 entry. Delete it for good first.')
  await expect(item).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'New plant', exact: true }).click()
  await expect(page).toHaveURL(/\/entries\/new\?type=plant/)
  // The page of a new entry, with what it starts with, and the cursor in its name.
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused()
  await expect(line(page, 'Watered').locator('[data-slot=field-line-value]')).toHaveText(/\d/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Change Plants' })).toBeVisible()
  expect((await (await page.request.get(`/api/v1/entries?type=${type.id}`)).json()).items).toHaveLength(1)
})

test('a type whose entries are only in the trash says so, and can be deleted once that is empty', async ({ page }) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  const fern = await addEntry(page, type, { name: 'Fern' })
  expect((await page.request.delete(`/api/v1/entries/${fern.id}`)).status()).toBe(204)
  await page.goto(`/types/${type.id}`)
  await page.getByRole('button', { name: 'More type actions' }).click()
  await expect(page.getByRole('menuitem', { name: /Delete this type/ })).toHaveText(
    'Delete this typeThere is still 1 entry in the trash. Delete it for good first.',
  )
  await page.keyboard.press('Escape')
  expect((await page.request.post(`/api/v1/entries/${fern.id}/delete-for-good`)).status()).toBe(204)
  await page.reload()
  await page.getByRole('button', { name: 'More type actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete this type' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete this type' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect((await page.request.get(`/api/v1/types/${type.id}`)).status()).toBe(404)
})

test('someone who may not change a type has no Delete for it', async ({ page, browser }) => {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  const ed = await invite(page, browser, 'Ed', { role: 'editor', usual: 'edit', permissions: [] })
  await ed.goto(`/types/${type.id}`)
  await expect(ed.getByText("You don't have permission to change this.")).toBeVisible()
  await expect(ed.getByRole('button', { name: 'More type actions' })).toHaveCount(0)
  await removeOthers(page)
})

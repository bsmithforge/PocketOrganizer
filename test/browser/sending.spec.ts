import { expect, type Locator, type Page, test } from '@playwright/test'
import { addChannel, addEntry, addType, invite, openAsOwner, openSection, removeOthers, removeTypes } from './people.ts'

test.beforeEach(async ({ page }) => {
  await openAsOwner(page)
  // The install may have been set up in another zone. The days below are worked out in Paris.
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await page.setViewportSize({ width: 1280, height: 900 })
})
test.afterEach(async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en'], language: 'en' } })
  await removeTypes(page)
  await removeOthers(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const name = { name: 'Name', kind: 'text', title: true }
/** A day in the place's time zone (Paris), some days from now. */
const day = (plus: number) => {
  const date = new Date(Date.now() + plus * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(date)
}

async function hideChannels(page: Page) {
  const { items } = await (await page.request.get('/api/v1/channels')).json()
  for (const each of items)
    if (!each.removed)
      await page.request.patch(`/api/v1/channels/${each.id}`, { data: { marker: each.marker, removed: true } })
}
test.afterEach(({ page }) => hideChannels(page))

async function addPosts(page: Page, extra: object = {}) {
  return addType(page, { name: 'Post', plural: 'Posts', fields: [name, { name: 'Body', kind: 'long_text' }], ...extra })
}
const cell = (page: Page, label: string | RegExp) => page.getByRole('button', { name: label })
/** Opens the short menu of a channel and picks from it. */
async function pick(page: Page, label: string | RegExp, item: string) {
  await cell(page, label).click()
  await page
    .getByRole('menu')
    .getByRole(/^On hold/.test(item) ? 'menuitemcheckbox' : 'menuitem', { name: item, exact: true })
    .click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}
/** Plans a channel for a day and time of choice. */
async function planOn(page: Page, label: string | RegExp, change: (dialog: Locator) => Promise<void>) {
  await pick(page, label, 'Another day or time…')
  const dialog = page.getByRole('dialog')
  await change(dialog)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
}

// This test comes first on purpose: once a channel exists, even a removed one, the list shows in the settings.
test('a type without Sending shows nothing about channels or sending, to anyone', async ({ page }) => {
  // Channels can only be removed, and the settings still show removed ones. So this file runs before any other that
  // makes channels: theirs are named to sort after it.
  const type = await addType(page, { name: 'Note', plural: 'Notes', fields: [name] })
  const entry = await addEntry(page, type, { name: 'Hello' })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
  for (const path of ['/', '/settings', '/members', `/entries/${entry.id}`, `/types/${type.id}`, '/t/note']) {
    await page.goto(path)
    await expect(page.getByRole('main')).toBeVisible()
    await expect(page.locator('body')).not.toContainText(/channel/i)
    await expect(page.locator('body')).not.toContainText('Where it goes')
    await expect(page.locator('body')).not.toContainText('Plan, hold and record sends')
  }
  await page.goto(`/types/${type.id}`)
  await expect(page.getByRole('switch', { name: 'Sent somewhere' })).not.toBeChecked()
  await expect(page.getByText('Where entries usually go')).toHaveCount(0)
  // The invitation form doesn't offer the permission either.
  await page.goto('/members')
  await button(page, 'Invite someone').click()
  await expect(page.getByRole('switch', { name: 'Manage members' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Plan, hold and record sends' })).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('adds and orders channels from the type builder, then changes them in the settings', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Add a type' }).click()
  await page.getByRole('link', { name: 'Blank' }).click()
  await page.keyboard.type('Article')
  await page.getByRole('switch', { name: 'Sent somewhere' }).click()
  await expect(page.getByText('Where entries usually go')).toBeVisible()
  for (const channel of ['Blog', 'Newsletter']) {
    await button(page, 'New channel').click()
    await page.getByRole('dialog').getByLabel('Name of the channel', { exact: true }).fill(channel)
    await page.getByRole('dialog').getByRole('button', { name: 'Add the channel' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await expect(button(page, 'Take Blog away from this type')).toBeVisible()
  await expect(button(page, 'Take Newsletter away from this type')).toBeVisible()
  // Put Newsletter first, by keyboard.
  await button(page, 'Move Newsletter').focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByText('Newsletter is now 1 of 2')).toBeAttached()
  await button(page, 'Add this type').click()
  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible()
  const types = await (await page.request.get('/api/v1/types')).json()
  const saved = types.items.find((each: { name: string }) => each.name === 'Article')
  const channels = (await (await page.request.get('/api/v1/channels')).json()).items
  const nameOf = (id: string) => channels.find((each: { id: string }) => each.id === id).name
  expect(saved.sending).toBe(true)
  expect(saved.channels.map((each: { id: string }) => nameOf(each.id))).toEqual(['Newsletter', 'Blog'])

  // The settings list the channels. Change a name, limit to French, make one plain, remove and bring back.
  await page.goto('/settings')
  const list = page.getByRole('region', { name: 'Channels' })
  await expect(list).toContainText('Blog')
  await expect(list).toContainText('Newsletter')
  await button(page, 'Change Blog').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name of the channel', { exact: true }).fill('Journal')
  await dialog.getByRole('checkbox', { name: 'English' }).uncheck()
  await dialog.getByRole('switch', { name: 'Takes formatted text' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const row = list.getByRole('listitem').filter({ hasText: 'Journal' })
  await expect(row).toContainText('Only French')
  await expect(row).toContainText('Plain text')
  await button(page, 'Remove Journal').click()
  await expect(list.getByRole('heading', { name: 'Removed' })).toBeVisible()
  await button(page, 'Bring back Journal').click()
  await expect(list.getByRole('heading', { name: 'Removed' })).toHaveCount(0)
  await expect(button(page, 'Remove Journal')).toBeVisible()
})

test('every label of a cell appears when it should, with a row for each language', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, {
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [
      { ...name, perLanguage: true },
      { name: 'Body', kind: 'long_text', perLanguage: true },
    ],
  })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { name: 'Where it goes' })).toBeVisible()
  await expect(cell(page, 'Blog, English: Not planned')).toBeVisible()
  await button(page, 'All languages').click()
  await expect(cell(page, 'Blog, French: No text yet')).toBeVisible()

  // A day ahead, with a time of choice.
  await planOn(page, 'Blog, English: Not planned', dialog => dialog.getByLabel('Day').fill(day(20)))
  await expect(cell(page, /^Blog, English: Planned \w+ \d+/)).toBeVisible()
  await planOn(page, /^Blog, English: Planned/, async dialog => {
    // A day is enough. The time comes only once someone asks for one.
    await expect(dialog.getByLabel('Time', { exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Add time', exact: true }).click()
    await dialog.getByLabel('Time', { exact: true }).fill('14:30')
  })
  await expect(cell(page, /Planned .*, 2:30 PM/)).toBeVisible()
  // Tomorrow is one choice, and the menu says which day it is planned for.
  await pick(page, /^Blog, English: Planned/, 'Tomorrow')
  await expect(cell(page, /^Blog, English: Planned \w+ \d+(, \d{4})?$/)).toBeVisible()
  await cell(page, /^Blog, English: Planned/).click()
  await expect(page.getByRole('menu').getByText('Plan another day')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Tomorrow' })).toHaveAttribute('data-current', 'true')
  await page.keyboard.press('Escape')
  // A hold is in the same menu.
  await pick(page, /^Blog, English: Planned/, 'On hold')
  await expect(cell(page, /Planned .*, on hold/)).toBeVisible()
  await cell(page, /Planned .*, on hold/).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'On hold' })).toBeChecked()
  await page.getByRole('menuitemcheckbox', { name: 'On hold' }).click()
  await expect(cell(page, /^Blog, English: Planned \w+ \d+(, \d{4})?$/)).toBeVisible()
  // A past day is due, unless it is on hold.
  await planOn(page, /^Blog, English: Planned/, dialog => dialog.getByLabel('Day').fill(day(-3)))
  await expect(cell(page, /^Blog, English: Due since \w+ \d+/)).toBeVisible()
  await pick(page, /^Blog, English: Due since/, 'On hold')
  await expect(cell(page, /Planned .*, on hold/)).toBeVisible()
  await expect(cell(page, /Due/)).toHaveCount(0)
  await pick(page, /Planned .*, on hold/, 'On hold')
  await expect(cell(page, /^Blog, English: Due/)).toBeVisible()
  // Clear the plan.
  await pick(page, /^Blog, English: Due/, 'Another day or time…')
  await page.getByRole('dialog').getByRole('button', { name: 'No plan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cell(page, 'Blog, English: Not planned')).toBeVisible()
  // Not going, and back with Undo.
  await pick(page, 'Blog, French: No text yet', 'Not going')
  await expect(cell(page, 'Blog, French: Not going')).toBeVisible()
  await expect(page.getByText("Blog, French won't go out.")).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cell(page, 'Blog, French: No text yet')).toBeVisible()
  await expect(cell(page, 'Blog, French: No text yet')).toBeFocused()
  await pick(page, 'Blog, French: No text yet', 'Not going')
  await pick(page, 'Blog, French: Not going', 'Going after all')
  // Text of its own makes "No text yet" into "Not planned".
  await pick(page, 'Blog, French: No text yet', 'Text and what went out…')
  const dialog = page.getByRole('dialog')
  // No empty box: its name is there to add, as on the page.
  await expect(dialog.getByLabel('Text for Blog')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Text for Blog' }).click()
  await expect(dialog.getByLabel('Text for Blog')).toBeFocused()
  await dialog.getByLabel('Text for Blog').fill('Marée')
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cell(page, 'Blog, French: Not planned')).toBeFocused()
  await page.reload()
  await button(page, 'All languages').click()
  await expect(cell(page, 'Blog, French: Not planned')).toBeVisible()
  await pick(page, 'Blog, French: Not planned', 'Text and what went out…')
  await expect(dialog.getByLabel('Text for Blog')).toHaveValue('Marée')
})

test('plans every channel of a language at once, and Undo puts back what each had', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const blog = await addChannel(page, { name: 'Blog' })
  const news = await addChannel(page, { name: 'Bulletin' })
  const feed = await addChannel(page, { name: 'Feed' })
  const type = await addPosts(page, {
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: blog.id }, { id: news.id }, { id: feed.id }],
  })
  const entry = await addEntry(page, type, { name: 'Tide' })
  // What went out already stays as it was. To send it again, it has its own menu.
  const made = await page.request.post(`/api/v1/entries/${entry.id}/releases/en/${feed.id}/sends`, {
    data: { marker: 0, anyway: true },
  })
  expect(made.status(), await made.text()).toBe(201)
  await page.goto(`/entries/${entry.id}`)
  await planOn(page, 'Blog, English: Not planned', dialog => dialog.getByLabel('Day').fill(day(20)))
  await button(page, 'Plan every channel in English').click()
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click()
  await expect(
    page.getByText(/^Planned Blog and Bulletin for \w+ \d+(, \d{4})?\. Feed was sent already\.$/),
  ).toBeVisible()
  await expect(cell(page, /^Feed, English: Sent/)).toBeVisible()
  const tomorrow = new RegExp(
    `Planned ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day(1)}T00:00:00Z`))}(, \\d{4})?$`,
  )
  await expect(cell(page, /^Blog, English/)).toHaveAccessibleName(tomorrow)
  await expect(cell(page, /^Bulletin, English/)).toHaveAccessibleName(tomorrow)
  // Ctrl or Cmd and Z undo, as the notice says.
  await page.locator('body').press('ControlOrMeta+z')
  await expect(cell(page, 'Bulletin, English: Not planned')).toBeVisible()
  await expect(cell(page, /^Blog, English: Planned/)).not.toHaveAccessibleName(tomorrow)
  // One channel in every language, from the whole grid.
  await button(page, 'All languages').click()
  await button(page, 'Plan Bulletin in every language').click()
  await page.getByRole('menuitem', { name: 'Today' }).click()
  await expect(page.getByText(/^Planned Bulletin in every language for/)).toBeVisible()
  await expect(cell(page, /^Bulletin, English: Due today/)).toBeVisible()
  await expect(cell(page, /^Bulletin, French: Due today/)).toBeVisible()
  await button(page, 'Only English').click()
  await expect(cell(page, /^Bulletin, French/)).toHaveCount(0)
})

test('Next speaks for the language shown, and opens the menu of the channel it names', async ({ page }) => {
  await page.request.put('/api/v1/languages', { data: { languages: ['en', 'fr'], language: 'en' } })
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, {
    languages: true,
    language: 'en',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [{ ...name, perLanguage: true }],
  })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.request.patch(`/api/v1/entries/${entry.id}/releases/fr/${blog.id}`, {
    data: { marker: 0, planned: day(2), text: 'Marée' },
  })
  // In English, Next says French isn't written yet, but when it goes out is left to the French side.
  await page.goto(`/entries/${entry.id}`)
  const next = page.locator('[data-slot=next]')
  await expect(next).toContainText("French isn't written yet")
  await expect(next).not.toContainText('Planned')
  await page.goto(`/entries/${entry.id}?language=fr`)
  await next.getByRole('button', { name: /^Planned for Blog/ }).click()
  await expect(page.getByRole('menu', { name: 'Blog, French' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cell(page, /^Blog, French: Planned/)).toBeFocused()
})

test('a plan saves the entry by itself, and Enter in its day only plans', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }] })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${entry.id}`)
  const title = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(title).toBeVisible()
  await title.fill('Tide, half typed')
  await pick(page, 'Blog: Not planned', 'Another day or time…')
  await page.getByRole('dialog').getByLabel('Day').fill(day(5))
  await page.getByRole('dialog').getByLabel('Day').press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cell(page, /^Blog: Planned/)).toBeVisible()
  await expect(title).toHaveValue('Tide, half typed')
  // The name was saved when it was left, as every value on the page is.
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
  const saved = await (await page.request.get(`/api/v1/entries/${entry.id}`)).json()
  expect(saved.values.name).toBe('Tide, half typed')
})

test('a channel added later is for new entries, unless the older ones are ticked', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const social = await addChannel(page, { name: 'Social' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }] })
  const old = await addEntry(page, type, { name: 'Old' })
  await page.goto(`/types/${type.id}`)
  await openSection(page, 'Sent somewhere')
  await page.getByLabel('Add a channel to this type').selectOption('Social')
  await button(page, 'Add').click()
  await expect(page.getByLabel('Also for the 1 entry that is here already')).toHaveCount(0)
  await expect(page.getByText('Also for the entry that is here already')).toBeVisible()
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  const recent = await addEntry(page, type, { name: 'New' })
  await page.goto(`/entries/${old.id}`)
  await expect(cell(page, /^Blog:/)).toBeVisible()
  await expect(cell(page, /^Social:/)).toHaveCount(0)
  await page.goto(`/entries/${recent.id}`)
  await expect(cell(page, /^Social:/)).toBeVisible()
  // The type remembers from when.
  await page.goto(`/types/${type.id}`)
  await openSection(page, 'Sent somewhere')
  await expect(page.getByText(/Only for entries added since/)).toBeVisible()
  await button(page, 'Also for earlier ones').click()
  await button(page, 'Save').click()
  await expect(button(page, 'Save')).toHaveCount(0)
  await page.goto(`/entries/${old.id}`)
  await expect(cell(page, /^Social:/)).toBeVisible()
  expect(social.id).toBeTruthy()

  // "Also send to" on one entry
  const third = await addChannel(page, { name: 'Podcast' })
  await page.goto(`/entries/${recent.id}`)
  await button(page, 'Also send to…').click()
  await page.getByRole('menuitem', { name: 'Podcast' }).click()
  await expect(cell(page, 'Podcast: Not planned')).toBeVisible()
  await page.goto(`/entries/${old.id}`)
  await expect(cell(page, /^Podcast:/)).toHaveCount(0)
  expect(third.id).toBeTruthy()
})

test('who may plan: the permission shows once a type sends, a viewer only reads', async ({ page, browser }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }] })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.goto('/members')
  await button(page, 'Invite someone').click()
  await expect(page.getByRole('switch', { name: 'Plan, hold and record sends' })).toBeVisible()
  await page.keyboard.press('Escape')

  const viewer = await invite(page, browser, 'Vera', { role: 'viewer', usual: 'view', permissions: [] })
  await viewer.goto(`/entries/${entry.id}`)
  await expect(viewer.getByRole('heading', { name: 'Where it goes' })).toBeVisible()
  await expect(viewer.getByText('Not planned', { exact: true })).toBeVisible()
  await expect(viewer.getByRole('button', { name: /^Blog/ })).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: 'Also send to…' })).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: /^Plan / })).toHaveCount(0)
  expect(
    (
      await viewer.request.patch(`/api/v1/entries/${entry.id}/releases/en/${blog.id}`, {
        data: { marker: 0, hold: true },
      })
    ).status(),
  ).toBe(403)

  const editor = await invite(page, browser, 'Eli', { role: 'editor', usual: 'edit', permissions: ['send'] })
  await editor.goto(`/entries/${entry.id}`)
  await planOn(editor, 'Blog: Not planned', async dialog => {
    await dialog.getByLabel('Day').fill(day(4))
    await expect(dialog.getByLabel('Text for Blog')).toHaveCount(0)
  })
  await expect(editor.getByRole('button', { name: /^Blog: Planned/ })).toBeVisible()

  // View and the permission: plans, but has no text box.
  const poster = await invite(page, browser, 'Pia', { role: 'editor', usual: 'view', permissions: ['send'] })
  await poster.goto(`/entries/${entry.id}`)
  await pick(poster, /^Blog: Planned/, 'Text and what went out…')
  await expect(poster.getByRole('dialog')).toBeVisible()
  await expect(poster.getByRole('dialog').getByLabel('Text for Blog')).toHaveCount(0)
  await poster.keyboard.press('Escape')
  await pick(poster, /^Blog: Planned/, 'On hold')
  await expect(poster.getByRole('button', { name: /Planned .*, on hold/ })).toBeVisible()

  // Edit without the permission: the button leads straight to the channel's own text.
  const writer = await invite(page, browser, 'Wes', { role: 'editor', usual: 'edit', permissions: [] })
  await writer.goto(`/entries/${entry.id}`)
  await writer.getByRole('button', { name: /^Blog: Planned/ }).click()
  await expect(writer.getByRole('dialog').getByLabel('Text for Blog')).toBeVisible()
  await expect(writer.getByRole('menu')).toHaveCount(0)
})

test('the whole line of a channel opens its menu, also its name', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }] })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${entry.id}`)
  const where = page.locator('[data-kind=channel]')
  const named = (await where.getByText('Blog', { exact: true }).boundingBox())!
  await page.mouse.click(named.x + named.width / 2, named.y + named.height / 2)
  await expect(page.getByRole('menu', { name: 'Blog' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cell(page, 'Blog: Not planned')).toBeFocused()
  // Between the name and the state too.
  const line = (await where.boundingBox())!
  await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2)
  await expect(page.getByRole('menu', { name: 'Blog' })).toBeVisible()
})

test('a restored entry has lost its planned days', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }] })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${entry.id}`)
  await planOn(page, 'Blog: Not planned', dialog => dialog.getByLabel('Day').fill(day(6)))
  await expect(cell(page, /^Blog: Planned/)).toBeVisible()
  await page.request.delete(`/api/v1/entries/${entry.id}`)
  const restored = await page.request.post(`/api/v1/entries/${entry.id}/restore`)
  expect(restored.status(), await restored.text()).toBeLessThan(300)
  await page.goto(`/entries/${entry.id}`)
  await expect(cell(page, 'Blog: Not planned')).toBeVisible()
})

test('looks right on a phone and in dark mode, and works by keyboard', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Blog' })
  const long = await addChannel(page, { name: 'A newsletter with quite a long name' })
  const type = await addPosts(page, { sending: true, channels: [{ id: blog.id }, { id: long.id }] })
  const entry = await addEntry(page, type, { name: 'Tide' })
  await page.setViewportSize({ width: 375, height: 700 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`/entries/${entry.id}`)
  await expect(page.getByRole('heading', { name: 'Where it goes' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  // By keyboard: the menu opens on Enter, its items are reached with the arrows, and Escape goes back.
  await cell(page, 'Blog: Not planned').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Blog' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Today' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Tomorrow' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(cell(page, 'Blog: Not planned')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Text and what went out…' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cell(page, 'Blog: Not planned')).toBeFocused()
  await page.goto('/settings')
  await page.goto(`/types/${type.id}`)
})

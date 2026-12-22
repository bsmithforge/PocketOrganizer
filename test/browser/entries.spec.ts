import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page, context }) => {
  await context.setOffline(false)
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await removeTypes(page)
  await removeOthers(page)
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()
const read = async (page: Page, id: string) => (await page.request.get(`/api/v1/entries/${id}`)).json()
/** The first field, whose label also says when it is empty. */
const title = (page: Page) => page.getByRole('textbox', { name: /^Name/ })
const name = { name: 'Name', kind: 'text', title: true }
const song = { name: 'Song', plural: 'Songs' }

test('an entry is saved while it is written, with every kind of field', async ({ page }) => {
  const place = await addType(page, { name: 'Place', plural: 'Places', fields: [name] })
  await addEntry(page, place, { name: 'Old mill' })
  await addType(page, {
    ...song,
    fields: [
      name,
      {
        name: 'Stage',
        kind: 'choice',
        options: [{ name: 'Idea' }, { name: 'Finished' }],
        default: 'Idea',
        inList: true,
      },
      { name: 'Tempo', kind: 'number', unit: 'bpm', inList: true },
      { name: 'Lyrics', kind: 'rich_text' },
      { name: 'Moods', kind: 'tags' },
      { name: 'Played at', kind: 'link', to: [place.id], many: true },
      { name: 'Premiere', kind: 'date_time' },
      { name: 'Written', kind: 'date' },
      { name: 'Recorded', kind: 'toggle' },
      { name: 'Website', kind: 'url' },
      { name: 'For', kind: 'choices', options: [{ name: 'Band' }, { name: 'Choir' }] },
    ],
  })
  await page.goto('/t/song')
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  await page.getByRole('link', { name: 'Add Song' }).click()
  await expect(title(page)).toBeFocused()
  await page.getByLabel('Tempo').fill('13,5')
  await expect(page.getByText('Give it a name, and it will be saved.')).toBeVisible()
  await title(page).click()
  await page.keyboard.type('Harbour lights')
  // It gets its own address once it is saved, and typing goes on as if nothing happened.
  await page.waitForURL(/\/entries\/[0-9a-f-]{36}$/)
  await page.keyboard.type(' at night')
  await expect(title(page)).toHaveValue('Harbour lights at night')

  await page.getByLabel('Moods').fill('slow')
  await page.keyboard.press('Enter')
  await page.keyboard.type('warm')
  await page.getByLabel('Played at').click()
  await expect(page.getByLabel('Find something to link to').last()).toBeFocused()
  await page.keyboard.type('mill')
  await expect(page.getByRole('option', { name: 'Old mill' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Old mill' })).toBeVisible()
  await page.getByLabel('Premiere').fill('2026-12-15T20:30')
  await button(page, 'Other time zone').click()
  await page.getByLabel('Time zone of Premiere').selectOption('America/New_York')
  await page.getByLabel('Written').fill('2026-02-28')
  await page.getByRole('switch', { name: 'Recorded' }).click()
  await page.getByLabel('Website').fill('example.com')
  await page.getByLabel('Choir').check()
  await page.getByLabel('Band').check()
  await page.getByLabel('Lyrics').click()
  await page.keyboard.type('One\n- two')

  await button(page, 'Add a field to this one only').click()
  await page.getByRole('menuitem', { name: 'Short text' }).click()
  await expect(page.getByLabel('Field name')).toBeFocused()
  await page.keyboard.type('Dedicated to')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Aunt Rosa')
  await saved(page)

  await page.reload()
  await expect(title(page)).toHaveValue('Harbour lights at night')
  await expect(page.getByLabel('Stage')).toHaveValue(/.+/)
  await expect(page.getByLabel('Tempo')).toHaveValue('13.5')
  await expect(page.getByLabel('Premiere', { exact: true })).toHaveValue('2026-12-15T20:30')
  await expect(page.getByLabel('Time zone of Premiere')).toHaveValue('America/New_York')
  await expect(page.getByLabel('Website')).toHaveValue('https://example.com')
  await expect(page.getByLabel('Lyrics').getByRole('listitem')).toHaveText('two')
  await expect(page.getByLabel('Dedicated to', { exact: true })).toHaveValue('Aunt Rosa')
  const { values } = await read(page, page.url().split('/').at(-1)!)
  expect(values.lyrics).toBe('One\n\n- two')
  expect(values).toMatchObject({ moods: ['slow', 'warm'], written: '2026-02-28', recorded: true })
  expect(values.premiere).toEqual({ at: '2026-12-16T01:30:00.000Z', zone: 'America/New_York' })
  expect(values.for).toHaveLength(2)

  // Leaving at once still saves, without asking anything.
  await title(page).fill('Night lights')
  await page.getByRole('main').getByRole('link', { name: 'Songs' }).click()
  await expect(page.getByRole('row', { name: 'Night lights' })).toContainText('Idea')
  await expect(page.getByRole('row', { name: 'Night lights' })).toContainText('13.5 bpm')
  await page.getByRole('link', { name: 'Places' }).click()
  await page.getByRole('link', { name: 'Old mill' }).click()
  await expect(page.getByRole('heading', { name: 'Linked from' })).toBeVisible()
  await page.getByRole('link', { name: 'Night lights' }).click()
  await expect(title(page)).toHaveValue('Night lights')

  // The next new one starts empty, also after one that was just added.
  for (const word of ['First', 'Second']) {
    await page.getByRole('main').getByRole('link', { name: 'Songs' }).click()
    await page.getByRole('link', { name: 'Add Song' }).click()
    await expect(title(page)).toHaveValue('')
    await page.keyboard.type(word)
    await saved(page)
  }
  await page.getByRole('main').getByRole('link', { name: 'Songs' }).click()
  await expect(page.getByRole('main').getByText('3 entries')).toBeVisible()
})

test('two people can write in the same entry, and decide where they disagree', async ({ page, browser }) => {
  const fields = [name, { name: 'Tempo', kind: 'number' }, { name: 'Lyrics', kind: 'rich_text' }]
  const type = await addType(page, { ...song, fields })
  const { id } = await addEntry(page, type, { name: 'Tide', tempo: 90, lyrics: 'One' })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await page.goto(`/entries/${id}`)
  await jo.goto(`/entries/${id}`)
  await jo.getByLabel('Tempo').fill('100')
  await jo.getByLabel('Lyrics').fill('From Jo')
  await saved(jo)

  await page.getByLabel('Name').fill('High tide')
  await page.getByLabel('Lyrics').fill('From Sam')
  await expect(page.getByText('Jo changed this too, to:')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('From Jo')
  // What only one of them changed is simply there.
  await expect(page.getByLabel('Tempo')).toHaveValue('100')
  expect((await read(page, id)).values).toEqual({ name: 'High tide', tempo: 100, lyrics: 'From Jo' })
  await button(page, 'Keep mine').click()
  await saved(page)
  expect((await read(page, id)).values.lyrics).toBe('From Sam')

  await jo.getByLabel('Lyrics').fill('From Jo again')
  await expect(jo.getByText('Sam Lee changed this too, to:')).toBeVisible()
  await button(jo, 'Use theirs').click()
  await expect(jo.getByLabel('Lyrics')).toHaveText('From Sam')
  await expect(jo.getByLabel('Name')).toHaveValue('High tide')

  // Someone deletes it while it is being written in.
  await button(page, 'Delete').click()
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Moved High tide to the trash' })).toBeFocused()
  await jo.getByLabel('Lyrics').fill('Too late')
  await expect(jo.getByText('Someone put this in the trash')).toBeVisible()
  await expect(jo.getByLabel('Lyrics')).toHaveText('Too late')
})

test('nothing is lost without a connection, or by being signed out', async ({ page, context }) => {
  const type = await addType(page, { ...song, fields: [name, { name: 'Lyrics', kind: 'rich_text' }] })
  const { id } = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${id}`)
  await expect(page.getByLabel('Lyrics')).toBeVisible()
  await context.setOffline(true)
  await page.getByLabel('Lyrics').fill('Written offline')
  await expect(page.getByText("Not saved yet, because the server can't be reached.")).toBeVisible()
  let asked = ''
  page.once('dialog', dialog => {
    asked = dialog.message()
    return dialog.dismiss()
  })
  await page.getByRole('link', { name: 'Home' }).click()
  await expect.poll(() => asked).toContain("isn't saved")
  await expect(page.getByLabel('Lyrics')).toHaveText('Written offline')
  await context.setOffline(false)
  await saved(page)
  expect((await read(page, id)).values.lyrics).toBe('Written offline')

  await context.clearCookies()
  await page.getByLabel('Lyrics').fill('Written while signed out')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByLabel('Lyrics')).toBeHidden()
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password', { exact: true }).fill(owner.password)
  await button(page, 'Sign in').click()
  await expect(page.getByLabel('Lyrics')).toHaveText('Written while signed out')
  await saved(page)
  expect((await read(page, id)).values.lyrics).toBe('Written while signed out')

  // Signing out on purpose saves first, and leaves nothing behind on the page.
  await page.getByLabel('Lyrics').fill('Last words')
  await button(page, 'Sign out').click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByLabel('Lyrics')).toHaveCount(0)
})

test('what is wrong is marked, and everything else is saved', async ({ page }) => {
  const fields = [name, { name: 'Tempo', kind: 'number' }, { name: 'Email', kind: 'email' }]
  const type = await addType(page, { ...song, fields })
  await addEntry(page, type, { name: 'Other' })
  const { id } = await addEntry(page, type, { name: 'Tide' })
  await page.goto(`/entries/${id}`)
  await page.getByLabel('Tempo').fill('fast')
  await page.getByLabel('Email').fill('sam@example.com')
  await expect(page.getByText('Enter a number, such as 120 or 13.1.')).toBeVisible()
  await expect(page.getByLabel('Tempo')).toHaveValue('fast')
  await expect(page.getByText('Not everything is saved.')).toBeVisible()
  await expect.poll(async () => (await read(page, id)).values).toEqual({ name: 'Tide', email: 'sam@example.com' })
  await page.getByLabel('Tempo').fill('')
  await page.getByLabel('Name').fill('')
  await expect(page.getByText("This can't be empty.")).toBeVisible()
  await page.getByLabel('Name').fill('Tides')
  await button(page, 'Short name for files and links').click()
  await page.getByLabel('Short name for files and links').fill('other')
  await expect(page.getByText('Another entry has this short name.')).toBeVisible()
  await page.getByLabel('Short name for files and links').fill('my-tides')
  await saved(page)
  expect(await read(page, id)).toMatchObject({ key: 'my-tides', title: 'Tides' })

  // Someone takes a field out of the type while it is being filled in.
  await page.getByLabel('Email').focus()
  const hidden = type.fields.map((each: { key: string }) => (each.key === 'email' ? { ...each, hidden: true } : each))
  await page.request.patch(`/api/v1/types/${type.id}`, { data: { marker: type.marker, fields: hidden } })
  await page.getByLabel('Email').fill('kim@example.com')
  await expect(page.getByText('This field was removed from the type while you were writing')).toBeVisible()
  await expect(page.getByRole('alert').getByText('kim@example.com')).toBeVisible()
})

test('others only see what they may, and cannot change it', async ({ page, browser }) => {
  const secret = await addType(page, { name: 'Secret', plural: 'Secrets', private: true, fields: [name] })
  const type = await addType(page, {
    ...song,
    fields: [name, { name: 'About', kind: 'link', to: [secret.id], many: true }, { name: 'Lyrics', kind: 'rich_text' }],
  })
  const hush = await addEntry(page, secret, { name: 'Hush' })
  const { id } = await addEntry(page, type, { name: 'Tide', about: [hush.id], lyrics: 'One' })
  const al = await invite(page, browser, 'Al', {})
  await al.goto('/t/song')
  await expect(al.getByRole('link', { name: 'Add Song' })).toHaveCount(0)
  await expect(al.getByRole('link', { name: 'Trash' })).toHaveCount(0)
  await al.getByRole('link', { name: 'Tide' }).click()
  await expect(al.getByText("Something you can't see")).toBeVisible()
  await expect(al.getByRole('main').getByRole('textbox')).toHaveCount(0)
  await al.goto(`/entries/${hush.id}`)
  await expect(al.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
  await al.goto('/entries/new?type=song')
  await expect(al.getByRole('heading', { name: 'Nothing here' })).toBeVisible()

  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await jo.goto(`/entries/${id}`)
  await expect(jo.getByText("This links to something you don't have access to.")).toBeVisible()
  await jo.getByLabel('Lyrics').fill('Two')
  await saved(jo)
  expect((await read(page, id)).values).toEqual({ name: 'Tide', about: [hush.id], lyrics: 'Two' })

  // Losing access while writing doesn't take the text away.
  const { items } = await (await page.request.get('/api/v1/members')).json()
  const { id: joId, access, marker } = items.find((each: { name: string }) => each.name === 'Jo')
  await page.request.patch(`/api/v1/members/${joId}`, { data: { marker, access: { ...access, usual: 'none' } } })
  await jo.getByLabel('Lyrics').fill('Three')
  await expect(jo.getByText('This is no longer here.')).toBeVisible()
  await jo.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(jo.getByRole('link', { name: 'Songs' })).toHaveCount(1)
  await expect(jo.getByLabel('Lyrics')).toHaveText('Three')
})

test('the trash gives entries back, or lets go of them for good', async ({ page }) => {
  const type = await addType(page, { ...song, fields: [name, { name: 'See', kind: 'link', to: ['self'] }] })
  const tide = await addEntry(page, type, { name: 'Tide' })
  await addEntry(page, type, { name: 'Moon', see: tide.id })
  await page.goto(`/entries/${tide.id}`)
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('link', { name: 'Moon' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Tide' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Moon' }).click()
  await expect(page.getByText('In the trash')).toBeVisible()
  await page.getByRole('link', { name: 'Tide' }).click()
  await expect(page.getByText('will be gone for good in 30 days.')).toBeVisible()
  await button(page, 'Restore').click()
  await expect(page.getByLabel('Name')).toHaveValue('Tide')

  await page.request.delete(`/api/v1/entries/${tide.id}`)
  await page.goto('/t/song')
  await page.getByRole('link', { name: 'Trash' }).click()
  await button(page, 'Delete for good').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete for good' }).click()
  await expect(page.getByText('There is nothing in the trash.')).toBeVisible()
  await page.goto(`/entries/${tide.id}`)
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible()
})

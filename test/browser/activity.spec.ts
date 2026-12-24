import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, invite, openAsOwner, owner, removeOthers, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await page.request.delete('/api/v1/home')
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', { data: { marker, color: null } })
  await removeTypes(page)
  await removeOthers(page)
})

const name = { name: 'Name', kind: 'text', title: true }
const rows = (page: Page) => page.getByRole('main').getByRole('listitem')
/** Someone else writes an entry. */
const write = async (other: Page, type: { id: string }, title: string) => {
  const answer = await other.request.post('/api/v1/entries', {
    data: { type: type.id, values: { name: title }, extra: [] },
  })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.json()
}

test('says who did what, with links, and can be narrowed and paged', async ({ page, browser }) => {
  const songs = await addType(page, { name: 'Song', plural: 'Songs', fields: [name] })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  const made = await write(jo, songs, 'Jo wrote this')
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', { data: { marker, color: '#a83634' } })
  await page.goto('/')
  await page.getByRole('link', { name: 'Activity' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
  const row = rows(page).filter({ hasText: 'Jo wrote this' })
  await expect(row).toContainText('Jo added it')
  await row.getByRole('link', { name: 'Jo wrote this' }).click()
  await expect(page).toHaveURL(new RegExp(`/entries/${made.id}$`))
  await page.goBack()

  const about = page.getByLabel('What it is about')
  await about.selectOption({ label: 'Types' })
  await expect(rows(page).filter({ hasText: 'added this type' })).toBeVisible()
  await expect(rows(page).filter({ hasText: 'Jo wrote this' })).toHaveCount(0)
  await about.selectOption({ label: 'Members' })
  await expect(rows(page).filter({ hasText: 'Signed in' }).first()).toBeVisible()
  await about.selectOption({ label: 'Settings' })
  await expect(rows(page).filter({ hasText: 'the colour' })).toBeVisible()
  await expect(rows(page)).toHaveCount(1)
  await about.selectOption({ label: 'Entries' })
  await expect(rows(page).filter({ hasText: 'Jo wrote this' })).toBeVisible()
  // The choice is in the address, so that going back or sharing the link keeps it.
  await expect(page).toHaveURL(/about=entries/)

  // More than a page.
  for (let i = 0; i < 55; i++) await write(jo, songs, `Entry ${i}`)
  await page.reload()
  const first = await rows(page).count()
  expect(first).toBeLessThanOrEqual(50)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect.poll(() => rows(page).count()).toBeGreaterThan(first)
  await expect(rows(page).filter({ hasText: 'Jo wrote this' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
})

test('what someone did leads to only theirs', async ({ page, browser }) => {
  const songs = await addType(page, { name: 'Song', plural: 'Songs', fields: [name] })
  const jo = await invite(page, browser, 'Jo', { role: 'editor', usual: 'edit' })
  await write(jo, songs, 'Jo wrote this')
  await addEntry(page, songs, { name: 'Sam wrote this' })
  await page.getByRole('link', { name: 'Members' }).click()
  await page.getByRole('link', { name: /^Jo\b/ }).click()
  await page.getByRole('link', { name: 'What Jo did' }).click()
  await expect(rows(page).filter({ hasText: 'Jo wrote this' })).toBeVisible()
  await expect(rows(page).filter({ hasText: 'Sam wrote this' })).toHaveCount(0)
  await expect(page).toHaveURL(/by=/)
  await page.getByRole('button', { name: 'Show everyone' }).click()
  await expect(rows(page).filter({ hasText: 'Sam wrote this' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show everyone' })).toHaveCount(0)
})

test('someone without the permissions gets there from the home screen, and sees only what they may', async ({
  page,
  browser,
}) => {
  const songs = await addType(page, { name: 'Song', plural: 'Songs', fields: [name] })
  const tools = await addType(page, { name: 'Tool', plural: 'Tools', fields: [name] })
  await addEntry(page, songs, { name: 'Harbour lights' })
  await addEntry(page, tools, { name: 'Secret hammer' })
  const pat = await invite(page, browser, 'Pat', { role: 'viewer', usual: 'none', types: { [songs.id]: 'view' } })
  await pat.goto('/')
  await expect(pat.getByRole('link', { name: 'Activity' })).toHaveCount(0)
  await pat.getByRole('link', { name: 'See everything that happened' }).click()
  await expect(pat.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
  await expect(rows(pat).filter({ hasText: 'Harbour lights' })).toBeVisible()
  await expect(pat.locator('body')).not.toContainText(/hammer|Tools/i)
  // Nothing about people or settings is on offer, and asking for it gives nothing.
  await expect(pat.getByLabel('What it is about').locator('option')).toHaveText(['Everything', 'Entries', 'Types'])
  for (const subject of ['people', 'settings']) {
    const answer = await pat.request.get(`/api/v1/activity?about=${subject}`)
    expect((await answer.json()).items ?? []).toEqual([])
  }
  const all = JSON.stringify(await (await pat.request.get('/api/v1/activity')).json())
  expect(all).not.toMatch(/hammer|sam@example/i)
  expect(all).not.toContain('signed_in')
})

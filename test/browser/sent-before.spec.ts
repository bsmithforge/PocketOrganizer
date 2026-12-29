// Where the posts of a folder were sent before, asked once for each channel when it is brought into a list, and who sent
// what a file says was sent. Channels can only be removed, never deleted, and the first test of sending.spec.ts needs an install that has never had one. This
// file sorts after it.

import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { addChannel, addType, openAsOwner, removeTypes } from './people.ts'

const posts = fileURLToPath(new URL('../folders/samples/blog-minima/files/_posts', import.meta.url))
const items = async (page: Page, path: string) => (await (await page.request.get(`/api/v1${path}`)).json()).items

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(({ page }) => removeTypes(page))

test('asks once for each channel where the posts of a folder were sent before', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Posts blog' })
  const news = await addChannel(page, { name: 'Posts letter' })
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
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose a folder' }).click(),
  ])
  await chooser.setFiles(posts)
  const region = page.getByRole('region', { name: 'Were these sent before?' })
  const onBlog = region.getByRole('radiogroup', { name: 'Posts blog' })
  await expect(onBlog.getByRole('radio', { name: 'Not planned' })).toBeChecked()
  await expect(region).toContainText('Marked as not going to Posts letter.')
  await onBlog.getByText('Already sent').click()
  await region.getByRole('radiogroup', { name: 'Posts letter' }).getByText('Not going', { exact: true }).click()
  await page.locator('[data-part=import-bar]').getByRole('button', { name: 'Add 6 posts' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Added 6 posts' })).toBeVisible()
  const [first] = await items(page, `/entries?type=${type.id}`)
  const releases = JSON.stringify(await (await page.request.get(`/api/v1/entries/${first.id}/releases`)).json())
  expect(releases).toContain('"times":1')
  expect(releases).toContain('"going":false')
})

test('says who sent what a file says was sent', async ({ page }) => {
  const blog = await addChannel(page, { name: 'Posts blog' })
  const type = await addType(page, {
    name: 'Post',
    plural: 'Posts',
    sending: true,
    channels: [{ id: blog.id }],
    fields: [{ name: 'Title', kind: 'text', title: true, shared: true }],
  })
  const sends = ['      - { at: 2025-12-05 12:00, by: Alex Kim }', '      - { at: 2025-12-04 12:00, by: Sam Lee }']
  // Only a file that the app wrote says who sent what.
  const top = 'type: post\nid: 01a2c2e8-0be3-7000-997c-fba5c9e6fae9\nkey: winter-hours\ntitle: Winter hours'
  const file = `---\n${top}\nreleases:\n  Posts blog:\n    sent:\n${sends.join('\n')}\n---\n`
  await page.goto(`/t/${type.key}`)
  await page.getByRole('button', { name: 'More for Posts' }).click()
  await page.getByRole('menuitem', { name: 'Bring in files…' }).click()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose files or a zip' }).click(),
  ])
  await chooser.setFiles({ name: 'winter-hours.md', mimeType: 'text/markdown', buffer: Buffer.from(file) })
  await page.locator('[data-part=import-bar]').getByRole('button', { name: 'Add 1 post' }).click()
  await page.getByRole('main').getByRole('link', { name: 'Winter hours', exact: true }).click()
  await page.getByRole('button', { name: /^Posts blog: / }).click()
  await page.getByRole('menuitem', { name: 'Text and what went out…' }).click()
  const [first, second] = [0, 1].map(i => page.getByRole('dialog').locator('[data-slot=send]').nth(i))
  await expect(first!).toContainText('Alex Kim, from a file')
  await expect(first!.getByTitle(/^Brought in by Sam Lee, /)).toBeVisible()
  // One that whoever brings it recorded is theirs, as always.
  await expect(second!).toContainText('recorded by Sam Lee')
  await page.keyboard.press('Escape')
  // The story says the same, with the day it was written down when that is another. Nobody said it was noon.
  const story = page.getByRole('region', { name: 'Story' })
  await expect(story.getByText('Sent to Posts blog · Alex Kim, from a file')).toBeVisible()
  await expect(story.getByText(/^Sent to Posts blog · Sam Lee recorded it on /)).toBeVisible()
})

// Where the posts of a folder were sent before, asked once for each channel when it is brought into a list. Channels can
// only be removed, never deleted, and the first test of sending.spec.ts needs an install that has never had one. This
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

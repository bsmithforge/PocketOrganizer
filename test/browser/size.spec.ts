// How much has to arrive before someone sees their first screen.

import { gzipSync } from 'node:zlib'
import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

/** From "Size budgets" in the spec. */
const most = 300

async function checkSize(page: Page, open: () => Promise<void>) {
  const sizes = new Map<string, Promise<number>>()
  page.on('response', answer => {
    if (!new URL(answer.url()).pathname.endsWith('.js')) return
    expect(answer.headers()['content-encoding'], answer.url()).toBeTruthy()
    // The way it arrives without HTTPS, which is the larger of the two.
    sizes.set(
      answer.url(),
      answer.body().then(each => gzipSync(each).length),
    )
  })
  await open()
  await page.waitForLoadState('networkidle')
  const all = await Promise.all(sizes.values())
  const bytes = all.reduce((sum, each) => sum + each, 0)
  console.log(`${bytes} bytes of gzipped JavaScript (${(bytes / 1024).toFixed(2)} KiB)`)
  expect(bytes / 1024, 'KiB of scripts').toBeLessThan(most)
  expect([...sizes.keys()].filter(url => /\/(arrange|peek-card)-/.test(url))).toEqual([])
}

test('the first screen needs little to load', async ({ page }) => {
  await checkSize(page, () => openAsOwner(page))
})

test('all five widgets fit on a first visit too', async ({ page, browser }) => {
  await openAsOwner(page)
  const type = await addType(page, {
    name: 'Event',
    plural: 'Events',
    calendar: true,
    sending: true,
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  // The page we set up on has already loaded the app. Start again with a cold cache.
  const fresh = await browser.newPage({ storageState: await page.context().storageState() })
  try {
    await addEntry(page, type, { name: 'Spring fair' })
    const made = await page.request.post(`/api/v1/types/${type.id}/boards`, {
      data: { name: 'Stage', lanes: ['Idea', 'Done'], view: 'Stage board', shape: {} },
    })
    expect(made.status(), await made.text()).toBe(201)
    const { view } = await made.json()
    const widgets = [
      { id: 'calendar', kind: 'calendar' },
      { id: 'to_send', kind: 'to_send' },
      { id: type.id, kind: 'list', type: type.id },
      { id: 'recent', kind: 'recent' },
      { id: view.id, kind: 'board', type: type.id, view: view.id, wide: true },
    ]
    expect((await page.request.put('/api/v1/home', { data: { widgets } })).status()).toBe(200)
    await checkSize(fresh, async () => {
      await fresh.goto(new URL('/', page.url()).href)
      for (const { kind } of widgets) await expect(fresh.locator(`[data-widget="${kind}"]`)).toBeVisible()
      for (const kind of ['list', 'board'])
        await expect(fresh.locator(`[data-widget="${kind}"]`).getByRole('link', { name: 'Spring fair' })).toBeVisible()
    })
  } finally {
    await page.request.delete('/api/v1/home')
    await fresh.close()
    await removeTypes(page)
  }
})

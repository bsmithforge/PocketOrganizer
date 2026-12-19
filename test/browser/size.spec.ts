// How much has to arrive before someone sees their first screen.

import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { openAsOwner } from './people.ts'

/** From "Size budgets" in the spec. */
const most = 285

test('the first screen needs little to load', async ({ page }) => {
  const sizes = new Map<string, Promise<number>>()
  page.on('response', answer => {
    if (!answer.url().endsWith('.js')) return
    expect(answer.headers()['content-encoding'], answer.url()).toBeTruthy()
    // The way it arrives without HTTPS, which is the larger of the two.
    sizes.set(
      answer.url(),
      answer.body().then(each => gzipSync(each).length),
    )
  })
  await openAsOwner(page)
  await page.waitForLoadState('networkidle')
  const all = await Promise.all(sizes.values())
  expect(all.reduce((sum, each) => sum + each, 0) / 1024, 'KB of scripts').toBeLessThan(most)
})

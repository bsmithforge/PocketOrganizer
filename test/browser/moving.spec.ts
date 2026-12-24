import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(({ page }) => removeTypes(page))

/** Writes down what moves each time the browser moves from one screen to the next. */
async function watchMoves(page: Page) {
  await page.addInitScript(() => {
    const seen: string[][] = []
    Object.assign(window, { seen })
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (update?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
      const transition = start(update)
      transition.ready.then(
        () =>
          seen.push(
            document
              .getAnimations()
              .map(each => (each.effect as KeyframeEffect).pseudoElement ?? '')
              .filter(Boolean),
          ),
        () => seen.push(['skipped']),
      )
      return transition
    }
  })
  return async () => (await page.evaluate(() => (window as unknown as { seen: string[][] }).seen)) ?? []
}

async function plants(page: Page) {
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  for (const name of ['Aloe', 'Fern', 'Juniper']) await addEntry(page, type, { name })
  return type
}

const grows = '::view-transition-group(entry)'

test('a row grows into its page and the page shrinks back into it, unless less movement is asked for', async ({
  page,
}) => {
  const moves = await watchMoves(page)
  await plants(page)
  await page.goto('/t/plant')
  await page.getByRole('row').filter({ hasText: 'Fern' }).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fern')
  await expect.poll(async () => (await moves()).at(-1)).toContain(grows)

  // Back by the page's own link, and by the browser's.
  await page.getByRole('main').getByRole('link', { name: 'Plants' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Fern' })).toBeVisible()
  await expect.poll(async () => (await moves()).length).toBe(2)
  expect((await moves()).at(-1)).toContain(grows)
  await page.getByRole('row').filter({ hasText: 'Aloe' }).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aloe')
  await page.goBack()
  await expect(page.getByRole('row').filter({ hasText: 'Aloe' })).toBeVisible()
  await expect.poll(async () => (await moves()).length).toBe(4)
  expect((await moves()).every(each => each.includes(grows))).toBe(true)

  // Searching only changes the address, so nothing moves.
  await page.getByRole('searchbox').fill('Jun')
  await expect(page.getByRole('row').filter({ hasText: 'Aloe' })).toHaveCount(0)
  expect(await moves()).toHaveLength(4)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('row').filter({ hasText: 'Juniper' }).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Juniper')
  await expect.poll(async () => (await moves()).length).toBe(5)
  expect((await moves()).at(-1)).toEqual([])
})

test('a new entry stays where it is when it is first saved, and so does the first screen', async ({ page }) => {
  const moves = await watchMoves(page)
  await plants(page)
  await page.goto('/t/plant')
  await page.getByRole('link', { name: 'Add Plant' }).click()
  const name = page.getByRole('textbox', { name: 'Name' })
  await expect(name).toBeFocused()
  // Coming from the list is one move, which the browser reports a moment later.
  await expect.poll(async () => (await moves()).length).toBe(1)
  await page.keyboard.type('Willow')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/entries\/(?!new)/)
  await expect(name).toHaveValue('Willow')
  await page.waitForTimeout(300)
  expect(await moves()).toHaveLength(1)
  // Nor does the first screen, so that nothing covers it while someone already points at it.
  await page.reload()
  await expect(name).toHaveValue('Willow')
  expect(await moves()).toEqual([])
})

test('Space on a row shows its card at once, and closes it again', async ({ page }) => {
  await plants(page)
  await page.goto('/t/plant')
  const link = page.getByRole('row').filter({ hasText: 'Fern' }).getByRole('link')
  await link.focus()
  const card = page.locator('[data-card="peek"]')
  // Reaching it shows the card after a moment, and Escape closes it.
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  const top = await page.evaluate(() => scrollY)
  await page.keyboard.press('Space')
  await expect(card).toBeVisible({ timeout: 300 })
  await expect(card).toContainText('Fern')
  await page.keyboard.press('Space')
  await expect(card).toBeHidden()
  // Space didn't scroll the page, or follow the link.
  expect(await page.evaluate(() => scrollY)).toBe(top)
  await expect(page).toHaveURL(/\/t\/plant/)
})

test('back on a list, it is where it was from the first moment, with the focus on the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  const type = await addType(page, {
    name: 'Plant',
    plural: 'Plants',
    fields: [{ name: 'Name', kind: 'text', title: true }],
  })
  for (let i = 1; i <= 16; i++) await addEntry(page, type, { name: `Plant ${String(i).padStart(2, '0')}` })
  await page.goto('/t/plant')
  const last = page.locator('[data-slot="line"]').last().getByRole('link').first()
  // Reached and chosen at once, before the browser says that the page scrolled: the router then has no place to go
  // back to, and the list itself has to find it.
  const top = await last.evaluate(link => {
    ;(link as HTMLElement).focus()
    const { top } = link.getBoundingClientRect()
    ;(link as HTMLElement).click()
    return top
  })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Each frame from now on, as long as the list is there.
  await page.evaluate(() => {
    const seen: number[] = []
    Object.assign(window, { seen })
    const look = () => {
      if (document.querySelector('[data-slot="line"]')) seen.push(scrollY)
      if (seen.length < 30) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.goBack()
  await expect(last).toBeFocused()
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: number[] }).seen.length)).toBe(30)
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  expect(seen.filter(each => each === 0)).toEqual([])
  expect((await last.boundingBox())!.y).toBeCloseTo(top, 0)
})

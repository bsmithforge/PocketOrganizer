import { expect, type Page, test } from '@playwright/test'
import { invite, openAsOwner, otherPerson, owner, removeOthers } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(async ({ page }) => {
  const { email, password } = owner
  await page.request.post('/api/v1/session', { data: { email, password } })
  await page.request.delete('/api/v1/brand/logo')
  const { marker } = await (await page.request.get('/api/v1/brand')).json()
  await page.request.patch('/api/v1/brand', {
    data: { marker, name: 'Harbour', timeZone: 'Europe/Paris', color: null, versions: 50 },
  })
  await removeOthers(page)
})

// A picture of one pixel, and one that is drawn rather than photographed.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="50"><rect width="200" height="50" fill="#c00"/><script>window.x=1</script></svg>',
)
const brand = async (page: Page) => (await page.request.get('/api/v1/brand')).json()
const primary = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())
const signedOut = async (browser: Parameters<typeof otherPerson>[0]) => {
  const other = await otherPerson(browser)
  await other.goto('/')
  await expect(other.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  return other
}

test('the name, time zone, versions and color are changed, and seen where they belong', async ({ page, browser }) => {
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  const before = await primary(page)
  await page.getByLabel('Name', { exact: true }).fill('Lighthouse')
  await page.getByLabel('Time zone').selectOption('Asia/Tokyo')
  await page.getByLabel('Earlier versions').selectOption('100')
  await page.getByRole('radio', { name: 'Red' }).click()
  await expect.poll(() => primary(page)).not.toBe(before)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  expect(await brand(page)).toMatchObject({
    name: 'Lighthouse',
    timeZone: 'Asia/Tokyo',
    versions: 100,
    color: '#a83634',
  })
  await expect(page).toHaveTitle('Settings · Lighthouse')

  await page.reload()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Lighthouse')
  await expect(page.getByLabel('Time zone')).toHaveValue('Asia/Tokyo')
  await expect(page.getByRole('radio', { name: 'Red' })).toBeChecked()

  const other = await signedOut(browser)
  await expect(other.getByText('Lighthouse', { exact: true })).toBeVisible()
  await expect(other).toHaveTitle(/Lighthouse/)
  expect(await primary(other)).toBe(await primary(page))
})

test('fewer versions come with a warning', async ({ page }) => {
  await page.goto('/settings')
  await page.getByLabel('Earlier versions').selectOption('10')
  await expect(page.getByText('the oldest are deleted for good')).toBeVisible()
  await page.getByLabel('Earlier versions').selectOption('100')
  await expect(page.getByText('the oldest are deleted for good')).toHaveCount(0)
})

test('a color is shown at once, and goes back when leaving without saving', async ({ page }) => {
  await page.goto('/settings')
  const before = await primary(page)
  await page.getByRole('radio', { name: 'Purple' }).click()
  const shown = await primary(page)
  expect(shown).not.toBe(before)
  // Any other color, from the picker.
  await page.getByLabel('Any other color').evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '#ff00aa')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect.poll(() => primary(page)).not.toBe(shown)
  await page.getByRole('link', { name: 'Home' }).first().click()
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
  expect(await primary(page)).toBe(before)
  expect((await brand(page)).color).toBeNull()
})

test('a color can be chosen with the keyboard', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('radio', { name: 'Default' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Teal' })).toBeChecked()
  await expect(page.getByRole('radiogroup', { name: 'Color' })).toBeVisible()
})

test('a logo is drawn again, shown on the sign-in page and in the tab, and taken away', async ({ page, browser }) => {
  await page.goto('/settings')
  await page.locator('input[type=file]').setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
  const { logo } = await brand(page)
  expect(logo).toMatch(/^\/api\/v1\/logo\//)
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', logo)
  await expect(page.getByRole('main').locator('img').first()).toBeVisible()
  const other = await signedOut(browser)
  const shown = other.getByRole('main').locator('img').first()
  await expect(shown).toHaveAttribute('src', logo)
  await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  // What is kept is the picture drawn again, not what was sent.
  const kept = await page.request.get(logo)
  expect(kept.headers()['content-type']).toBe('image/png')

  // A drawing is drawn again too, and nothing of its script is kept.
  await page.locator('input[type=file]').setInputFiles({ name: 'mark.svg', mimeType: 'image/svg+xml', buffer: svg })
  await expect.poll(async () => (await brand(page)).logo).not.toBe(logo)
  const second = await page.request.get((await brand(page)).logo)
  expect(second.headers()['content-type']).toBe('image/png')
  expect((await second.body()).includes('script')).toBe(false)

  await page.getByRole('button', { name: 'Use the default' }).click()
  await expect(page.getByRole('button', { name: 'Use the default' })).toHaveCount(0)
  expect((await brand(page)).logo).toBeNull()
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', '/icon.svg')
})

test('something that is not a picture is refused with words', async ({ page }) => {
  await page.goto('/settings')
  const before = (await brand(page)).logo
  const text = Buffer.from('this is not a picture')
  await page.locator('input[type=file]').setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: text })
  await expect(page.getByText("This can't be opened as a picture")).toBeVisible()
  expect((await brand(page)).logo).toBe(before)
  // Sent without the page drawing it again, the server says no as well.
  const sent = await page.request.put('/api/v1/brand/logo', { data: text })
  expect(sent.status()).toBeGreaterThanOrEqual(400)
  expect(sent.status()).toBeLessThan(500)
})

test('someone without the permission has no way in', async ({ page, browser }) => {
  const sam = await invite(page, browser, 'Pat', { role: 'editor', usual: 'edit' })
  await sam.goto('/')
  await expect(sam.getByRole('link', { name: 'Settings' })).toHaveCount(0)
  await sam.goto('/settings')
  await expect(sam.getByText("You don't have permission to change the settings.")).toBeVisible()
  await expect(sam.getByRole('button', { name: 'Save' })).toHaveCount(0)
  // What they can see is theirs to take out all the same, where they have a page of their own.
  await expect(sam.getByRole('button', { name: 'Download everything' })).toHaveCount(0)
  await sam.getByRole('link', { name: /Pat$/ }).click()
  await expect(sam.getByRole('heading', { name: 'Everything as files' })).toBeVisible()
  const [file] = await Promise.all([
    sam.waitForEvent('download'),
    sam.getByRole('button', { name: 'Download everything' }).click(),
  ])
  expect(file.suggestedFilename()).toMatch(/\.zip$/)
  // Someone with Settings has it there alone.
  await page.goto('/account')
  await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Everything as files' })).toHaveCount(0)
  expect((await sam.request.get('/api/v1/brand')).status()).toBe(403)
  const { marker } = await brand(page)
  expect((await sam.request.patch('/api/v1/brand', { data: { marker, name: 'Mine' } })).status()).toBe(403)
  expect((await sam.request.delete('/api/v1/brand/logo')).status()).toBe(403)
  expect((await brand(page)).name).toBe('Harbour')
})

test('two people changing the settings at once do not overwrite each other', async ({ page, browser }) => {
  const second = await invite(page, browser, 'Ada', { role: 'admin', usual: 'edit', permissions: ['settings'] })
  await page.goto('/settings')
  await second.goto('/settings')
  await page.getByLabel('Name', { exact: true }).fill('First')
  await second.getByLabel('Name', { exact: true }).fill('Second')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await second.getByRole('button', { name: 'Save' }).click()
  await expect(second.getByRole('alert')).toBeVisible()
  expect((await brand(page)).name).toBe('First')
  // Looking again gives what is there now, and saving then works.
  await second.reload()
  await expect(second.getByLabel('Name', { exact: true })).toHaveValue('First')
  await second.getByLabel('Name', { exact: true }).fill('Second')
  await second.getByRole('button', { name: 'Save' }).click()
  await expect(second.getByText('Saved', { exact: true })).toBeVisible()
  expect((await brand(page)).name).toBe('Second')
})

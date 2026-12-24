import { expect, test } from '@playwright/test'
import { openAsOwner, otherPerson } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))

test('invites someone, who gets the chosen access and no more', async ({ page, browser }) => {
  await page.getByRole('link', { name: 'Members' }).click()
  await page.getByRole('button', { name: 'Invite someone' }).click()
  await page.getByLabel('Their email').fill('jo@example.com')
  await page.getByRole('radio', { name: 'Viewer' }).click()
  await page.getByRole('switch', { name: 'Manage members' }).click()
  await page.getByRole('button', { name: 'Make a link' }).click()
  const link = await page.getByLabel('Invitation link').inputValue()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'jo@example.com' })).toContainText('Viewer, with changes')

  const jo = await otherPerson(browser)
  // Opening the link again and again doesn't use it up.
  for (let i = 0; i < 3; i++) await jo.goto(link)
  await jo.reload()
  await jo.getByLabel('Your name').fill('Jo Park')
  await jo.getByLabel('Choose a password').fill('another password')
  await jo.getByRole('button', { name: 'Join' }).click()
  await expect(jo.getByRole('heading', { name: 'Home' })).toBeVisible()

  await jo.getByRole('link', { name: 'Members' }).click()
  await jo.getByRole('button', { name: 'Invite someone' }).click()
  await expect(jo.getByRole('radio', { name: 'Admin' })).toBeDisabled()
  await expect(jo.getByRole('switch', { name: 'Change types' })).toBeDisabled()
  await expect(jo.getByRole('radio', { name: 'View Can read them' })).toBeEnabled()
  await jo.keyboard.press('Escape')
  await jo.getByRole('link', { name: 'Sam Lee' }).click()
  await expect(jo.getByText('Sam Lee may do more than you')).toBeVisible()
  await expect(jo.getByRole('button', { name: 'Remove' })).toHaveCount(0)

  // The owner changes Jo's access, helps with a password, and removes them.
  await page.reload()
  await page.getByRole('link', { name: 'Jo Park' }).click()
  await page.getByRole('switch', { name: 'Manage members' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await jo.reload()
  await expect(jo.getByRole('link', { name: 'Members' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Make a link' }).click()
  const reset = await page.getByLabel('Link for a new password').inputValue()
  const phone = await otherPerson(browser)
  await phone.goto(reset)
  await phone.getByLabel('New password').fill('a third password')
  await phone.getByRole('button', { name: 'Save and sign in' }).click()
  await expect(phone.getByRole('heading', { name: 'Home' })).toBeVisible()
  await jo.reload()
  await expect(jo.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  await page.getByRole('button', { name: 'Remove Jo Park' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove Jo Park' }).click()
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
  await expect(page.getByText('Jo Park')).toHaveCount(0)
  await phone.reload()
  await expect(phone.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('a replaced or used link says so, and a link for someone else asks first', async ({ page, browser }) => {
  await page.goto('/members')
  await page.getByRole('button', { name: 'Invite someone' }).click()
  await page.getByLabel('Their email').fill('al@example.com')
  await page.getByRole('button', { name: 'Make a link' }).click()
  const first = await page.getByLabel('Invitation link').inputValue()
  await page.getByRole('button', { name: 'Done' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'al@example.com' })
  await row.getByRole('button', { name: 'New link' }).click()
  const second = await page.getByLabel('Invitation link').inputValue()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(row).toHaveCount(1)

  const al = await otherPerson(browser)
  await al.goto(first)
  await expect(al.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await page.goto(second)
  await expect(page.getByRole('heading', { name: "You're signed in as Sam Lee" })).toBeVisible()
  await page.goto('/members')
  await row.getByRole('button', { name: 'Cancel invitation' }).click()
  await expect(page.getByText('al@example.com')).toHaveCount(0)
})

test('changes a name, and needs the password for anything more', async ({ page }) => {
  await page.getByRole('link', { name: 'Your account' }).click()
  await page.getByLabel('Name').fill('Sam Leigh')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('Saved')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Your account: Sam Leigh' })).toBeVisible()
  await page.getByLabel('Name').fill('Sam Lee')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByRole('link', { name: 'Your account: Sam Lee' })).toBeVisible()

  await page.getByLabel('New email').fill('new@example.com')
  await page.getByRole('button', { name: 'Change email' }).click()
  await expect(page.getByText('Enter a password.')).toBeVisible()
})

test('works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const path of ['/', '/members', '/types/new', '/types/new?from=event', '/account', '/nothing']) {
    await page.goto(path)
    await page.getByRole('heading', { level: 1 }).waitFor()
    const tooWide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    expect([path, tooWide]).toEqual([path, false])
  }
})

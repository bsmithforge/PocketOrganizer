// Ways to change an entry on its page, as someone would: reaching for a value, typing, and Enter.

import { expect, type Page } from '@playwright/test'

const exactly = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

/** The line of a field on an entry's page, found by its name. */
export const line = (page: Page, name: string) =>
  page
    .locator('[data-slot=field-line]')
    .filter({ has: page.locator('[data-slot=field-line-name] > :first-child', { hasText: exactly(name) }) })

/** Opens a field's editor: by its value, or by the button that adds it while it is empty. */
export async function reach(page: Page, name: string) {
  const add = page.getByRole('button', { name: `Add ${name}`, exact: true })
  await add.or(line(page, name).locator('[data-back]').first()).click()
}

/** Writes in a field and saves it with Enter. The name of the entry is always ready to write in. */
export async function fillIn(page: Page, name: string, text: string) {
  // Not the button that shows the value, which is labelled by the name too.
  const box = page.getByLabel(name, { exact: true }).and(page.locator('input, textarea, select'))
  await page.locator('[data-slot=face]').waitFor()
  if (!(await box.isVisible())) await reach(page, name)
  await box.fill(text)
  await box.press('Enter')
}

/** Chooses one option of a single choice, which saves it. */
export async function choose(page: Page, name: string, option: string) {
  await reach(page, name)
  await page.getByRole('menuitemradio', { name: option, exact: true }).click()
}

/** Waits until everything written was saved. */
export const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 10_000 })

/** Picks a date, which saves it and closes its line at once. */
export async function pickDate(page: Page, name: string, date: string) {
  await reach(page, name)
  const box = page.getByLabel(name, { exact: true }).and(page.locator('input'))
  await box.fill(date)
  // Closes by itself when it was picked, and with Enter when it looks as if it was typed.
  await expect(box)
    .toBeHidden({ timeout: 1000 })
    .catch(() => box.press('Enter'))
  await expect(box).toBeHidden()
}

/** Adds a field for this one entry only. Its value can be typed at once, because the cursor is in it. */
export async function addOwn(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Add…' }).click()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}

/** Chooses something from the "⋯" menu of an entry. */
export async function fromMenu(page: Page, item: string | RegExp) {
  await page.getByRole('button', { name: 'More entry options' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

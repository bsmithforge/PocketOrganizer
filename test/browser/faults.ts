// What a screen reader or a keyboard would meet on a page, as axe finds it.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'

/** The little of axe that is used. */
interface Axe {
  run(
    context: Document,
    options: object,
  ): Promise<{ violations: { id: string; help: string; nodes: { target: unknown[] }[] }[] }>
}

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
/** What WCAG 2.2 level AA asks for. The "best-practice" rules are left out on purpose, because they are advice, not the standard. */
const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Everything that axe finds, as short lines that say where to look. */
export async function faults(page: Page) {
  // Menus and dialogs fade in, and half way they would look too pale.
  await page.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished.catch(() => undefined))))
  // Not as a script tag, which the page's security rules refuse.
  await page.evaluate(axe)
  const found = await page.evaluate(
    async tags =>
      (await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: { type: 'tag', values: tags } }))
        .violations,
    rules,
  )
  return found.map(each => `${each.id}: ${each.nodes[0]?.target.join(' ')} (${each.help})`)
}

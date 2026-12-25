// A file is saved all at once or not at all, even when the last thing it does fails.

import { expect, test, vi } from 'vitest'
import { bringBack, download, logOf, withLine } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { setUp } from './sends-tools.ts'

const failing = vi.hoisted(() => ({ on: false }))
vi.mock('../../src/server/actions/sends.ts', async real => {
  const actions = await real<typeof import('../../src/server/actions/sends.ts')>()
  return {
    ...actions,
    markSent: (...given: Parameters<typeof actions.markSent>) => {
      if (failing.on) throw new Error('Broken on purpose')
      return actions.markSent(...given)
    },
  }
})
vi.mock('../../src/server/problem.ts', async real => ({
  ...(await real<typeof import('../../src/server/problem.ts')>()),
  say: () => {},
}))

onBothEngines('an entry as a file', db => {
  test('is saved all at once, or not at all', async () => {
    const { owner, make, blog, social, gridOf } = await setUp(db())
    const post = await make({ name: 'Hello', code: 'A1' })
    const file = withLine(await download(owner, post.id), 'code', 'code: A2').replace(
      /_version: .*\n/,
      [
        ...[
          'log:',
          '  - { at: 2026-12-20, text: Wrote it }',
          'releases:',
          `  ${social.name}:`,
          '    planned: 2027-01-04',
        ],
        ...[`  ${blog.name}:`, '    sent:', '      - { at: 2026-12-24 10:00 }', ''],
      ].join('\n'),
    )
    const before = [(await owner.ask('GET', `/entries/${post.id}`)).json, await gridOf(owner, post.id)]
    failing.on = true
    try {
      const { status, codes } = await bringBack(owner, post.id, file)
      expect([status, codes]).toEqual([500, ['unexpected']])
    } finally {
      failing.on = false
    }
    expect([(await owner.ask('GET', `/entries/${post.id}`)).json, await gridOf(owner, post.id)]).toEqual(before)
    expect(await logOf(owner, post.id)).toEqual([])

    expect((await bringBack(owner, post.id, file)).status).toBe(200)
    expect((await owner.ask('GET', `/entries/${post.id}`)).json.values.code).toBe('A2')
    expect((await logOf(owner, post.id)).map(each => each.text)).toEqual(['Wrote it'])
  })
})

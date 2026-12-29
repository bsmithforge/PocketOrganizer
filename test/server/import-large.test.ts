// Large folders, as people have them, are looked at within seconds, and everyone else gets their turn meanwhile. Each
// is large enough to take far longer than its limit when something is looked for in a list again for every file.

import { expect, test } from 'vitest'
import { setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { asJson, send } from './file-tools.ts'
import { zipOf } from './folder-tools.ts'

const some = (count: number, make: (i: number) => string) => Array.from({ length: count }, (_, i) => make(i))
const files = (count: number, path: (i: number) => string, text: (i: number) => string) =>
  new Map(some(count, i => path(i)).map((each, i) => [each, text(i)]))

const seconds = 10

const large: [what: string, files: () => Map<string, string>, entries: number][] = [
  [
    'notes that link to each other by name',
    () =>
      files(
        8000,
        i => `n${i}.md`,
        i => `[[n${(i + 1) % 8000}]]`,
      ),
    8000,
  ],
  [
    'notes with thousands of links',
    () =>
      files(
        60,
        i => `n${i}.md`,
        () => some(3000, i => `[[n${i % 60}]]`).join(),
      ),
    60,
  ],
  [
    'files that say their language in their name',
    () =>
      files(
        8000,
        i => `x${i}.en.md`,
        () => 'Hi',
      ),
    8000,
  ],
  [
    'files with one name in thousands of folders',
    () =>
      files(
        8000,
        i => `d${i}/note.md`,
        () => 'Hi',
      ),
    8000,
  ],
  ['a file with thousands of names in YAML', () => one('---', i => `a${i}: 1`, 30_000), 1],
  ['a file with thousands of names in TOML', () => one('+++', i => `a${i} = 1`, 10_000), 1],
  [
    'files with names that no other has',
    () =>
      files(
        1000,
        i => `n${i}.md`,
        i => `---\n${some(30, each => `k${i}x${each}: v`).join('\n')}\n---\n`,
      ),
    1000,
  ],
]
function one(mark: string, line: (i: number) => string, count: number) {
  return new Map([['a.md', `${mark}\n${some(count, line).join('\n')}\n${mark}\nHi\n`]])
}

onBothEngines('looking at a large folder', db => {
  for (const [what, make, entries] of large)
    test(`takes seconds, for ${what}`, { timeout: 120_000 }, async () => {
      const place = await setUpInstall(db())
      const zip = new Uint8Array(await zipOf(make(), 'folder'))
      let last = performance.now()
      let longest = 0
      const turns = setInterval(() => {
        longest = Math.max(longest, performance.now() - last)
        last = performance.now()
      }, 10)
      const started = performance.now()
      const answer = await send(place, place.owner, 'POST', '/imports', zip)
      const took = performance.now() - started
      await new Promise(done => setTimeout(done, 20))
      clearInterval(turns)
      expect((await asJson(answer)).counts).toMatchObject({ added: entries, unreadable: 0 })
      expect(took).toBeLessThan(seconds * 1000)
      expect(longest).toBeLessThan((seconds * 1000) / 4)
    })
})

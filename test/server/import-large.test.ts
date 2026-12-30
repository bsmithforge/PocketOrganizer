// Large folders, as people have them, are looked at within seconds, and everyone else gets their turn meanwhile. Each
// is large enough to take far longer than its limit when something is looked for in a list again for every file.

import { expect, test } from 'vitest'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { asJson, send } from './file-tools.ts'
import { dropped, zipOf } from './folder-tools.ts'
import { setUp } from './history-tools.ts'
import { brought, exported, zipOf as ownZip, unzipped } from './import-tools.ts'

const some = (count: number, make: (i: number) => string) => Array.from({ length: count }, (_, i) => make(i))
const files = (count: number, path: (i: number) => string, text: (i: number) => string) =>
  new Map(some(count, i => path(i)).map((each, i) => [each, text(i)]))

const seconds = 10

/** One note that a zip makes thousands of times smaller, so anyone could send it. */
const tiny = (text: string) => () => new Map([['a.md', text]])

const large: [what: string, files: () => Map<string, string>, entries: number, unreadable?: number][] = [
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
  ['a file with thousands of names in YAML', () => one('---', i => `a${i}: 1`, 30_000), 0, 1],
  ['a file with thousands of names in TOML', () => one('+++', i => `a${i} = 1`, 10_000), 0, 1],
  ['a file with one name on every line', () => one('---', () => 'a: 1', 100_000), 0, 1],
  ['a heading with a long gap in it', tiny(`# a${' '.repeat(300_000)}x\n`), 0, 1],
  ['a line with a long gap in it', tiny(`a${' '.repeat(300_000)}b\n`), 1],
  ['a long gap between two lines', tiny(`a${'\n'.repeat(300_000)}b\n`), 1],
  ['code that starts again and again', tiny('```a\n'.repeat(60_000)), 1],
  ['what is nearly an email address', tiny(`---\nx: "a@${'.'.repeat(300_000)}@"\n---\nHi\n`), 0, 1],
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

/** Sends a zip, and gives the preview, how long it took and the longest that anyone else had to wait meanwhile. */
async function timed(place: Parameters<typeof send>[0], who: Browser, zip: Buffer) {
  let last = performance.now()
  let longest = 0
  const turns = setInterval(() => {
    longest = Math.max(longest, performance.now() - last)
    last = performance.now()
  }, 10)
  const started = performance.now()
  const answer = await send(place, who, 'POST', '/imports', new Uint8Array(zip))
  const took = performance.now() - started
  await new Promise(done => setTimeout(done, 20))
  clearInterval(turns)
  return { preview: (await asJson(answer)) as ImportPreview, took, longest }
}

onBothEngines('looking at a large folder', db => {
  for (const [what, make, entries, unreadable = 0] of large)
    test(`takes seconds, for ${what}`, { timeout: 120_000 }, async () => {
      const place = await setUpInstall(db())
      const { preview, took, longest } = await timed(place, place.owner, await zipOf(make(), 'folder'))
      expect(preview.counts).toMatchObject({ added: entries, unreadable })
      // However many mistakes a file has, the answer names a few and counts the rest.
      for (const each of preview.cards) expect(each.mistakes?.length ?? 0).toBeLessThan(25)
      expect(took).toBeLessThan(seconds * 1000)
      expect(longest).toBeLessThan((seconds * 1000) / 4)
    })

  test('lets everyone else have a turn between the notes of a long log', { timeout: 120_000 }, async () => {
    const world = await setUp(db())
    const settings = (await unzipped(await exported(world.ed))).get('settings.md')!
    const notes = some(20_000, () => '- { at: 2026-01-01, text: Ate well }').join('\n')
    const files = new Map([
      ['settings.md', settings],
      ['content/goat/juniper.md', `---\nname: Juniper\nlog:\n${notes}\n---\n`],
    ])
    const { preview, longest } = await timed(world, world.ed, await ownZip(files))
    expect(preview.counts).toMatchObject({ added: 1, unreadable: 0 })
    expect(longest).toBeLessThan(1500)
  })

  test('takes seconds to compare a long log with a long log', { timeout: 120_000 }, async () => {
    const world = await setUp(db())
    const { ed, goats } = world
    const settings = (await unzipped(await exported(ed))).get('settings.md')!
    const file = (word: string) =>
      `---\nname: Juniper\nlog:\n${some(3000, i => `- { at: 20${10 + (i % 15)}-01-01, text: ${word} ${i} }`).join('\n')}\n---\n`
    const zip = await ownZip(
      new Map([
        ['settings.md', settings],
        ['content/goat/juniper.md', file('Ate')],
      ]),
    )
    await brought(ed, (await timed(world, ed, zip)).preview)
    const [{ id }] = (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items
    const started = performance.now()
    const { status } = await ed.ask('POST', `/entries/${id}/file/preview`, { file: file('Slept') })
    expect(status).toBe(200)
    expect(performance.now() - started).toBeLessThan(3000)
  })
})

onBothEngines('what a small zip can ask for', db => {
  test('is refused once the tops of its files hold more than can be kept at once', async () => {
    const place = await setUpInstall(db())
    const list = `---\na: [${'a,'.repeat(90_000)}]\n---\n`
    const zip = await zipOf(
      files(
        100,
        i => `n${i}.md`,
        () => list,
      ),
      'folder',
    )
    // Each file by itself is fine. All of them would take gigabytes of memory.
    expect(zip.length).toBeLessThan(100_000)
    const answer = await send(place, place.owner, 'POST', '/imports', new Uint8Array(zip))
    expect([answer.status, (await asJson(answer)).errors[0].code]).toEqual([413, 'too_large'])
  })

  test('is never a file with more values than anyone would write', async () => {
    const place = await setUpInstall(db())
    for (const [top, mark] of [
      [`a: [${'a,'.repeat(150_000)}]`, '---'],
      [`a = [${'1,'.repeat(150_000)}]`, '+++'],
    ]) {
      const zip = await zipOf(new Map([['a.md', `${mark}\n${top}\n${mark}\nHi\n`]]), 'folder')
      const { preview, longest } = await timed(place, place.owner, zip)
      expect(preview.cards[0]!.mistakes!.map(each => each.message)).toEqual([
        'The top of a file can have up to 100000 values and lines.',
      ])
      expect(longest).toBeLessThan(500)
    }
  })

  test('is never answered with far more than it says', async () => {
    const world = await setUp(db())
    const { ed } = world
    const settings = (await unzipped(await exported(ed))).get('settings.md')!
    const send = async (count: number, text: (i: number) => string) => {
      const goats = files(count, i => `content/goat/g${i}.md`, text)
      return timed(world, ed, await ownZip(new Map([['settings.md', settings], ...goats])))
    }
    const nested = await send(
      3,
      i => `---\nname: G${i}\n${some(900, each => `k${i}x${each}${'a'.repeat(900)}: {b: 1}\n`).join('')}---\n`,
    )
    expect(nested.preview.notices.at(-1)).toMatch(/^There are \d+ more like these\.$/)
    expect(JSON.stringify(nested.preview).length).toBeLessThan(200_000)

    // Long cards come fewer at a time, and each of them comes once.
    const long = await send(12, i => `---\nname: G${i}\n---\n`)
    expect(await brought(ed, long.preview)).toMatchObject({ added: 12 })
    const { preview } = await send(
      12,
      i => `---\nname: G${i}\nlog:\n${'- { at: 2026-01-01, text: Ate }\n'.repeat(3000)}---\n`,
    )
    const paths = preview.cards.map(each => each.path)
    expect(paths.length).toBeLessThan(12)
    for (let next = preview.next; next; ) {
      const { json } = await ed.ask('GET', `/imports/${preview.id}/cards?after=${next}`)
      paths.push(...json.cards.map((each: { path: string }) => each.path))
      next = json.next
    }
    expect(paths.sort()).toEqual(some(12, i => `content/goat/g${i}.md`).sort())
  })

  test('is never about more names than anyone would go through, and keeps those that most files use', async () => {
    const world = await setUp(db())
    const { ed, boss, goats } = world
    const top = (i: number) => `name: N${i}\n${some(20, each => `k${i}x${each}: v\n`).join('')}shared: 1\n`
    const zip = await zipOf(
      files(
        60,
        i => `n${i}.md`,
        i => `---\n${top(i)}---\n`,
      ),
      'folder',
    )
    const preview = await dropped(world, ed, zip, goats.id)
    const [type] = preview.types
    expect(type!.unknown).toHaveLength(1000)
    expect(type!.unknown.find(each => each.name === 'shared')?.count).toBe(60)
    expect(preview.notices).toContain(
      `These files have 1201 names that "Goats" don't have. The 201 that the fewest entries have are left out.`,
    )
    expect(preview.cards.flatMap(each => each.unknown ?? [])).toHaveLength(999 + 60)
    const unknown = { [type!.key]: Object.fromEntries(type!.unknown.map(each => [each.name, 'keep'])) }
    expect(await brought(ed, preview, { unknown })).toMatchObject({ added: 60 })

    const made = await dropped(world, boss, zip)
    expect(made.types[0]!.suggested!.fields.length).toBeLessThan(1010)
    expect(made.place.refused?.map(each => each.message)).toEqual([
      'A type can have up to 100 fields, so the 1103 names that the fewest files use are left out.',
    ])
    expect(await brought(boss, made)).toMatchObject({ added: 60, types: 1 })
  })
})

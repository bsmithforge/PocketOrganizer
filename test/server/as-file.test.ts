// An entry as a Markdown file: taking it out, and bringing it back.

import { expect, test } from 'vitest'
import type { ActivityItem } from '../../src/shared/activity.ts'
import { bringBack, download, fullGoat, logOf, preview, withLine, withoutIds } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { edit, field, history, look, make, option, setUp } from './history-tools.ts'

const juniper = `---
type: goat
id: <id>
key: juniper
name: Juniper
nick: June
story: |-
  one
  two
weight: 4.5
fed: true
born: 2026-02-28
seen: 2026-12-15 14:00
status: Wild
colors: [White, Black]
words: [b, yes, two words]
friends: [goat/bo, goat/ada]
home: goat/ada
photos: [files/<photo>/juniper.txt]
site: https://a.example/x?y=1#z
mail: a@example.com
call: +33 1 23 45 67 89
mood: Calm
scans: [files/<scan>/scan one.txt]
extra:
  - { name: Horn, kind: number, unit: cm, value: 3 }
  - { name: Mates, kind: link, value: [goat/bo] }
  - { name: Since, kind: date, value: 2025-06-01 }
  - { name: Steps, kind: number, running: true, value: 1200 }
log:
  - at: 2026-12-05 09:00
    by: Keeper
    text: |-
      A note
      over two lines
  - { at: 2026-12-05 09:00, by: Keeper, text: Met Ada and the vault, links: [goat/ada] }
  - at: 2026-12-04 09:00
    by: Keeper
    field: scans
    value: [files/<scan>/scan one.txt]
    text: At the vet
  - { at: 2026-12-03, by: Keeper, field: Steps, value: 1200 }
  - { at: 2026-12-02, by: Keeper, field: mood, value: Calm }
  - { at: 2026-12-01 10:15, by: Keeper, field: mood, value: Grumpy, text: Ate the fence }
_version: <version>
---

**Bold** ![p](file:<photo>) [Ada](entry:<ada>)

Second: yes, "quoted" # not a comment.
`

onBothEngines('an entry as a file', db => {
  test('goes out and comes back unchanged, and keeps what the one who brings it back cannot see', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const file = await download(ed, goat.id)
    expect(withoutIds(file, goat)).toBe(juniper)
    expect(file).not.toMatch(new RegExp(`${goat.secret.id}|vault/|Secret`))

    expect(await preview(ed, goat.id, file)).toMatchObject({
      ...{ known: true, mistakes: [], changes: [], unknown: [], notices: [] },
    })
    const before = { entry: await look(keeper, goat), log: await logOf(keeper, goat.id) }
    const versions = (await history(keeper, goat)).items.length
    expect((await bringBack(ed, goat.id, file)).status).toBe(200)
    expect(await look(keeper, goat)).toEqual(before.entry)
    expect(await logOf(keeper, goat.id)).toEqual(before.log)
    expect((await history(keeper, goat)).items).toHaveLength(versions)
    expect(await download(ed, goat.id)).toBe(file)

    // A change to one line changes only that, and the links to the vault stay.
    const saved = await bringBack(ed, goat.id, withLine(file, 'nick', 'nick: Junie'))
    expect([saved.status, saved.codes]).toEqual([200, []])
    const after = await look(keeper, goat)
    expect(after.values).toEqual({ ...before.entry.values, nick: 'Junie' })
    expect(after.values.friends).toEqual([goat.b.id, goat.secret.id, goat.a.id])
    expect(after.extra).toEqual(before.entry.extra)
    expect(await logOf(keeper, goat.id)).toEqual(before.log)
  })

  test('brings changes through the same checks as the page, with their history and activity', async () => {
    const world = await setUp(db())
    const { ed, sam, keeper, goats } = world
    const goat = await fullGoat(world)
    const file = await download(ed, goat.id)
    const changed = withLine(withLine(file, 'weight', 'weight: 5'), 'status', 'status: calm')
      .replace('log:\n', 'log:\n  - { at: 2026-12-20, text: Brushed her }\n')
      .replace('over two lines', 'over three lines')
      .replace('Second:', 'Third:')
    const seen = await preview(ed, goat.id, changed)
    expect(seen.mistakes).toEqual([])
    expect(seen.changes.map(each => [each.about, each.line, each.was, each.becomes])).toEqual([
      ['value', 49, goat.values.body, String(goat.values.body).replace('Second:', 'Third:')],
      ['value', 10, 4.5, 5],
      ['value', 14, option(goats, 'Status', 'Wild'), option(goats, 'Status', 'Calm')],
      ['log', 31, undefined, { at: '2026-12-20', text: 'Brushed her', links: [] }],
      [
        ...['log', 32],
        { at: '2026-12-05 09:00', text: 'A note\nover two lines', links: [] },
        { at: '2026-12-05 09:00', text: 'A note\nover three lines', links: [] },
      ],
    ])
    const saved = await bringBack(ed, goat.id, changed)
    expect([saved.status, saved.codes]).toEqual([200, []])
    expect(saved.json.entry.values).toMatchObject({ weight: 5, status: option(goats, 'Status', 'Calm') })

    const [newest] = (await history(keeper, goat)).items
    expect(newest).toMatchObject({ kind: 'changed', by: { name: 'Ed' } })
    expect(newest!.changes.map(each => each.name).sort()).toEqual(['Body', 'Status', 'Weight'])
    const log = await logOf(keeper, goat.id)
    expect(log[0]).toMatchObject({ at: '2026-12-20', text: 'Brushed her', by: 'Ed' })
    const [first, second] = log.filter(each => each.at === '2026-12-05T08:00:00.000Z')
    expect([first?.text, second?.text]).toEqual(['A note\nover three lines', 'Met Ada and the vault'])
    expect(second?.links).toEqual([goat.a.id, goat.secret.id])
    const { items } = (await sam.ask('GET', '/activity?about=entries&limit=100')).json
    const byEd = items.filter((each: ActivityItem) => each.by?.name === 'Ed' && each.entry?.id === goat.id)
    expect(byEd.map((each: ActivityItem) => each.action).sort()).toEqual([
      'entry_changed',
      'log_added',
      'log_corrected',
    ])

    // A file that is brought back twice changes nothing the second time.
    expect((await preview(ed, goat.id, changed)).changes).toEqual([])

    // A time in another zone keeps it, and a time with an offset that fits no zone it had gets the place's.
    for (const [line, stored, written] of [
      ['seen: 2026-12-15 08:00 America/New_York', 'America/New_York', 'seen: 2026-12-15 08:00 America/New_York'],
      ['seen: 2026-12-15T08:00-05:00', 'America/New_York', 'seen: 2026-12-15 08:00 America/New_York'],
      ['seen: 2026-12-15T22:00+09:00', 'Europe/Paris', 'seen: 2026-12-15 14:00'],
    ] as const) {
      const file = await download(ed, goat.id)
      expect((await bringBack(ed, goat.id, withLine(file, 'seen', line))).status).toBe(200)
      expect((await look(keeper, goat)).values.seen).toEqual({ at: '2026-12-15T13:00:00.000Z', zone: stored })
      expect((await download(ed, goat.id)).split('\n')).toContain(written)
    }
  })

  test('refuses a file with mistakes, and names each one with its line', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const wrong = withLine(withLine(await download(ed, goat.id), 'weight', 'weight: heavy'), 'status', 'status: Sleepy')
      .replace('born: 2026-02-28', 'born: 2026-13-45')
      .replace('colors: [White, Black]', 'colors: [Pink, White]')
      .replace('home: goat/ada', 'home: goat/nobody')
      .replace('mail: a@example.com', 'mail: not mail')
      .replace('{ at: 2026-12-02, by: Keeper,', '{ at: someday,')
    const expected = [
      ['invalid_value weight', 10, '"Weight" must be a number, such as 120 or 13.1.'],
      ['invalid_value born', 12, '"Born" must be a date, such as 2026-12-15.'],
      ['invalid_value status', 14, '"Sleepy" isn\'t one of the choices of "Status".'],
      ['invalid_value colors', 15, '"Pink" isn\'t one of the choices of "Colors".'],
      ['invalid_value home', 18, '"Home" links to something that isn\'t there.'],
      ['invalid_value mail', 21, '"Mail" must be an email address, such as sam@example.com.'],
      ['invalid_value log.4.at', 43, expect.stringContaining('Say when it was')],
    ]
    const seen = await preview(ed, goat.id, wrong)
    expect(seen.mistakes.map(each => [`${each.code} ${each.field}`, each.line, each.message])).toEqual(expected)
    expect(seen.changes).toEqual([])
    const before = await look(keeper, goat)
    const saved = await ed.ask('POST', `/entries/${goat.id}/file`, { file: wrong, marker: seen.marker })
    expect([saved.status, saved.json.errors.map((each: { line: number }) => each.line)]).toEqual([
      400,
      expected.map(each => each[1]),
    ])
    expect(await look(keeper, goat)).toEqual(before)
  })

  test('a note later than now says so, on its line', async () => {
    const world = await setUp(db())
    const goat = await fullGoat(world)
    const note = '  - { at: 2099-01-01 09:00, text: Not yet }'
    const later = (await download(world.ed, goat.id)).replace('log:\n', `log:\n${note}\n`)
    const seen = await preview(world.ed, goat.id, later)
    expect(seen.mistakes.map(each => [each.line, each.message])).toEqual([
      [
        later.split('\n').indexOf(note) + 1,
        expect.stringMatching(
          /^A note can’t be later than now, which is 20\d\d-\d\d-\d\d \d\d:\d\d in Europe\/Paris\.$/,
        ),
      ],
    ])
  })

  test('someone who may only look can take a file, but not bring one back', async () => {
    const world = await setUp(db())
    const { vi, keeper } = world
    const goat = await fullGoat(world)
    const file = await download(vi, goat.id)
    for (const [address, body] of [
      ['/file/preview', { file }],
      ['/file', { file, marker: 'x' }],
    ] as const) {
      const { status, codes } = await vi.ask('POST', `/entries/${goat.id}${address}`, body)
      expect([address, status, codes]).toEqual([address, 403, ['not_allowed']])
    }
    expect((await look(keeper, goat)).marker).toBe(goat.marker)
  })

  test('what someone may not see is not found, and a file never names it', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const secretFile = await download(keeper, goat.secret.id)
    const nowhere = '01a2aa6d-0000-7000-8000-000000000000'
    for (const id of [goat.secret.id, nowhere]) {
      for (const [method, address, body] of [
        ['GET', '/file', undefined],
        ['POST', '/file/preview', { file: secretFile }],
        ['POST', '/file', { file: secretFile, marker: 'x' }],
      ] as const) {
        const { status, codes } = await ed.ask(method, `/entries/${id}${address}`, body)
        expect([address, status, codes]).toEqual([address, 404, ['not_found']])
      }
    }
    // Dropped on an entry they can see, it is the file of another entry, whose name isn't said.
    const seen = await preview(ed, goat.id, secretFile)
    expect(seen.mistakes.map(each => each.message)).toEqual([
      "This is the file of another type's entry.",
      'This is the file of another entry.',
    ])
    expect(JSON.stringify(seen)).not.toContain('Secret')
    const other = await preview(ed, goat.id, await download(ed, goat.a.id))
    expect(other.mistakes.map(each => [each.field, each.line, each.message])).toEqual([
      ['id', 3, 'This is the file of "Ada", not of "Juniper".'],
    ])

    // A link to it is the same as a link to nothing.
    const file = await download(ed, goat.id)
    for (const home of [goat.secret.id, 'vault/secret', nowhere, 'goat/nobody'])
      expect((await preview(ed, goat.id, withLine(file, 'home', `home: ${home}`))).mistakes).toEqual([
        { code: 'invalid_value', line: 18, field: 'home', message: '"Home" links to something that isn\'t there.' },
      ])
    // The copy someone else was given is theirs alone.
    const theirs = /_version: (.*)/.exec(await download(keeper, goat.id))![1]!
    const mine = await preview(ed, goat.id, withLine(file, '_version', `_version: ${theirs}`))
    expect([mine.known, mine.changes]).toEqual([false, []])
  })

  test('the copies someone was given go when they leave, or when the entry is deleted for good', async () => {
    const world = await setUp(db())
    const { ed, sam, goats } = world
    const goat = await make(ed, goats, { name: 'Pip' })
    await download(ed, goat.id)
    const copies = () => db().selectFrom('downloads').select('user_id').execute()
    expect(await copies()).toEqual([{ user_id: ed.id }])
    expect((await sam.ask('DELETE', `/members/${ed.id}`)).status).toBe(204)
    expect(await copies()).toEqual([])
    // And with the entry, when it is deleted for good.
    await download(sam, goat.id)
    expect(await copies()).toHaveLength(1)
    await sam.ask('DELETE', `/entries/${goat.id}`)
    expect((await sam.ask('POST', `/entries/${goat.id}/delete-for-good`)).status).toBe(204)
    expect(await copies()).toEqual([])
  })

  test('what changed here since the file was given out stays, and a clash waits for a choice', async () => {
    const world = await setUp(db())
    const { ed, jo, keeper } = world
    const goat = await fullGoat(world)
    const file = await download(ed, goat.id)
    await edit(jo, goat, { nick: 'Jo says', story: 'Jo wrote this' })
    const changed = withLine(file, 'nick', 'nick: Ed says').replace('weight: 4.5', 'weight: 6')
    const seen = await preview(ed, goat.id, changed)
    expect(seen.changes.map(each => [each.part, each.was, each.becomes, each.clash])).toEqual([
      ['value:nick', 'Jo says', 'Ed says', true],
      ['value:weight', 4.5, 6, undefined],
    ])
    const tryWith = (keep?: object) =>
      ed.ask('POST', `/entries/${goat.id}/file`, { file: changed, marker: seen.marker, ...(keep ? { keep } : {}) })
    expect((await tryWith()).codes).toEqual(['required keep.value:nick'])
    expect((await tryWith({ 'value:story': 'file' })).codes).toEqual([
      'required keep.value:nick',
      'unknown_name keep.value:story',
    ])
    expect((await tryWith({ 'value:nick': 'here' })).status).toBe(200)
    // The story that only Jo changed stays as Jo wrote it.
    expect((await look(keeper, goat)).values).toMatchObject({ nick: 'Jo says', story: 'Jo wrote this', weight: 6 })

    // Once it changed, the preview is no good any more.
    const again = await preview(ed, goat.id, withLine(file, 'nick', 'nick: Ed again'))
    await edit(jo, goat, { nick: 'Jo again' })
    const late = await ed.ask('POST', `/entries/${goat.id}/file`, {
      ...{ file: withLine(file, 'nick', 'nick: Ed again'), marker: again.marker, keep: { 'value:nick': 'file' } },
    })
    expect(late.codes).toEqual(['changed'])
  })

  test('without the copy it was made from, each difference counts as a change', async () => {
    const world = await setUp(db())
    const { ed, jo } = world
    const goat = await fullGoat(world)
    const file = withLine(await download(ed, goat.id), '_version', null)
    await edit(jo, goat, { nick: 'Jo says' })
    const seen = await preview(ed, goat.id, file)
    expect(seen).toMatchObject({
      known: false,
      notices: ["This file doesn't say which copy it was made from, so every difference counts as a change."],
    })
    expect(seen.changes.map(each => [each.part, each.was, each.becomes, each.clash])).toEqual([
      ['value:nick', 'Jo says', 'June', undefined],
    ])
    const old = await preview(ed, goat.id, withLine(file, '_version', '_version: 0badc0de'))
    expect(old.notices).toEqual([
      "The copy this file was made from isn't kept any more, so every difference counts as a change.",
    ])
  })

  test('a name the type does not know is offered, and kept only when someone says so', async () => {
    const world = await setUp(db())
    const { ed, keeper } = world
    const goat = await fullGoat(world)
    const file = withLine(withLine(await download(ed, goat.id), 'color', 'color: brown'), 'size', 'size: { a: 1 }')
    const seen = await preview(ed, goat.id, file)
    expect(seen.unknown).toEqual([
      { name: 'color', line: 46, kind: 'text', value: 'brown' },
      { name: 'size', line: 47, kind: 'long_text', value: [['a', 1]] },
    ])
    const tryWith = (unknown?: object) =>
      ed.ask('POST', `/entries/${goat.id}/file`, { file, marker: seen.marker, ...(unknown ? { unknown } : {}) })
    expect((await tryWith()).codes).toEqual(['required unknown.color', 'required unknown.size'])
    expect((await tryWith({ color: 'keep', size: 'keep', other: 'leave' })).codes).toEqual([
      'invalid_value unknown.size',
      'unknown_name unknown.other',
    ])
    expect((await tryWith({ color: 'keep', size: 'leave' })).status).toBe(200)
    const after = await look(keeper, goat)
    expect(after.extra.at(-1)).toMatchObject({ name: 'color', kind: 'text', value: 'brown' })
    expect(after.extra).toHaveLength(goat.extra.length + 1)
  })

  test('what a file adds to the log is added by whoever brings it', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats } = world
    const goat = await fullGoat(world)
    const file = (await download(ed, goat.id)).replace(
      'log:\n',
      'log:\n  - { at: 2026-12-21 08:30, by: Someone Else, field: mood, value: Happy }\n',
    )
    const seen = await preview(ed, goat.id, file)
    expect(seen.notices).toEqual([
      'What the file adds to the log is added as yours, since you bring the file, also where it says Someone Else wrote it.',
    ])
    expect((await bringBack(ed, goat.id, file)).status).toBe(200)
    const [added] = await logOf(keeper, goat.id)
    expect(added).toMatchObject({ field: field(goats, 'Mood').key, value: 'Happy', by: 'Ed' })
    expect(added?.at).toBe('2026-12-21T07:30:00.000Z')
    expect((await look(keeper, goat)).values.mood).toBe('Happy')
  })
})

import { expect, test } from 'vitest'
import { refreshCopies } from '../../src/server/data/copies.ts'
import { writeInstall } from '../../src/server/data/install.ts'
import { readJson } from '../../src/server/data/tables.ts'
import type { Entry, ListedEntry } from '../../src/shared/entries.ts'
import { type EntryType, type Kind, kinds } from '../../src/shared/types.ts'
import { canGroup, emptyShape, type Order, partsOf, type Shape, testsOf } from '../../src/shared/views.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'

const name = { name: 'Name', kind: 'text', title: true }

async function makeType(who: Browser, input: object = {}): Promise<EntryType> {
  const song = { name: 'Song', plural: 'Songs', icon: 'music', color: 'purple', private: false, fields: [name] }
  const { status, json, codes } = await who.ask('POST', '/types', { ...song, ...input })
  if (status !== 201) throw new Error(`Not made: ${codes}`)
  return json
}
async function add(who: Browser, type: EntryType, values: object, more: object = {}): Promise<Entry> {
  const { status, json, codes } = await who.ask('POST', '/entries', { type: type.id, values, ...more })
  if (status !== 201) throw new Error(`Not added: ${codes}`)
  return json
}
const ask = (who: Browser, type: EntryType, shape: Partial<Shape> = {}, more = '') =>
  who.ask(
    'GET',
    `/entries?type=${type.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))}${more}`,
  )
async function list(who: Browser, type: EntryType, shape: Partial<Shape> = {}, more = '') {
  const { status, json, codes } = await ask(who, type, shape, more)
  if (status !== 200) throw new Error(`Refused: ${codes}`)
  return json
}
const names = (items: Entry[]) => items.map(each => each.title).join(' ')
/** The names of what fits a condition, from A to Z. */
const where = async (who: Browser, type: EntryType, field: string, is: string, value?: unknown) =>
  names((await list(who, type, { conditions: [{ field, is, value } as never], sort: [{ field: 'name' }] })).items)
const sorted = async (who: Browser, type: EntryType, ...sort: Order[]) => names((await list(who, type, { sort })).items)
/** Goes through a list in small steps, the way someone scrolls through it. */
async function inSteps(who: Browser, type: EntryType, shape: Partial<Shape>, limit: number) {
  const items: ListedEntry[] = []
  let after = ''
  do {
    const page = await list(who, type, shape, `&limit=${limit}&after=${after}`)
    items.push(...page.items)
    after = page.next ?? ''
  } while (after)
  return items
}
const groups = (items: ListedEntry[]) => items.map(each => `${each.group} ${each.title}`)

onBothEngines('lists', db => {
  /** A type with every kind of field, and three entries: A is before B, and C is empty. */
  async function everyKind() {
    const { owner, add: addPerson } = await setUpInstall(db())
    const place = await makeType(owner, { name: 'Place', plural: 'Places', key: 'place' })
    const [first, second] = [await add(owner, place, { name: 'Élan' }), await add(owner, place, { name: 'Harbour' })]
    const options = [{ name: 'Zebra' }, { name: 'Ant' }, { name: 'Mole' }]
    const type = await makeType(owner, {
      fields: [
        name,
        ...kinds
          .filter(kind => kind !== 'file')
          .map(kind => ({
            name: kind,
            kind,
            ...(kind.startsWith('choice') ? { options } : {}),
            ...(kind === 'link' ? { many: true } : {}),
          })),
      ],
    })
    const values: Record<string, [unknown, unknown]> = {
      text: ['Éa 50% off', 'f_b'],
      long_text: ['One\nÎle', 'Two'],
      rich_text: ['**Bold** words and 1\\. more', 'Other'],
      number: [-2.5, 10],
      toggle: [false, true],
      date: ['2026-01-31', '2026-02-01'],
      date_time: ['2026-01-31T23:30:00+01:00', '2026-02-01T00:30:00+01:00'],
      choice: ['Zebra', 'Ant'],
      choices: [['Zebra', 'Ant'], ['Ant']],
      tags: [['loud', 'new'], ['new']],
      link: [[first.id, second.id], [second.id]],
      url: ['https://www.Apple.com/a', 'http://bear.com'],
      email: ['al@Example.com', 'bo@example.com'],
      phone: ['+33 1 23 45', '+44 (20) 7946'],
    }
    const pick = (i: 0 | 1) => Object.fromEntries(Object.entries(values).map(([key, both]) => [key, both[i]]))
    const b = await add(owner, type, { name: 'B', ...pick(1) })
    const c = await add(owner, type, { name: 'C' })
    const a = await add(owner, type, { name: 'A', ...pick(0) })
    const option = (key: string, i: number) => type.fields.find(each => each.key === key)!.options![i]!.id
    return { owner, addPerson, type, place, first, second, a, b, c, option }
  }

  test('can be filtered by every kind of field', async () => {
    const { owner, type, first, second, option } = await everyKind()
    const expected: Record<string, [is: string, value: unknown, names: string][]> = {
      text: [
        ['contains', 'eA 50%', 'A'],
        ['contains', '_', 'B'],
        ['is', ' éa 50% OFF ', 'A'],
        ['is', 'éa', ''],
        ['starts_with', 'ea', 'A'],
        ['starts_with', '50', ''],
      ],
      long_text: [['contains', 'ile', 'A']],
      rich_text: [
        ['contains', 'bold words and 1. more', 'A'],
        ['contains', '**', ''],
      ],
      number: [
        ['equals', 10, 'B'],
        ['equals', -2.5, 'A'],
        ['equals', 0, ''],
        ['above', -2.5, 'B'],
        ['below', 10, 'A'],
        ['between', [10, -2.5], 'A B'],
        ['between', [-2, 9], ''],
      ],
      toggle: [
        ['yes', undefined, 'B'],
        ['no', undefined, 'A C'],
      ],
      date: [
        ['on', '2026-01-31', 'A'],
        ['before', '2026-02-01', 'A'],
        ['after', '2026-01-31', 'B'],
        ['between', ['2026-01-31', '2026-02-01'], 'A B'],
      ],
      // By the day in its own time zone.
      date_time: [
        ['on', '2026-01-31', 'A'],
        ['before', '2026-02-01', 'A'],
        ['after', '2026-01-31', 'B'],
        ['between', ['2026-02-01', '2026-02-01'], 'B'],
      ],
      choice: [
        ['any_of', [option('choice', 0)], 'A'],
        ['any_of', [option('choice', 0), option('choice', 1)], 'A B'],
        ['none_of', [option('choice', 0)], 'B C'],
      ],
      choices: [
        ['any_of', [option('choices', 0)], 'A'],
        ['any_of', [option('choices', 1)], 'A B'],
        ['none_of', [option('choices', 0)], 'B C'],
      ],
      tags: [
        ['any_of', ['new'], 'A B'],
        ['any_of', ['loud', 'other'], 'A'],
        ['none_of', ['loud'], 'B C'],
      ],
      link: [
        ['any_of', [second.id], 'A B'],
        ['any_of', [first.id], 'A'],
        ['none_of', [first.id], 'B C'],
      ],
      url: [
        ['contains', 'www.apple', 'A'],
        ['is', 'bear.com', 'B'],
        ['starts_with', 'https://apple', 'A'],
      ],
      email: [
        ['contains', '@EXAMPLE', 'A B'],
        ['is', 'al@example.com', 'A'],
        ['starts_with', 'bo', 'B'],
      ],
      phone: [
        ['contains', '207', 'B'],
        ['contains', '(20)', 'B'],
        ['is', '+33 12345', 'A'],
        ['starts_with', '+33', 'A'],
      ],
    }
    for (const [kind, cases] of Object.entries(expected)) {
      const tested = cases.map(each => each[0])
      const all = testsOf[kind as Kind].filter(each => !/empty|_days/.test(each))
      expect(
        all.filter(each => !tested.includes(each)),
        kind,
      ).toEqual([])
      for (const [is, value, fits] of cases)
        expect(await where(owner, type, kind, is, value), `${kind} ${is} ${value}`).toBe(fits)
      if (kind === 'toggle') continue
      expect(await where(owner, type, kind, 'empty'), kind).toBe('C')
      expect(await where(owner, type, kind, 'not_empty'), kind).toBe('A B')
    }
  })

  test('say how many there are once, and count any character as one', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    for (const name of ['🎵🎵 One', '🎵🎵 Two', '🎵 One']) await add(owner, type, { name })
    const shape: Partial<Shape> = { conditions: [{ field: 'name', is: 'starts_with', value: '🎵🎵 ' }] }
    expect(names((await list(owner, type, shape)).items)).toBe('🎵🎵 Two 🎵🎵 One')
    const { total, next } = await list(owner, type, {}, '&limit=2')
    expect(total).toBe(3)
    // Counting takes a while in a long list, and whoever goes on reading knows it already.
    expect(await list(owner, type, {}, `&limit=2&after=${next}`)).not.toHaveProperty('total')
  })

  test('can be sorted by every kind of field, with empty ones last, and read in steps', async () => {
    const { owner, type } = await everyKind()
    for (const { key } of type.fields) {
      if (key === 'name' || key === 'toggle') continue
      const [up, down] = [[{ field: key }], [{ field: key, down: true }]]
      expect(await sorted(owner, type, ...up), key).toBe('A B C')
      expect(await sorted(owner, type, ...down), key).toBe('B A C')
      expect(names(await inSteps(owner, type, { sort: up }, 1)), key).toBe('A B C')
      expect(names(await inSteps(owner, type, { sort: down }, 1)), key).toBe('B A C')
    }
    // The newest is first where nothing else decides.
    expect(await sorted(owner, type)).toBe('A C B')
    expect(await sorted(owner, type, { field: 'toggle' })).toBe('A C B')
    expect(await sorted(owner, type, { field: 'toggle', down: true }, { field: 'name', down: true })).toBe('B C A')
    expect(await sorted(owner, type, { field: 'entry:added' })).toBe('B C A')
    expect(await sorted(owner, type, { field: 'entry:changed', down: true })).toBe('A C B')
  })

  test('can be grouped by every kind that repeats', async () => {
    const { owner, type, first, second, option, a } = await everyKind()
    const expected: Record<string, string[]> = {
      text: ['ea 50% off A', 'f_b B', 'null C'],
      number: ['-2.5 A', '10 B', 'null C'],
      toggle: ['false A', 'false C', 'true B'],
      date: ['2026-01 A', '2026-02 B', 'null C'],
      date_time: ['2026-01 A', '2026-02 B', 'null C'],
      choice: [`${option('choice', 0)} A`, `${option('choice', 1)} B`, 'null C'],
      choices: [`${option('choices', 0)} A`, `${option('choices', 1)} A`, `${option('choices', 1)} B`, 'null C'],
      tags: ['loud A', 'new A', 'new B', 'null C'],
      link: [`${first.id} A`, `${second.id} A`, `${second.id} B`, 'null C'],
      url: ['apple.com/a A', 'bear.com B', 'null C'],
      email: ['al@example.com A', 'bo@example.com B', 'null C'],
      phone: ['+3312345 A', '+44207946 B', 'null C'],
      'entry:added': [`${a.added.at.slice(0, 7)} A`, `${a.added.at.slice(0, 7)} B`, `${a.added.at.slice(0, 7)} C`],
      'entry:changed_by': [`${a.added.by.id} A`, `${a.added.by.id} B`, `${a.added.by.id} C`],
    }
    const possible = partsOf(type).filter(canGroup)
    expect(possible.map(each => each.name ?? each.ref)).toEqual(
      expect.arrayContaining(Object.keys(expected).filter(each => !each.startsWith('entry'))),
    )
    for (const [field, want] of Object.entries(expected)) {
      const shape = { group: { field }, sort: [{ field: 'name' }] }
      const { items, groups: counts, total } = await list(owner, type, shape)
      expect(groups(items), field).toEqual(want)
      expect(total).toBe(3)
      const inOrder = [...new Set(want.map(each => each.slice(0, each.lastIndexOf(' '))))]
      expect(
        counts.map((each: { value: unknown }) => String(each.value)),
        field,
      ).toEqual(inOrder)
      for (const { value, entries } of counts)
        expect(entries, field).toBe(want.filter(each => each.startsWith(`${value} `)).length)
      expect(groups(await inSteps(owner, type, shape, 1)), field).toEqual(want)
      expect(groups(await inSteps(owner, type, shape, 2)), field).toEqual(want)
    }
    // The other way round, with nothing still last.
    const down = { group: { field: 'tags', down: true }, sort: [{ field: 'name', down: true }] }
    expect(groups((await list(owner, type, down)).items)).toEqual(['new B', 'new A', 'loud A', 'null C'])
  })

  test('combine conditions, and refuse anything they do not understand', async () => {
    const { owner, type } = await everyKind()
    const conditions: Shape['conditions'] = [
      { field: 'number', is: 'above', value: 0 },
      { field: 'tags', is: 'any_of', value: ['loud'] },
    ]
    expect(names((await list(owner, type, { conditions })).items)).toBe('')
    expect(names((await list(owner, type, { conditions, match: 'any' })).items)).toBe('A B')
    // Names can change, so IDs work too.
    const { id } = type.fields.find(each => each.key === 'number')!
    expect(await where(owner, type, id, 'above', 0)).toBe('B')

    const codes = async (shape: object) => (await ask(owner, type, shape)).codes
    const one = (field: string, is: string, value?: unknown) => codes({ conditions: [{ field, is, value }] })
    expect(await one('nope', 'empty')).toEqual(['unknown_name conditions.0.field'])
    expect(await one('number', 'contains', 'x')).toEqual(['invalid_value conditions.0.is'])
    expect(await one('number', 'nope')).toEqual(['invalid_value shape.conditions.0.is'])
    expect(await one('number', 'above', '3')).toEqual(['invalid_value conditions.0.value'])
    expect(await one('number', 'between', [1])).toEqual(['invalid_value conditions.0.value'])
    expect(await one('date', 'on', '2026-02-31')).toEqual(['invalid_value conditions.0.value'])
    expect(await one('date', 'next_days', -1)).toEqual(['invalid_value conditions.0.value'])
    expect(await one('text', 'contains', ' ')).toEqual(['invalid_value conditions.0.value'])
    expect(await one('phone', 'is', 'abc')).toEqual(['invalid_value conditions.0.value'])
    expect(await one('choice', 'any_of', ['Zebra'])).toEqual(['invalid_value conditions.0.value'])
    expect(await one('tags', 'any_of', [])).toEqual(['invalid_value conditions.0.value'])
    expect(await one('entry:added_by', 'any_of', ['nobody'])).toEqual(['invalid_value conditions.0.value'])
    expect(await one('extra:text:nope', 'empty')).toEqual(['unknown_name conditions.0.field'])
    expect(await codes({ group: { field: 'long_text' }, columns: ['rich_text', 'nope'] })).toEqual([
      'invalid_value group.field',
      'invalid_value columns.0',
      'unknown_name columns.1',
    ])
    expect(await codes({ sort: [{ field: 'nope' }], nope: 1 })).toEqual(['unknown_name shape.nope'])
    const many = Array.from({ length: 21 }, () => ({ field: 'text', is: 'empty' }))
    expect(await codes({ conditions: many })).toEqual(['invalid_value conditions'])
    const long = { field: 'text', is: 'any_of', value: Array.from({ length: 50 }, () => 'x'.repeat(100)) }
    expect(await codes({ conditions: [long] })).toEqual(['invalid_value shape'])
    expect((await owner.ask('GET', `/entries?type=${type.id}&shape={`)).codes).toEqual(['invalid_value shape'])
    // A place that isn't from this list, such as one made up.
    const place = (value: unknown) => `&after=${Buffer.from(JSON.stringify(value)).toString('base64url')}`
    for (const after of ['&after=x', place(1), place(['x']), place(['x', 'y', 'z']), place([0, 1, 'z'])])
      expect((await ask(owner, type, { sort: [{ field: 'text' }] }, after)).codes, after).toEqual([
        'invalid_value after',
      ])
  })

  test('understand dates that move along, in the time zone of the brand', async () => {
    const { owner } = await setUpInstall(db())
    const fields = [name, { name: 'Day', kind: 'date' }, { name: 'Time', kind: 'date_time' }]
    const type = await makeType(owner, { fields })
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
    const day = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10)
    for (const [name, days] of Object.entries({ A: -8, B: -7, C: 0, D: 7, E: 8 }))
      await add(owner, type, { name, day: day(days), time: `${day(days)}T12:00:00+01:00` })
    for (const field of ['day', 'time']) {
      expect(await where(owner, type, field, 'next_days', 7)).toBe('C D')
      expect(await where(owner, type, field, 'last_days', 7)).toBe('B C')
      expect(await where(owner, type, field, 'last_days', 0)).toBe('C')
    }
    expect(await where(owner, type, 'entry:added', 'last_days', 0)).toBe('A B C D E')
    expect(await where(owner, type, 'entry:added', 'before', today)).toBe('')
    expect(await where(owner, type, 'entry:added', 'on', today)).toBe('A B C D E')

    // 23:30 in UTC is already the next day, and month, in Paris.
    const set = { created_at: '2025-12-31T23:30:00.000Z' }
    await db().updateTable('entries').set(set).where('key', '=', 'a').execute()
    await db().updateTable('entries').set({ created_at: '2025-11-30T22:30:00.000Z' }).where('key', '=', 'b').execute()
    expect(await where(owner, type, 'entry:added', 'on', '2026-01-01')).toBe('A')
    expect(await where(owner, type, 'entry:added', 'before', '2026-01-01')).toBe('B')
    expect(await where(owner, type, 'entry:added', 'after', '2025-12-31')).toBe('A C D E')
    const { items } = await list(owner, type, { group: { field: 'entry:added' }, sort: [{ field: 'name' }] })
    expect(groups(items)).toEqual([
      '2025-11 B',
      '2026-01 A',
      ...['C', 'D', 'E'].map(each => `${today.slice(0, 7)} ${each}`),
    ])
  })

  test('can be shaped by fields that only some entries have', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner)
    const target = await add(owner, type, { name: 'T' })
    const extra = (kind: string, value: unknown, name = 'Shirt Size') => ({ extra: [{ name, kind, value }] })
    await add(owner, type, { name: 'A' }, extra('text', 'Élan'))
    await add(owner, type, { name: 'B' }, extra('text', 'large', 'shirt  "size"'))
    await add(owner, type, { name: 'C' }, extra('number', 12))
    await add(owner, type, { name: 'D' }, extra('link', [target.id]))
    await add(owner, type, { name: 'E' }, extra('tags', null))
    await add(owner, type, { name: 'F' }, extra('tags', ['x', 'y']))
    await add(owner, type, { name: 'G' }, extra('date_time', '2026-03-31T23:30:00+02:00'))
    const gone = await add(owner, type, { name: 'X' }, extra('text', 'x', 'In the trash'))
    await owner.ask('DELETE', `/entries/${gone.id}`)
    const { items } = (await owner.ask('GET', `/types/${type.id}/extra-fields`)).json
    expect(items).toContainEqual({ ref: 'extra:text:shirt size', name: 'Shirt Size', kind: 'text', entries: 2 })
    expect(items).toHaveLength(5)

    const [text, number, link, tags, time] = ['text', 'number', 'link', 'tags', 'date_time'].map(
      each => `extra:${each}:shirt size`,
    ) as [string, string, string, string, string]
    expect(await where(owner, type, text, 'contains', 'elan')).toBe('A')
    expect(await where(owner, type, text, 'is', 'LARGE')).toBe('B')
    expect(await where(owner, type, number, 'above', 11)).toBe('C')
    expect(await where(owner, type, link, 'any_of', [target.id])).toBe('D')
    expect(await where(owner, type, link, 'not_empty')).toBe('D')
    expect(await where(owner, type, tags, 'any_of', ['y'])).toBe('F')
    expect(await where(owner, type, tags, 'empty')).toBe('A B C D E G T')
    expect(await where(owner, type, time, 'on', '2026-03-31')).toBe('G')
    const byName = { field: 'name' }
    expect(await sorted(owner, type, { field: text, down: true }, byName)).toBe('B A C D E F G T')
    expect(await sorted(owner, type, { field: link }, byName)).toBe('D A B C E F G T')
    expect(groups((await list(owner, type, { group: { field: tags }, sort: [byName] })).items).slice(0, 3)).toEqual([
      'x F',
      'y F',
      'null A',
    ])
    expect(groups((await list(owner, type, { group: { field: link }, sort: [byName] })).items).slice(0, 2)).toEqual([
      `${target.id} D`,
      'null A',
    ])
    expect((await ask(owner, type, { columns: [text, 'entry:added'] })).status).toBe(200)

    // Any name works, and the same field can be there twice.
    await add(owner, type, { name: 'H' }, extra('link', [target.id], "St. Mary's $1 100%"))
    const odd = { field: "extra:link:st. mary's $1 100%" }
    expect(await sorted(owner, type, odd, { field: link }, odd)).toBe('H D G F E C B A T')
    expect(await where(owner, type, odd.field, 'not_empty')).toBe('H')
  })

  test('never give away anything about entries that someone cannot see', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const secret = await makeType(owner, { name: 'Secret', plural: 'Secrets', key: 'secret', private: true })
    const open = await makeType(owner, { name: 'Place', plural: 'Places', key: 'place' })
    const fields = [name, { name: 'About', kind: 'link', many: true }, { name: 'Old', kind: 'text', hidden: true }]
    const type = await makeType(owner, { fields })
    const [s1, s2] = [await add(owner, secret, { name: 'AAA' }), await add(owner, secret, { name: 'ZZZ' })]
    const harbour = await add(owner, open, { name: 'Harbour' })
    await add(owner, type, { name: 'A', about: [s1.id, s2.id] })
    await add(owner, type, { name: 'B', about: [s2.id, harbour.id] })
    await add(owner, type, { name: 'C', about: [s1.id] })
    await add(owner, type, { name: 'D' })
    const al = await addPerson('Al')

    const field = 'about'
    const group = { group: { field }, sort: [{ field: 'name' }] }
    expect(groups((await list(owner, type, group)).items)).toEqual([
      `${s1.id} A`,
      `${s1.id} C`,
      `${harbour.id} B`,
      `${s2.id} A`,
      `${s2.id} B`,
      'null D',
    ])
    // Links to what someone can't see are empty to them, as they show, so that no order or filter tells.
    expect(groups((await list(al, type, group)).items)).toEqual([`${harbour.id} B`, 'null A', 'null C', 'null D'])
    expect(await sorted(owner, type, { field }, { field: 'name', down: true })).toBe('C A B D')
    expect(await sorted(al, type, { field }, { field: 'name', down: true })).toBe('B D C A')
    expect(JSON.stringify(await list(al, type, group))).not.toMatch(/AAA|ZZZ/)
    expect(await where(al, type, field, 'empty')).toBe('A C D')
    expect(await where(al, type, field, 'not_empty')).toBe('B')
    expect(await where(owner, type, field, 'empty')).toBe('D')

    // The same for something hidden as for something that doesn't exist.
    const codes = async (value: string[]) =>
      (await ask(al, type, { conditions: [{ field, is: 'any_of', value }] })).codes
    const none = '00000000-0000-7000-8000-000000000000'
    for (const value of [[s1.id], [none], ['other'], [harbour.id, s1.id]])
      expect(await codes(value)).toEqual(['unseen conditions.0.value'])
    const { linked, items } = await list(al, type, { conditions: [{ field, is: 'any_of', value: [harbour.id] }] })
    expect(names(items)).toBe('B')
    expect(linked).toEqual([{ id: harbour.id, type: open.id, title: 'Harbour', trashed: false }])
    expect((await ask(al, type, { conditions: [{ field: 'old', is: 'empty' }] })).codes).toEqual([
      'unknown_name conditions.0.field',
    ])
    expect((await ask(al, secret)).status).toBe(404)
    expect((await al.ask('GET', `/types/${secret.id}/extra-fields`)).status).toBe(404)
    expect((await al.ask('GET', `/types/${secret.id}/values?field=entry:added_by`)).status).toBe(404)
  })

  test('offer the tags and people that there are', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const fields = [name, { name: 'Tags', kind: 'tags' }, { name: 'Size', kind: 'number' }]
    const type = await makeType(owner, { fields })
    const jo = await addPerson('Jo', { role: 'editor', usual: 'edit', permissions: [], types: {} })
    await add(owner, type, { name: 'A', tags: ['Élan', 'new'] })
    await add(jo, type, { name: 'B', tags: ['new'] })
    const values = async (query: string) => (await jo.ask('GET', `/types/${type.id}/values?field=${query}`)).json.items
    expect(await values('tags')).toEqual([
      { value: 'new', name: 'new', entries: 2 },
      { value: 'Élan', name: 'Élan', entries: 1 },
    ])
    expect(await values('tags&text=ela')).toEqual([{ value: 'Élan', name: 'Élan', entries: 1 }])
    const people = await values('entry:added_by')
    expect(people.map((each: { name: string }) => each.name).sort()).toEqual(['Jo', 'Sam'])
    expect(await where(owner, type, 'entry:added_by', 'any_of', [jo.id])).toBe('B')
    expect(await sorted(owner, type, { field: 'entry:added_by' })).toBe('B A')
    expect((await jo.ask('GET', `/types/${type.id}/values?field=size`)).codes).toEqual(['invalid_value field'])

    // Whoever left is still known by what they did here.
    const [b] = (await list(owner, type, { conditions: [{ field: 'name', is: 'is', value: 'B' }] })).items
    expect((await owner.ask('PATCH', `/entries/${b.id}`, { marker: b.marker, values: { size: 1 } })).status).toBe(200)
    await owner.ask('DELETE', `/members/${jo.id}`)
    expect(await where(owner, type, 'entry:added_by', 'any_of', [jo.id])).toBe('B')
    expect(await where(owner, type, 'entry:changed_by', 'none_of', [jo.id])).toBe('A B')
  })

  test('work for entries from before there were lists', async () => {
    const { owner, type, first } = await everyKind()
    await add(
      owner,
      type,
      { name: 'D', tags: ['old'] },
      {
        extra: [
          { name: 'Guest', kind: 'link', value: first.id },
          { name: 'Later', kind: 'number' },
          { name: 'Seats', kind: 'number', value: 12 },
        ],
      },
    )
    const read = async () => {
      const entries = await db().selectFrom('entries').select(['id', 'sort', 'extra_values']).orderBy('id').execute()
      const versions = await db().selectFrom('versions').select(['entry_id', 'sort']).orderBy('entry_id').execute()
      const words = await db().selectFrom('words').selectAll().orderBy('entry_id').orderBy('field_id').execute()
      const plain = entries.map(each => ({
        ...each,
        sort: readJson(each.sort),
        extra_values: readJson(each.extra_values),
      }))
      return { entries: plain, versions: versions.map(each => ({ ...each, sort: readJson(each.sort) })), words }
    }
    const before = await read()
    expect(before.words.length).toBeGreaterThan(20)
    const wipe = async () => {
      await db().deleteFrom('words').execute()
      await db().updateTable('entries').set({ sort: '{}', extra_values: '{}' }).execute()
      await db().updateTable('versions').set({ sort: '{}' }).execute()
    }
    await wipe()
    const empty = await read()
    await writeInstall(db(), 'copies', 0)
    await refreshCopies(db())
    expect(await read()).toEqual(before)
    // Only once, because it takes a while for many entries.
    await wipe()
    await refreshCopies(db())
    expect(await read()).toEqual(empty)
  })

  test('keep up when a field changes its kind', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { fields: [name, { name: 'Size', kind: 'text' }] })
    await add(owner, type, { name: 'A', size: '12' })
    await add(owner, type, { name: 'B', size: '9' })
    await add(owner, type, { name: 'C', size: 'Huge' })
    expect(await sorted(owner, type, { field: 'size' })).toBe('A B C')
    const size = type.fields[1]!.id
    await owner.ask('POST', `/types/${type.id}/fields/${size}/convert`, { kind: 'number', marker: 1, apply: true })
    expect(await sorted(owner, type, { field: 'size' })).toBe('B A C')
    expect(await where(owner, type, 'size', 'above', 10)).toBe('A')
    const search = async (text: string) => names((await owner.ask('GET', `/search?text=${text}`)).json.items)
    expect(await search('12')).toBe('A')
    // It is now in a removed field, which can't be searched.
    expect(await search('huge')).toBe('')
    await owner.ask('POST', `/types/${type.id}/fields/${size}/convert`, { kind: 'long_text', marker: 2, apply: true })
    expect(await where(owner, type, 'size', 'contains', '12')).toBe('A')
  })
})

onBothEngines('searching', db => {
  test('looks through everything someone can see', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const options = [{ name: 'Très dur' }, { name: 'Easy' }]
    const fields = [
      name,
      { name: 'Notes', kind: 'long_text' },
      { name: 'Text', kind: 'rich_text' },
      { name: 'Level', kind: 'choice', options },
      { name: 'Phone', kind: 'phone' },
      { name: 'Old', kind: 'text' },
    ]
    const type = await makeType(owner, { fields })
    const secret = await makeType(owner, { name: 'Secret', plural: 'Secrets', key: 'secret', private: true })
    await add(owner, type, { name: 'A', notes: 'One two three four five six seven eight Harbour nine', old: 'gone' })
    await add(
      owner,
      type,
      { name: 'B', text: 'By the **har**bour _wall_' },
      { extra: [{ name: 'More', kind: 'text', value: 'Wall' }] },
    )
    await add(owner, type, { name: 'C', level: 'Très dur', phone: '+33 1 23 45' })
    await add(owner, type, { name: 'Harbour' })
    await add(owner, type, { name: 'D', old: 'A red sofa' }, { extra: [{ name: 'More', kind: 'text', value: 'Sofa' }] })
    await add(owner, secret, { name: 'Harbour secret' }, { extra: [{ name: 'More', kind: 'text', value: 'harbour' }] })
    const al = await addPerson('Al')
    const search = async (who: Browser, text: string, more = '') =>
      (await who.ask('GET', `/search?text=${encodeURIComponent(text)}${more}`)).json.items

    // Those that are called that come first, and then the newest.
    expect(names(await search(owner, 'HARBOUR'))).toBe('Harbour secret Harbour B A')
    expect(names(await search(al, 'harbour'))).toBe('Harbour B A')
    expect(names(await search(al, 'harbour', `&types=${secret.id}`))).toBe('')
    expect((await search(al, 'harbour')).map((each: { found?: object }) => each.found)).toEqual([
      undefined,
      { field: 'Text', text: 'By the harbour wall' },
      { field: 'Notes', text: '… three four five six seven eight Harbour nine' },
    ])
    // Every word has to be there, but they can be in different places.
    expect(names(await search(al, 'b wall'))).toBe('B')
    expect(names(await search(al, 'harbour wall nine'))).toBe('')
    expect((await search(al, 'dur'))[0]).toMatchObject({ title: 'C', found: { field: 'Level', text: 'Très dur' } })
    expect((await search(al, '12345'))[0]).toMatchObject({ title: 'C', found: { field: 'Phone', text: '+33 1 23 45' } })
    expect(names(await search(al, ' '))).toBe('')

    const steps: string[] = []
    for (let after = ''; ; ) {
      const { json } = await al.ask('GET', `/search?text=harbour&limit=1&after=${after}`)
      steps.push(names(json.items))
      if (!json.next) break
      after = json.next
    }
    expect(steps).toEqual(['Harbour', 'B', 'A'])
    const wrong = Buffer.from('["x"]').toString('base64url')
    expect((await al.ask('GET', `/search?text=harbour&after=${wrong}`)).codes).toEqual(['invalid_value after'])

    // Inside one list, together with its conditions.
    const within = async (text: string, shape: Partial<Shape> = {}) =>
      names((await list(al, type, shape, `&text=${text}`)).items)
    expect(await within('harbour')).toBe('Harbour B A')
    expect(await within('harbour', { conditions: [{ field: 'notes', is: 'empty' }] })).toBe('Harbour B')

    // A field that was removed can't be searched, and neither can the trash.
    expect(names(await search(al, 'gone'))).toBe('A')
    const hidden = type.fields.map(each => (['old', 'level'].includes(each.key) ? { ...each, hidden: true } : each))
    await owner.ask('PATCH', `/types/${type.id}`, { marker: 1, fields: hidden })
    expect(await search(al, 'gone')).toEqual([])
    expect(await search(al, 'dur')).toEqual([])
    // Nor is it quoted, when another field has the word too.
    expect((await search(al, 'sofa'))[0].found).toEqual({ field: 'More', text: 'Sofa' })
    const [b] = await search(al, 'wall')
    await owner.ask('DELETE', `/entries/${b.id}`)
    expect(await search(al, 'wall')).toEqual([])
  })

  test('follows every change to the text', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, {
      fields: [name, { name: 'Text', kind: 'rich_text' }, { name: 'Tags', kind: 'tags' }],
    })
    const search = async (text: string) => names((await owner.ask('GET', `/search?text=${text}`)).json.items)
    let entry = await add(owner, type, { name: 'A', text: 'first', tags: ['loud'] })
    const edit = async (values: object) => {
      entry = (await owner.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values })).json
    }
    await edit({ tags: ['quiet'] })
    expect([await search('first'), await search('loud'), await search('quiet')]).toEqual(['A', '', 'A'])
    await edit({ text: 'second' })
    expect([await search('first'), await search('second')]).toEqual(['', 'A'])
    await edit({ text: null })
    expect(await search('second')).toBe('')
  })
})

onBothEngines('views', db => {
  const shape: Partial<Shape> = { conditions: [{ field: 'size', is: 'above', value: 3 }], sort: [{ field: 'size' }] }
  const fields = [name, { name: 'Size', kind: 'number' }, { name: 'About', kind: 'link', many: true }]

  test('remember cards or a table without changing the list', async () => {
    const { owner } = await setUpInstall(db())
    const type = await makeType(owner, { fields })
    const save = (display: string) =>
      owner.ask('POST', '/views', { type: type.id, name: 'Big ones', shape: { ...shape, display } })
    expect((await save('grid')).codes).toEqual(['invalid_value shape.display'])
    const { json: cards } = await save('cards')
    expect(cards.shape).toMatchObject({ display: 'cards', sort: [{ field: type.fields[1]!.id }] })
    const views = async () => (await owner.ask('GET', `/views?type=${type.id}`)).json.items
    expect((await views())[0].shape).toEqual(cards.shape)
    const table = { ...cards.shape, display: 'table' }
    const patched = await owner.ask('PATCH', `/views/${cards.id}`, { marker: cards.marker, shape: table })
    expect(patched.status).toBe(200)
    expect((await views())[0].shape).toEqual(table)
  })

  test('are for whoever made them until they share them', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const type = await makeType(owner, { fields })
    const size = type.fields[1]!.id
    const jo = await addPerson('Jo', { role: 'editor', usual: 'edit', permissions: [], types: {} })
    const al = await addPerson('Al')
    const views = async (who: Browser) => (await who.ask('GET', `/views?type=${type.id}`)).json.items
    const made = await jo.ask('POST', '/views', { type: type.id, name: ' Big ones ', shape })
    expect(made.status).toBe(201)
    const view = made.json
    expect(view).toEqual({
      id: expect.any(String),
      type: type.id,
      name: 'Big ones',
      shared: false,
      translations: {},
      // With IDs, so that renaming a field doesn't break it.
      shape: { ...emptyShape, conditions: [{ field: size, is: 'above', value: 3 }], sort: [{ field: size }] },
      marker: 1,
      by: { id: jo.id, name: 'Jo' },
      canChange: true,
    })
    expect(await views(jo)).toEqual([view])
    expect(await views(owner)).toEqual([])
    const change = (who: Browser, input: object) => who.ask('PATCH', `/views/${view.id}`, { marker: 1, ...input })
    expect((await change(owner, { name: 'x' })).status).toBe(404)

    expect((await change(jo, { shared: true })).json).toMatchObject({ shared: true, marker: 2, name: 'Big ones' })
    expect((await change(jo, { name: 'x' })).codes).toEqual(['changed'])
    expect((await views(al))[0]).toMatchObject({ name: 'Big ones', canChange: false })
    expect((await views(owner))[0]).toMatchObject({ canChange: true })
    expect((await change(al, { marker: 2, name: 'x' })).codes).toEqual(['not_allowed'])
    expect((await al.ask('DELETE', `/views/${view.id}`)).codes).toEqual(['not_allowed'])
    // Anyone can keep their own, but sharing one changes what everybody sees.
    const own = await al.ask('POST', '/views', { type: type.id, name: 'Mine', shape })
    expect(own.status).toBe(201)
    expect((await al.ask('POST', '/views', { type: type.id, name: 'Ours', shared: true })).codes).toEqual([
      'not_allowed',
    ])
    expect((await al.ask('PATCH', `/views/${own.json.id}`, { marker: 1, shared: true })).codes).toEqual(['not_allowed'])
    expect(
      (await jo.ask('POST', '/views', { type: type.id, name: 'x', shape: { sort: [{ field: 'nope' }] } })).codes,
    ).toEqual(['unknown_name sort.0.field'])
    expect((await owner.ask('DELETE', `/views/${view.id}`)).status).toBe(204)
    expect(await views(jo)).toEqual([])
    const actions = await db()
      .selectFrom('activity')
      .select('action')
      .where('action', 'like', 'view%')
      .orderBy('id')
      .execute()
    expect(actions.map(each => each.action)).toEqual(['view_added', 'view_changed', 'view_added', 'view_deleted'])
  })

  test('can be changed for everyone only by someone who can change the entries', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const type = await makeType(owner, { fields })
    const access = { role: 'editor', usual: 'edit', permissions: [], types: {} }
    const jo = await addPerson('Jo', access)
    const kim = await addPerson('Kim', access)
    const ours = (await jo.ask('POST', '/views', { type: type.id, name: 'Ours', shared: true })).json
    const mine = (await jo.ask('POST', '/views', { type: type.id, name: 'Mine' })).json
    // Being able to change entries is not enough for what someone else made.
    expect((await kim.ask('PATCH', `/views/${ours.id}`, { marker: 1, name: 'x' })).codes).toEqual(['not_allowed'])
    const { items } = (await owner.ask('GET', '/members')).json
    const { marker } = items.find((each: { id: string }) => each.id === jo.id)
    const less = { marker, access: { ...access, usual: 'view' } }
    expect((await owner.ask('PATCH', `/members/${jo.id}`, less)).status).toBe(200)
    const change = (id: string) => jo.ask('PATCH', `/views/${id}`, { marker: 1, name: 'Other' })
    expect((await change(ours.id)).codes).toEqual(['not_allowed'])
    expect((await jo.ask('DELETE', `/views/${ours.id}`)).codes).toEqual(['not_allowed'])
    expect((await change(mine.id)).json).toMatchObject({ name: 'Other', canChange: true })

    const more = () => kim.ask('POST', '/views', { type: type.id, name: 'x' })
    for (let i = 0; i < 100; i++) expect((await more()).status).toBe(201)
    expect((await more()).codes).toEqual(['invalid_value'])
  })

  test('show each person only what they can see', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const type = await makeType(owner, { fields })
    const secret = await makeType(owner, { name: 'Secret', plural: 'Secrets', key: 'secret', private: true })
    const hidden = await add(owner, secret, { name: 'AAA' })
    const seen = await add(owner, type, { name: 'Seen' })
    const al = await addPerson('Al')
    const about = { field: 'about', is: 'any_of', value: [hidden.id, seen.id] }
    const share = (type: EntryType, shape: object) =>
      owner.ask('POST', '/views', { type: type.id, name: 'x', shared: true, shape })
    await add(owner, type, { name: 'More' }, { extra: [{ name: 'See', kind: 'link', value: [hidden.id] }] })
    await share(type, { conditions: [about, { field: 'extra:link:see', is: 'any_of', value: [hidden.id] }] })
    await share(secret, {})
    expect((await owner.ask('GET', '/views')).json.items).toHaveLength(2)
    const { items } = (await al.ask('GET', '/views')).json
    expect(items).toHaveLength(1)
    expect(items[0].shape.conditions[0].value).toEqual(['other', seen.id])
    expect(items[0].shape.conditions[1].value).toEqual(['other'])
    expect((await al.ask('GET', `/views?type=${secret.id}`)).status).toBe(404)
    // Saying so is better than an empty list.
    expect((await ask(al, type, items[0].shape)).codes).toEqual([
      'unseen conditions.0.value',
      'unseen conditions.1.value',
    ])
  })

  test('go together with their type, and stay when whoever shared them has left', async () => {
    const { owner, add: addPerson } = await setUpInstall(db())
    const type = await makeType(owner)
    const jo = await addPerson('Jo', { role: 'editor', usual: 'edit', permissions: [], types: {} })
    await jo.ask('POST', '/views', { type: type.id, name: 'Ours', shared: true })
    await jo.ask('POST', '/views', { type: type.id, name: 'Mine' })
    await owner.ask('DELETE', `/members/${jo.id}`)
    const { items } = (await owner.ask('GET', '/views')).json
    expect(items.map((each: { name: string }) => each.name)).toEqual(['Ours'])
    expect((await owner.ask('DELETE', `/types/${type.id}`)).status).toBe(204)
    expect(await db().selectFrom('views').selectAll().execute()).toEqual([])
  })
})

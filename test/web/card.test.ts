import { describe, expect, test } from 'vitest'
import type { Entry, ExtraField } from '../../src/shared/entries.ts'
import type { FileInfo } from '../../src/shared/files.ts'
import { type Channel, type Release, untouched } from '../../src/shared/sending.ts'
import type { EntryType, Field, Kind, Option } from '../../src/shared/types.ts'
import { cardOf, daysAhead, pictureOf, stepsField } from '../../src/web/card/content.ts'

// Noon in London on 19 December 2026. In Auckland it is already 20 December.
const now = new Date('2026-12-19T12:00:00.000Z')
const zone = 'Europe/London'

let count = 0
const field = (key: string, kind: Kind, more: Partial<Field> = {}): Field => ({
  id: `f-${key}`,
  key,
  name: key,
  kind,
  title: false,
  help: '',
  required: false,
  inList: false,
  hidden: false,
  perLanguage: false,
  shared: false,
  ...more,
})

const type = (fields: Field[], more: Partial<EntryType> = {}): EntryType => ({
  id: 't',
  key: 't',
  name: 'Thing',
  plural: 'Things',
  icon: 'box',
  color: '#000000',
  private: false,
  fields,
  guidance: '',
  languages: false,
  language: 'en',
  translations: {},
  sending: false,
  channels: [],
  calendar: false,
  dates: [],
  marker: 1,
  level: 'edit',
  entries: 0,
  ...more,
})

const file = (id: string, mime: string): FileInfo =>
  ({ id, name: id, type: mime, size: 1, description: '' }) as FileInfo

const entry = (values: Entry['values'] = {}, more: Partial<Entry> = {}): Entry =>
  ({
    id: `e${++count}`,
    type: 't',
    key: 'e',
    title: 'Hi',
    values,
    linked: [],
    files: [],
    marker: 'm',
    extra: [],
    last: {},
    ...more,
  }) as Entry

const release = (channel: string, language: string, more: Partial<Release> = {}): Release => ({
  ...untouched(language, channel),
  ...more,
})

const channel = (id: string, languages: string[] = []): Pick<Channel, 'id' | 'languages'> => ({ id, languages })

const options = (...ids: string[]): Option[] => ids.map(id => ({ id, name: id, hidden: false }))

const name = field('name', 'text', { title: true, required: true })

describe('picture', () => {
  const photo = field('photo', 'file', { id: 'photo' })
  const scan = field('scan', 'file')
  const goat = type([name, scan, photo])

  test('the first picture in the order of the fields wins', () => {
    const e = entry(
      { scan: ['pdf', 'png'], photo: ['jpg'] },
      { files: [file('pdf', 'application/pdf'), file('png', 'image/png'), file('jpg', 'image/jpeg')] },
    )
    // The PDF in the first field is skipped, and the picture after it comes before the later field.
    expect(cardOf(e, goat, { zone, now }).picture?.id).toBe('png')
  })

  test.each(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'])('%s is a picture', mime => {
    const e = entry({ photo: ['a'] }, { files: [file('a', mime)] })
    expect(cardOf(e, goat, { zone, now }).picture?.id).toBe('a')
  })

  test('a hidden file field is skipped', () => {
    const t = type([name, { ...scan, hidden: true }, photo])
    const e = entry({ scan: ['a'], photo: ['b'] }, { files: [file('a', 'image/png'), file('b', 'image/webp')] })
    expect(cardOf(e, t, { zone, now }).picture?.id).toBe('b')
  })

  test('a file in an extra field counts after the fields of the type', () => {
    const extra: ExtraField = { id: 'x', name: 'More', kind: 'file', value: ['x1'] }
    const files = [file('x1', 'image/png'), file('p', 'image/jpeg')]
    expect(cardOf(entry({ photo: ['p'] }, { files, extra: [extra] }), goat, { zone, now }).picture?.id).toBe('p')
    expect(cardOf(entry({}, { files, extra: [extra] }), goat, { zone, now }).picture?.id).toBe('x1')
  })

  test('an extra field of another kind is not looked at', () => {
    const extra: ExtraField = { id: 'x', name: 'More', kind: 'tags', value: ['x1'] }
    expect(
      cardOf(entry({}, { files: [file('x1', 'image/png')], extra: [extra] }), goat, { zone, now }),
    ).not.toHaveProperty('picture')
  })

  test('without a picture there is none', () => {
    const e = entry({ scan: ['pdf'], photo: ['gone'] }, { files: [file('pdf', 'application/pdf')] })
    expect(cardOf(e, goat, { zone, now })).not.toHaveProperty('picture')
    expect(cardOf(entry(), goat, { zone, now })).not.toHaveProperty('picture')
  })
})

describe('pictureOf', () => {
  const photo = field('photo', 'file', { id: 'photo' })
  const scan = field('scan', 'file')
  const goat = type([name, scan, photo])
  const extra: ExtraField = { id: 'x', name: 'More', kind: 'file', value: ['x1'] }

  test('is the first picture in the order of the fields', () => {
    const e = entry(
      { scan: ['pdf', 'png'], photo: ['jpg'] },
      { files: [file('pdf', 'application/pdf'), file('png', 'image/png'), file('jpg', 'image/jpeg')] },
    )
    expect(pictureOf(e, goat).picture?.id).toBe('png')
  })

  test('skips a hidden file field', () => {
    const t = type([name, { ...scan, hidden: true }, photo])
    const e = entry({ scan: ['a'], photo: ['b'] }, { files: [file('a', 'image/png'), file('b', 'image/webp')] })
    expect(pictureOf(e, t).picture?.id).toBe('b')
  })

  test('skips files that are not pictures, and ids without a file', () => {
    const e = entry({ scan: ['pdf'], photo: ['gone'] }, { files: [file('pdf', 'application/pdf')] })
    expect(pictureOf(e, goat)).toEqual({})
    expect(pictureOf(entry(), goat)).toEqual({})
  })

  test('takes the own file fields of the entry after those of the type', () => {
    const files = [file('x1', 'image/png'), file('p', 'image/jpeg')]
    expect(pictureOf(entry({ photo: ['p'] }, { files, extra: [extra] }), goat).picture?.id).toBe('p')
    expect(pictureOf(entry({}, { files, extra: [extra] }), goat).picture?.id).toBe('x1')
  })

  test('works on a bare entry and agrees with the card', () => {
    const bare = { values: { photo: ['p'] }, files: [file('p', 'image/png')], extra: [] }
    expect(pictureOf(bare, goat).picture?.id).toBe('p')
    const e = entry({ photo: ['p'] }, { files: [file('p', 'image/png')] })
    expect(cardOf(e, goat, { zone, now }).picture).toEqual(pictureOf(e, goat).picture)
  })
})

describe('a bare entry', () => {
  test('is enough for a card', () => {
    const t = type([name, field('weight', 'number', { inList: true, required: true }), field('photo', 'file')])
    const bare = { values: { weight: 3, photo: ['p'] }, linked: [], files: [file('p', 'image/png')], extra: [] }
    const c = cardOf(bare, t, { zone, now })
    expect(c.picture?.id).toBe('p')
    expect(c.summary.map(each => each.key)).toEqual(['weight'])
    expect(c.next.map(each => each.is)).toEqual([])
  })
})

describe('summary', () => {
  const weight = field('weight', 'number', { inList: true })
  const colour = field('colour', 'text', { inList: true })
  const notes = field('notes', 'long_text')
  const goat = type([{ ...name, inList: true }, colour, notes, weight, field('photo', 'file', { inList: true })])

  test('has the fields in lists that have a value, in field order', () => {
    const c = cardOf(entry({ name: 'Bo', weight: 40, colour: 'brown', notes: 'x', photo: ['a'] }), goat, { zone, now })
    expect(c.summary.map(each => each.key)).toEqual(['colour', 'weight'])
  })

  test('leaves out empty values', () => {
    for (const empty of ['', null, [], undefined]) {
      const c = cardOf(entry({ colour: empty, weight: 0 }), goat, { zone, now })
      // Zero is a value.
      expect(c.summary.map(each => each.key)).toEqual(['weight'])
    }
    expect(cardOf(entry(), goat, { zone, now }).summary).toEqual([])
  })

  test('leaves out hidden fields', () => {
    const t = type([name, { ...colour, hidden: true }, weight])
    expect(cardOf(entry({ colour: 'red', weight: 1 }), t, { zone, now }).summary.map(each => each.key)).toEqual([
      'weight',
    ])
  })
})

describe('steps', () => {
  const stage = field('stage', 'choice', { steps: true, options: options('idea', 'draft', 'done') })
  const post = type([name, stage])

  test('are the single choice with steps, and say where the entry is', () => {
    const c = cardOf(entry({ stage: 'draft' }), post, { zone, now })
    expect(c.steps?.field.key).toBe('stage')
    expect(c.steps?.options.map(each => each.id)).toEqual(['idea', 'draft', 'done'])
    expect(c.steps?.at).toBe(1)
  })

  test('are before the first when the entry has no value', () => {
    expect(cardOf(entry(), post, { zone, now }).steps?.at).toBe(-1)
    expect(cardOf(entry({ stage: 'gone' }), post, { zone, now }).steps?.at).toBe(-1)
  })

  test('keep a hidden option only while the entry is at it', () => {
    const hid = field('stage', 'choice', {
      steps: true,
      options: [...options('idea'), { id: 'old', name: 'old', hidden: true }, ...options('done')],
    })
    const t = type([name, hid])
    const at = cardOf(entry({ stage: 'old' }), t, { zone, now }).steps
    expect(at?.options.map(each => each.id)).toEqual(['idea', 'old', 'done'])
    expect(at?.at).toBe(1)
    const elsewhere = cardOf(entry({ stage: 'done' }), t, { zone, now }).steps
    expect(elsewhere?.options.map(each => each.id)).toEqual(['idea', 'done'])
    expect(elsewhere?.at).toBe(1)
  })

  test('ignore a field of several choices', () => {
    const t = type([name, field('tags', 'choices', { steps: true, options: options('a', 'b') })])
    expect(cardOf(entry({ tags: ['a'] }), t, { zone, now })).not.toHaveProperty('steps')
    expect(stepsField(t)).toBeUndefined()
  })

  test('ignore a hidden field, a field without options and a field without the switch', () => {
    expect(stepsField(type([name, { ...stage, hidden: true }]))).toBeUndefined()
    expect(stepsField(type([name, { ...stage, options: [] }]))).toBeUndefined()
    expect(stepsField(type([name, { ...stage, steps: false }]))).toBeUndefined()
    expect(stepsField(type([name, stage]))?.key).toBe('stage')
  })

  test('use the first field when two have the switch', () => {
    const other = field('other', 'choice', { steps: true, options: options('a') })
    expect(stepsField(type([name, other, stage]))?.key).toBe('other')
  })
})

describe('next: needed', () => {
  const goat = type([
    name,
    field('weight', 'number', { required: true }),
    field('colour', 'text', { required: true, hidden: true }),
    field('born', 'text'),
    field('story', 'rich_text', { required: true }),
  ])

  test('names required fields that are empty, but not the title or hidden ones', () => {
    const c = cardOf(entry({ name: '' }), goat, { zone, now })
    expect(c.next.map(each => (each.is === 'needed' ? each.field.key : each.is))).toEqual(['weight', 'story'])
  })

  test('leaves out fields that have a value', () => {
    const c = cardOf(entry({ weight: 0, story: 'x' }), goat, { zone, now })
    expect(c.next).toEqual([])
  })

  test('a list leaves out formatted text, which it cannot know to be empty', () => {
    const c = cardOf(entry(), goat, { zone, now, listed: true })
    expect(c.next.map(each => (each.is === 'needed' ? each.field.key : each.is))).toEqual(['weight'])
  })
})

describe('next: sends', () => {
  const post = type([name], { sending: true })
  const grid = (releases: Release[], channels = ['blog', 'mail']) => ({ channels, releases })
  const names = (
    releases: Release[],
    context: Partial<Parameters<typeof cardOf>[2]> = {},
    t = post,
    shown: Partial<Entry> = {},
  ) =>
    cardOf(entry({}, shown), t, { zone, now, grid: grid(releases), ...context }).next.map(
      each => `${each.is}:${'channel' in each ? each.channel : ''}`,
    )

  test('a plan for today without a time is due', () => {
    const c = cardOf(entry(), post, {
      zone,
      now,
      grid: grid([release('blog', 'en', { planned: { day: '2026-12-19' } })]),
    })
    expect(c.next).toEqual([{ is: 'due', channel: 'blog', language: 'en', planned: { day: '2026-12-19' } }])
  })

  test('a plan with a time later today is planned, not due', () => {
    const planned = { day: '2026-12-19', at: '2026-12-19T18:00:00.000Z' }
    expect(names([release('blog', 'en', { planned })])).toEqual(['planned:blog'])
    const reached = { day: '2026-12-19', at: '2026-12-19T11:00:00.000Z' }
    expect(names([release('blog', 'en', { planned: reached })])).toEqual(['due:blog'])
  })

  test('a plan for a day before is due, and one after is planned', () => {
    expect(names([release('blog', 'en', { planned: { day: '2026-12-01' } })])).toEqual(['due:blog'])
    expect(names([release('blog', 'en', { planned: { day: '2027-01-01' } })])).toEqual(['planned:blog'])
  })

  test('leaves out what is not going, not planned, on hold or in a channel that is not shown', () => {
    const planned = { day: '2026-12-19' }
    expect(
      names([
        release('blog', 'en', { planned, going: false }),
        release('blog', 'de', {}),
        release('mail', 'en', { planned, hold: true }),
        release('other', 'en', { planned }),
      ]),
    ).toEqual([])
  })

  test('lists what is due, oldest first', () => {
    const c = cardOf(entry(), post, {
      zone,
      now,
      grid: grid([
        release('mail', 'en', { planned: { day: '2026-12-18' } }),
        release('blog', 'en', { planned: { day: '2026-12-10' } }),
      ]),
    })
    expect(c.next.map(each => ('channel' in each ? each.channel : ''))).toEqual(['blog', 'mail'])
  })

  test('shows only the soonest of what is planned', () => {
    const c = cardOf(entry(), post, {
      zone,
      now,
      grid: grid([
        release('mail', 'en', { planned: { day: '2027-02-01' } }),
        release('blog', 'en', { planned: { day: '2027-01-05' } }),
      ]),
    })
    expect(c.next).toHaveLength(1)
    expect(c.next[0]).toMatchObject({ is: 'planned', channel: 'blog' })
  })

  test('a day without a time sorts before a time on the same day', () => {
    const c = cardOf(entry(), post, {
      zone,
      now,
      grid: grid([
        release('mail', 'en', { planned: { day: '2027-01-05', at: '2027-01-05T08:00:00.000Z' } }),
        release('blog', 'en', { planned: { day: '2027-01-05' } }),
      ]),
    })
    expect(c.next[0]).toMatchObject({ is: 'planned', channel: 'blog' })
  })

  test('puts due sends before the soonest planned one', () => {
    expect(
      names([
        release('mail', 'en', { planned: { day: '2027-01-05' } }),
        release('blog', 'en', { planned: { day: '2026-12-19' } }),
      ]),
    ).toEqual(['due:blog', 'planned:mail'])
  })

  test('with channels, leaves out a language the channel does not take', () => {
    const releases = [release('blog', 'de', { planned: { day: '2026-12-19' } })]
    const german = { language: 'de' }
    expect(names(releases, { channels: [channel('blog', ['en']), channel('mail')] }, post, german)).toEqual([])
    // No languages listed means every language.
    expect(names(releases, { channels: [channel('blog', []), channel('mail')] }, post, german)).toEqual(['due:blog'])
  })

  test('with channels, leaves out a channel that is not among them', () => {
    const releases = [release('blog', 'en', { planned: { day: '2026-12-19' } })]
    expect(names(releases, { channels: [channel('mail')] })).toEqual([])
  })

  test('without channels, nothing is left out for that reason', () => {
    const releases = [release('blog', 'de', { planned: { day: '2026-12-19' } })]
    expect(names(releases, {}, post, { language: 'de' })).toEqual(['due:blog'])
  })

  test('speaks for the plans of the language it is shown in', () => {
    const releases = [
      release('blog', 'en', { planned: { day: '2026-12-19' } }),
      release('mail', 'fr', { planned: { day: '2026-12-20' } }),
    ]
    // In English, French is named only while it isn't written. When it goes out is left to the French side.
    const french = { translated: ['fr'] }
    expect(names(releases, {}, post, french)).toEqual(['due:blog'])
    expect(names(releases, {}, post, { ...french, language: 'en' })).toEqual(['due:blog'])
    expect(names(releases, {}, post, { ...french, language: 'fr' })).toEqual(['planned:mail'])
  })

  test('without a grid there is nothing to send', () => {
    expect(cardOf(entry(), post, { zone, now }).next).toEqual([])
  })

  test('the day is the one in the zone, far from UTC', () => {
    // 12:00 UTC is already the 20th in Auckland, so a plan for the 20th is due there and not in London.
    const releases = [release('blog', 'en', { planned: { day: '2026-12-20' } })]
    expect(names(releases)).toEqual(['planned:blog'])
    expect(names(releases, { zone: 'Pacific/Auckland' })).toEqual(['due:blog'])
  })
})

describe('next: unwritten', () => {
  const post = type([name], { sending: true, languages: true, language: 'en' })
  const planned = { day: '2027-01-05' }
  const grid = (releases: Release[]) => ({ channels: ['blog'], releases })
  const unwritten = (t: EntryType, e: Entry, releases: Release[]) =>
    cardOf(e, t, { zone, now, grid: grid(releases) }).next.filter(each => each.is === 'unwritten')
  const german = (more: Partial<Entry> = {}) => entry({}, { language: 'de', ...more })

  test('names a language with a plan and nothing written, once, in the first language and in its own', () => {
    const releases = [release('blog', 'de', { planned }), release('blog', 'de', { planned: { day: '2027-02-01' } })]
    expect(unwritten(post, entry(), releases)).toEqual([{ is: 'unwritten', language: 'de' }])
    expect(unwritten(post, entry({}, { language: 'en' }), releases)).toEqual([{ is: 'unwritten', language: 'de' }])
    expect(unwritten(post, german(), releases)).toEqual([{ is: 'unwritten', language: 'de' }])
  })

  test('in another language, speaks only for that one', () => {
    const releases = [release('blog', 'de', { planned }), release('blog', 'fr', { planned })]
    expect(unwritten(post, german(), releases)).toEqual([{ is: 'unwritten', language: 'de' }])
    expect(unwritten(post, german({ translated: ['de'] }), releases)).toEqual([])
  })

  test('does not name the main language or a translated one', () => {
    const releases = [release('blog', 'en', { planned }), release('blog', 'fr', { planned })]
    expect(unwritten(post, entry({}, { translated: ['fr'] }), releases)).toEqual([])
    expect(unwritten(post, entry({}, { language: 'fr', translated: ['fr'] }), releases)).toEqual([])
  })

  test('needs a plan that is going and not on hold', () => {
    const on = (language: string, more: Partial<Release>) => [language, [release('blog', language, more)]] as const
    for (const [language, releases] of [
      on('de', {}),
      on('fr', { planned, hold: true }),
      on('es', { planned, going: false }),
    ])
      expect(unwritten(post, entry({}, { language }), [...releases])).toEqual([])
  })

  test('is for types with languages only', () => {
    const plain = type([name], { sending: true, languages: false })
    expect(unwritten(plain, german(), [release('blog', 'de', { planned })])).toEqual([])
  })

  test('comes after what is needed and before the sends', () => {
    const t = type([name, field('body', 'text', { required: true })], { sending: true, languages: true })
    const c = cardOf(german(), t, {
      zone,
      now,
      grid: grid([release('blog', 'de', { planned: { day: '2026-12-19' } })]),
    })
    expect(c.next.map(each => each.is)).toEqual(['needed', 'unwritten', 'due'])
  })
})

describe('next: dates', () => {
  const born = field('born', 'date')
  const visit = field('visit', 'date_time')
  const pet = type([name, born, visit, field('hid', 'date', { hidden: true })], {
    calendar: true,
    dates: [
      { field: born.id, yearly: false },
      { field: visit.id, yearly: false },
    ],
  })
  const dates = (t: EntryType, values: Entry['values'], context: Partial<Parameters<typeof cardOf>[2]> = {}) =>
    cardOf(entry(values), t, { zone, now, ...context }).next.map(each =>
      each.is === 'date' ? `${each.field.key}:${each.day}:${each.days}` : each.is,
    )

  test('counts a day from today up to 30 days ahead, both ends included', () => {
    expect(daysAhead).toBe(30)
    expect(dates(pet, { born: '2026-12-19' })).toEqual(['born:2026-12-19:0'])
    expect(dates(pet, { born: '2027-01-18' })).toEqual(['born:2027-01-18:30'])
    expect(dates(pet, { born: '2027-01-19' })).toEqual([])
  })

  test('leaves out a day in the past', () => {
    expect(dates(pet, { born: '2026-12-18' })).toEqual([])
  })

  test('takes the day of a date with a time in the zone', () => {
    // 23:30 UTC on the 24th is the 25th in Auckland.
    const visiting = { visit: { at: '2026-12-24T23:30:00.000Z', zone: 'UTC' } }
    expect(dates(pet, visiting)).toEqual(['visit:2026-12-24:5'])
    expect(dates(pet, visiting, { zone: 'Pacific/Auckland' })).toEqual(['visit:2026-12-25:5'])
  })

  test('uses the day in the zone of the place for what is today as well', () => {
    // It is the 20th in Auckland, so the 19th is already past there.
    expect(dates(pet, { born: '2026-12-19' }, { zone: 'Pacific/Auckland' })).toEqual([])
  })

  test('leaving out the reader zone gives the zone of the place', () => {
    const visiting = { visit: { at: '2026-12-24T23:30:00.000Z', zone: 'UTC' } }
    for (const place of ['Europe/London', 'Pacific/Auckland']) {
      expect(dates(pet, visiting, { zone: place })).toEqual(dates(pet, visiting, { zone: place, here: place }))
    }
  })

  test('the day and the days away follow the reader, not the place', () => {
    // 23:30 UTC on the 24th is the 25th in Auckland, where it is already the 20th today.
    const visiting = { visit: { at: '2026-12-24T23:30:00.000Z', zone: 'UTC' } }
    expect(dates(pet, visiting, { zone: 'Europe/London', here: 'Pacific/Auckland' })).toEqual(['visit:2026-12-25:5'])
    expect(dates(pet, visiting, { zone: 'Pacific/Auckland', here: 'Europe/London' })).toEqual(['visit:2026-12-24:5'])
    // Past for both readers: the 18th in London, the 19th in Auckland, where today is the 20th.
    const early = { visit: { at: '2026-12-18T23:30:00.000Z', zone: 'UTC' } }
    expect(dates(pet, early, { zone: 'Europe/London', here: 'Pacific/Auckland' })).toEqual([])
    expect(dates(pet, early, { zone: 'Pacific/Auckland', here: 'Europe/London' })).toEqual([])
    const edge = { visit: { at: '2026-12-19T23:30:00.000Z', zone: 'UTC' } }
    expect(dates(pet, edge, { zone: 'Europe/London', here: 'Europe/London' })).toEqual(['visit:2026-12-19:0'])
    expect(dates(pet, edge, { zone: 'Europe/London', here: 'Pacific/Auckland' })).toEqual(['visit:2026-12-20:0'])
    expect(dates(pet, edge, { zone: 'Pacific/Auckland', here: 'Europe/London' })).toEqual(['visit:2026-12-19:0'])
  })

  test('today follows the reader', () => {
    // It is the 20th in Kiritimati, though still the 19th in London.
    const late = new Date('2026-12-19T12:30:00.000Z')
    const context = { now: late, zone: 'Europe/London', here: 'Pacific/Kiritimati' }
    expect(dates(pet, { born: '2026-12-20' }, context)).toEqual(['born:2026-12-20:0'])
    expect(dates(pet, { born: '2026-12-19' }, context)).toEqual([])
    expect(dates(pet, { born: '2026-12-20' }, { now: late, zone: 'Europe/London' })).toEqual(['born:2026-12-20:1'])
  })

  test('a send follows the clock of the place, not the reader', () => {
    const post = type([name], { sending: true })
    const late = new Date('2026-12-19T12:30:00.000Z')
    const grid = { channels: ['blog'], releases: [release('blog', 'en', { planned: { day: '2026-12-20' } })] }
    const c = cardOf(entry(), post, { now: late, zone: 'Europe/London', here: 'Pacific/Kiritimati', grid })
    expect(c.next.map(each => each.is)).toEqual(['planned'])
    const there = cardOf(entry(), post, { now: late, zone: 'Pacific/Kiritimati', here: 'Europe/London', grid })
    expect(there.next.map(each => each.is)).toEqual(['due'])
  })

  test('puts the soonest first', () => {
    const c = dates(pet, { born: '2027-01-10', visit: { at: '2026-12-24T10:00:00.000Z', zone: 'UTC' } })
    expect(c).toEqual(['visit:2026-12-24:5', 'born:2027-01-10:22'])
  })

  test('is empty when the calendar is off or the field is hidden', () => {
    expect(dates({ ...pet, calendar: false }, { born: '2026-12-20' })).toEqual([])
    const hid = type([name, field('hid', 'date', { hidden: true })], {
      calendar: true,
      dates: [{ field: 'f-hid', yearly: false }],
    })
    expect(dates(hid, { hid: '2026-12-20' })).toEqual([])
  })

  test('ignores a field that is empty or not in the type', () => {
    const t = { ...pet, dates: [...pet.dates, { field: 'nothing', yearly: false }] }
    expect(dates(t, { born: '' })).toEqual([])
  })

  describe('with an end', () => {
    const [start, end] = [field('start', 'date_time'), field('end', 'date_time')]
    const event = type([name, start, end], {
      calendar: true,
      dates: [{ field: start.id, end: end.id, yearly: false }],
    })
    const next = (values: Entry['values'], at = now) => cardOf(entry(values), event, { zone, now: at }).next
    const london = (at: string) => ({ at, zone })

    test('is under way from its start until its end, and says when it ends', () => {
      const going = { start: london('2026-12-19T10:00:00.000Z'), end: london('2026-12-19T15:00:00.000Z') }
      expect(next(going)).toEqual([
        {
          is: 'date',
          field: start,
          day: '2026-12-19',
          days: 0,
          at: '2026-12-19T10:00:00.000Z',
          until: { day: '2026-12-19', days: 0, at: '2026-12-19T15:00:00.000Z' },
        },
      ])
      // Before it starts, it comes next as a start. Once it ended, there is nothing to say.
      expect(next(going, new Date('2026-12-19T09:00:00.000Z'))[0]).not.toHaveProperty('until')
      expect(next(going, new Date('2026-12-19T15:00:00.000Z'))).toEqual([])
    })

    test('a day alone lasts all of that day, at either end', () => {
      expect(next({ start: '2026-12-17', end: '2026-12-19' })[0]).toMatchObject({
        days: -2,
        until: { day: '2026-12-19', days: 0 },
      })
      expect(next({ start: '2026-12-17', end: '2026-12-18' })).toEqual([])
      expect(next({ start: london('2026-12-19T11:59:00.000Z'), end: '2026-12-21' })[0]).toMatchObject({
        until: { day: '2026-12-21', days: 2 },
      })
      expect(next({ start: '2026-12-19', end: london('2026-12-19T11:00:00.000Z') })).toEqual([])
    })

    test('comes before anything else, since it is going on now', () => {
      const both = type([name, start, end, born], {
        calendar: true,
        dates: [
          { field: born.id, yearly: false },
          { field: start.id, end: end.id, yearly: false },
        ],
      })
      const c = cardOf(entry({ born: '2026-12-19', start: '2026-12-18', end: '2026-12-20' }), both, { zone, now })
      expect(c.next.map(each => (each.is === 'date' ? each.field.key : each.is))).toEqual(['start', 'born'])
    })
  })

  describe('that come every year', () => {
    const yearly = (...fields: Field[]) =>
      type([name, ...fields], { calendar: true, dates: fields.map(each => ({ field: each.id, yearly: true })) })

    test('count from their next one, this year or the next', () => {
      const t = yearly(born)
      expect(dates(t, { born: '1990-12-25' })).toEqual(['born:2026-12-25:6'])
      // Past this year, so next year, which is too far.
      expect(dates(t, { born: '1990-12-10' })).toEqual([])
      // Just after the new year, from a day late in the old one.
      expect(dates(t, { born: '1990-01-05' })).toEqual(['born:2027-01-05:17'])
      expect(dates(t, { born: '1990-12-19' })).toEqual(['born:2026-12-19:0'])
    })

    test('a yearly day with a time is taken in the zone too', () => {
      const t = yearly(visit)
      expect(
        dates(t, { visit: { at: '2020-12-24T23:30:00.000Z', zone: 'UTC' } }, { zone: 'Pacific/Auckland' }),
      ).toEqual(['visit:2026-12-25:5'])
    })

    test('29 February in a year without one is 28 February', () => {
      const t = yearly(born)
      const late = new Date('2027-02-20T12:00:00.000Z')
      expect(dates(t, { born: '2000-02-29' }, { now: late })).toEqual(['born:2027-02-28:8'])
      const leap = new Date('2028-02-20T12:00:00.000Z')
      expect(dates(t, { born: '2000-02-29' }, { now: leap })).toEqual(['born:2028-02-29:9'])
    })
  })
})

describe('next: order and trash', () => {
  const post = type([name, field('body', 'text', { required: true }), field('on', 'date')], {
    sending: true,
    languages: true,
    calendar: true,
    dates: [{ field: 'f-on', yearly: false }],
  })
  const grid = {
    channels: ['blog'],
    releases: [
      release('blog', 'de', { planned: { day: '2026-12-01' } }),
      release('mail', 'de', { planned: { day: '2027-01-05' } }),
    ],
  }

  test('is needed, unwritten, due, planned, then dates', () => {
    const c = cardOf(entry({ on: '2026-12-22' }, { language: 'de' }), post, {
      zone,
      now,
      grid: { ...grid, channels: ['blog', 'mail'] },
    })
    expect(c.next.map(each => each.is)).toEqual(['needed', 'unwritten', 'due', 'planned', 'date'])
  })

  test('is empty for an entry in the trash', () => {
    const c = cardOf(entry({ on: '2026-12-22' }, { trashed: '2026-12-18T10:00:00.000Z' }), post, { zone, now, grid })
    expect(c.next).toEqual([])
    // The rest of the card is still there.
    expect(c.summary).toEqual([])
  })
})

describe('no type is special', () => {
  test('a goat and a post are told apart by their fields alone', () => {
    const goat = type(
      [{ ...name, inList: true }, field('photo', 'file'), field('weight', 'number', { inList: true, required: true })],
      { key: 'goat' },
    )
    const post = type([name, field('stage', 'choice', { steps: true, options: options('draft', 'live') })], {
      key: 'post',
      sending: true,
    })
    const g = cardOf(entry({ name: 'Bo', photo: ['p'] }, { files: [file('p', 'image/png')] }), goat, { zone, now })
    expect(g.picture?.id).toBe('p')
    expect(g.steps).toBeUndefined()
    expect(g.next.map(each => each.is)).toEqual(['needed'])

    const p = cardOf(entry({ stage: 'live' }), post, {
      zone,
      now,
      grid: { channels: ['blog'], releases: [release('blog', 'en', { planned: { day: '2026-12-19' } })] },
    })
    expect(p.picture).toBeUndefined()
    expect(p.steps?.at).toBe(1)
    expect(p.next.map(each => each.is)).toEqual(['due'])
  })
})

import { expect, test, vi } from 'vitest'
import type { Entry, ListedEntry } from '../../src/shared/entries.ts'
import { Refused } from '../../src/shared/errors.ts'
import type { EntryType, Field, Kind } from '../../src/shared/types.ts'
import { current } from '../../src/web/entry/draft.ts'
import { endFor, startFor, withEnd } from '../../src/web/entry/ends.ts'
import type { Server } from '../../src/web/entry/saver.ts'
import { changesInPlace, saverFor, startOf } from '../../src/web/list/in-place.ts'

const field = (key: string, kind: Kind, more: Partial<Field> = {}): Field => ({
  id: `${key}-id`,
  key,
  name: key,
  kind,
  title: false,
  help: '',
  required: false,
  inList: true,
  hidden: false,
  perLanguage: false,
  shared: false,
  ...more,
})

const name = field('name', 'text', { title: true })
const stage = field('stage', 'choice', { options: [{ id: 'idea', name: 'Idea', hidden: false }] })
const due = field('due', 'date')
const type = {
  id: 't',
  level: 'edit',
  fields: [name, stage, due, field('live', 'toggle')],
  dates: [],
} as unknown as EntryType
const trace = { at: '', by: { id: 'me', name: 'me' } }
const listed = (more: Partial<ListedEntry> = {}): ListedEntry => ({
  id: 'e',
  type: 't',
  key: 'e',
  title: 'Harbour lights',
  values: { name: 'Harbour lights', stage: 'idea' },
  linked: [],
  files: [],
  marker: '1',
  added: trace,
  changed: trace,
  extra: [],
  last: {},
  ...more,
})

test('only values that are picked can change in a list, and only by someone who may edit', () => {
  const entry = listed()
  for (const kind of ['choice', 'toggle', 'date', 'date_time'] as const)
    expect(changesInPlace(type, field('x', kind), entry)).toBe(true)
  for (const kind of ['text', 'long_text', 'rich_text', 'number', 'choices', 'tags', 'link', 'file', 'url'] as const)
    expect(changesInPlace(type, field('x', kind), entry)).toBe(false)
  expect(changesInPlace(type, undefined, entry)).toBe(false)
  expect(changesInPlace(type, { ...stage, hidden: true }, entry)).toBe(false)
  expect(changesInPlace(type, { ...stage, running: true }, entry)).toBe(false)
  expect(changesInPlace({ ...type, level: 'view' }, stage, entry)).toBe(false)
})

test('nothing in the trash changes in a list', () => {
  expect(changesInPlace(type, stage, listed({ trashed: '2026-12-20T10:00:00.000Z' }))).toBe(false)
})

test('a cell shows what was just saved until the list has caught up', () => {
  const entry = listed()
  expect(startOf(undefined, entry)).toBe(entry)
  const kept = { entry: listed({ marker: '2', values: { stage: 'done' } }) }
  expect(startOf(kept, entry).values.stage).toBe('done')
  // The list has loaded again, whatever it says now.
  expect(startOf(kept, listed({ marker: '3', values: { stage: 'other' } })).values.stage).toBe('other')
  expect(startOf(kept, listed({ marker: '2', values: { stage: 'done' } })).values.stage).toBe('done')
  // An answer the list asked for before the last save came back after it, so it is older than what was saved.
  const later = { entry: listed({ marker: '3-1', values: { stage: 'later' } }) }
  expect(startOf(later, listed({ marker: '2-1', values: { stage: 'done' } })).values.stage).toBe('later')
  expect(startOf(later, listed({ marker: '3-2', values: { stage: 'theirs' } })).values.stage).toBe('theirs')
})

/** A server with one entry, where someone else can change it too. */
function pretend(entry: ListedEntry, of = type) {
  let now: Entry = structuredClone(entry)
  const write = (values: Record<string, unknown>, by = 'me') => {
    const next = { ...now.values }
    for (const [id, value] of Object.entries(values)) {
      const key = of.fields.find(each => each.id === id || each.key === id)!.key
      if (value === null) delete next[key]
      else next[key] = value
    }
    const trace = { at: '', by: { id: by, name: by } }
    now = { ...now, values: next, marker: String(Number(now.marker) + 1), changed: trace }
    return structuredClone(now)
  }
  const server = {
    add: vi.fn<Server['add']>(),
    change: vi.fn<Server['change']>(async (_, body) => {
      if (body.marker !== now.marker) throw new Refused({ code: 'changed', message: '' })
      return write(body.values)
    }),
    read: vi.fn<Server['read']>(async () => structuredClone(now)),
  }
  return { server, now: () => now, other: (values: Record<string, unknown>) => write(values, 'Jo') }
}

test('a value saved in a list sends only itself, with the marker of the list', async () => {
  const entry = listed()
  const from = pretend(entry)
  const saver = saverFor(type, stage, entry, from.server)
  saver.change(stage.id, 'done')
  expect(await saver.finish()).toBe(true)
  expect(from.server.change).toHaveBeenCalledOnce()
  expect(from.server.change.mock.calls[0]![1]).toMatchObject({ marker: '1', values: { [stage.id]: 'done' } })
  expect(from.now().values).toEqual({ name: 'Harbour lights', stage: 'done' })
})

test('when someone else changed another value meanwhile, it is saved over the newer version', async () => {
  const entry = listed()
  const from = pretend(entry)
  from.other({ [due.id]: '2026-12-24' })
  const saver = saverFor(type, stage, entry, from.server)
  saver.change(stage.id, 'done')
  expect(await saver.finish()).toBe(true)
  expect(from.now().values).toEqual({ name: 'Harbour lights', stage: 'done', due: '2026-12-24' })
  expect(saver.state().draft.clashes).toEqual({})
})

test('when someone else changed the same value meanwhile, it asks, and keeps what was picked', async () => {
  const entry = listed()
  const from = pretend(entry)
  from.other({ [stage.id]: 'theirs' })
  const saver = saverFor(type, stage, entry, from.server)
  saver.change(stage.id, 'mine')
  expect(await saver.finish()).toBe(false)
  expect(saver.state().draft.clashes).toEqual({ [stage.id]: { theirs: 'theirs', by: 'Jo' } })
  expect(saver.state().draft.mine[stage.id]).toBe('mine')
  expect(from.now().values.stage).toBe('theirs')

  saver.decide(stage.id, 'mine')
  expect(await saver.finish()).toBe(true)
  expect(from.now().values.stage).toBe('mine')
})

test('taking what someone else picked keeps the one given up in the history', async () => {
  const entry = listed()
  const from = pretend(entry)
  from.other({ [stage.id]: 'theirs' })
  const saver = saverFor(type, stage, entry, from.server)
  saver.change(stage.id, 'mine')
  await saver.finish()
  saver.decide(stage.id, 'theirs')
  expect(await saver.finish()).toBe(true)
  expect(from.server.change.mock.lastCall![1].asides).toEqual([
    { id: expect.any(String), values: { [stage.id]: 'mine' }, extra: [] },
  ])
  expect(from.now().values.stage).toBe('theirs')
})

test('a value changed again before the list has caught up goes on from what was saved, without asking', async () => {
  const live = field('live', 'toggle')
  const entry = listed()
  const from = pretend(entry)
  const first = saverFor(type, live, entry, from.server)
  first.change(live.id, true)
  expect(await first.finish()).toBe(true)
  const kept = { entry: first.state().entry! }
  const again = saverFor(type, live, startOf(kept, entry), from.server)
  again.change(live.id, false)
  expect(await again.finish()).toBe(true)
  expect(again.state().draft.clashes).toEqual({})
  expect(from.server.change).toHaveBeenCalledTimes(2)
  expect(from.now().values.live).toBe(false)
})

test('moving where a date starts moves where it ends, so that it lasts as long, and both are saved at once', async () => {
  const [start, end] = [field('start', 'date_time'), field('end', 'date_time')]
  const event = {
    ...type,
    fields: [name, start, end],
    dates: [{ field: start.id, end: end.id, yearly: false }],
  } as unknown as EntryType
  const paris = (at: string) => ({ at, zone: 'Europe/Paris' })
  const entry = listed({
    values: { name: 'Fair', start: paris('2026-12-15T09:00:00.000Z'), end: paris('2026-12-15T11:30:00.000Z') },
  })
  const from = pretend(entry, event)
  const saver = saverFor(event, start, entry, from.server)
  const change = withEnd(event, part => current(saver.state().draft, part), saver.change)
  change(start.id, paris('2026-12-16T13:00:00.000Z'))
  expect(await saver.finish()).toBe(true)
  expect(from.server.change).toHaveBeenCalledOnce()
  expect(from.now().values).toMatchObject({
    start: paris('2026-12-16T13:00:00.000Z'),
    end: paris('2026-12-16T15:30:00.000Z'),
  })
  // A day alone moves by days, and what has no end stays without one.
  change(start.id, '2026-12-18')
  expect(saver.state().draft.mine[end.id]).toEqual(paris('2026-12-18T15:30:00.000Z'))
  expect(startFor(event, end.id)).toBe(start.id)
  expect(endFor(event, start.id)).toBe(end.id)
  expect(endFor(event, end.id)).toBeUndefined()
})

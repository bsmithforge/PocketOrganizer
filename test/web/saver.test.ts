import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Entry } from '../../src/shared/entries.ts'
import { type ErrorCode, Refused } from '../../src/shared/errors.ts'
import type { Field } from '../../src/shared/types.ts'
import { extrasOf, newId, partsOf } from '../../src/web/entry/draft.ts'
import { createSaver, isSaved, type Server } from '../../src/web/entry/saver.ts'

const fields = ['name', 'size', 'story'].map(key => ({ id: `${key}-id`, key })) as Field[]
const refused = (code: ErrorCode, field?: string) => new Refused({ code, message: '', ...(field ? { field } : {}) })

/** A server with one entry at most, that follows the same rules as the real one. */
function pretend(start?: Record<string, unknown>) {
  let entry: Entry | undefined
  let by = 'me'
  const write = (body: { values: Record<string, unknown>; extra: object[]; key?: string }) => {
    const values = { ...entry?.values }
    for (const [id, value] of Object.entries(body.values)) {
      if (value === 'bad') throw refused('invalid_value', `values.${id}`)
      const key = fields.find(each => each.id === id)!.key
      if (value === null) delete values[key]
      else values[key] = value
    }
    const extra = [...(entry?.extra ?? [])]
    for (const each of body.extra as (Entry['extra'][number] & { remove?: boolean })[]) {
      const at = extra.findIndex(one => one.id === each.id)
      const { remove, ...kept } = each
      if (kept.name === 'taken') throw refused('already_exists', `extra.${body.extra.indexOf(each)}.name`)
      if (remove) extra.splice(at, 1)
      else if (at < 0) extra.push(kept)
      else extra[at] = kept
    }
    const marker = String(Number(entry?.marker ?? 0) + 1)
    const trace = { at: '', by: { id: by, name: by } }
    const key = body.key ?? entry?.key ?? 'key'
    entry = {
      id: 'e',
      type: 't',
      key,
      title: '',
      values,
      extra,
      linked: [],
      files: [],
      last: {},
      marker,
      added: trace,
      changed: trace,
    }
    return structuredClone(entry)
  }
  const server = {
    add: vi.fn<Server['add']>(async body => (entry ? structuredClone(entry) : write(body))),
    change: vi.fn<Server['change']>(async (_, body) => {
      if (body.marker !== entry!.marker) throw refused('changed')
      return write(body)
    }),
    read: vi.fn<Server['read']>(async () => structuredClone(entry!)),
  }
  const byId = (values: object) => Object.fromEntries(Object.entries(values).map(([key, each]) => [`${key}-id`, each]))
  if (start) write({ values: byId(start), extra: [] })
  return {
    server,
    entry: () => entry!,
    /** Someone else changes something. */
    other(values: object, extra: object[] = []) {
      by = 'Jo'
      write({ values: byId(values), extra })
      by = 'me'
    },
  }
}

const open = (from: ReturnType<typeof pretend>, start = {}) =>
  createSaver({
    entry: from.entry() && structuredClone(from.entry()),
    start,
    title: 'name-id',
    server: from.server,
    partsOf: entry => partsOf(entry, fields),
  })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000)

test('saves shortly after typing stops, and now and then while it goes on', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  for (let i = 1; i <= 8; i++) {
    saver.change('size-id', i)
    await wait(1.5)
  }
  expect(from.server.change).toHaveBeenCalledTimes(1)
  expect(isSaved(saver.state())).toBe(false)
  await wait(2)
  expect(from.server.change).toHaveBeenCalledTimes(2)
  expect(from.entry().values).toEqual({ name: 'A', size: 8 })
  expect(isSaved(saver.state())).toBe(true)
  // Only what changed is sent, and nothing when it means the same.
  expect(from.server.change.mock.lastCall![1]).toMatchObject({ values: { 'size-id': 8 }, extra: [] })
  saver.change('name-id', 'A ')
  saver.change('story-id', '')
  await wait(60)
  expect(from.server.change).toHaveBeenCalledTimes(2)
})

test('something new is saved once it has a title, and only added once', async () => {
  const from = pretend()
  const saver = open(from, { 'size-id': 3 })
  saver.change('story-id', 'Once')
  await wait(60)
  expect(from.server.add).not.toHaveBeenCalled()
  saver.change('name-id', 'A')
  // What it starts with is left to the server, unless it was cleared.
  saver.change('size-id', null)
  await wait(2)
  expect(from.server.add.mock.lastCall![0].values).toEqual({ 'story-id': 'Once', 'name-id': 'A', 'size-id': null })
  saver.change('name-id', 'B')
  await wait(2)
  expect(from.server.add).toHaveBeenCalledTimes(1)
  expect(from.entry().values).toEqual({ name: 'B', story: 'Once' })
})

test('what is typed during a save is saved after it, even when that takes it back', async () => {
  const from = pretend({ name: 'A', story: 'before' })
  const saver = open(from)
  from.server.change.mockImplementationOnce(async (_, body) => {
    await new Promise(done => setTimeout(done, 1000))
    from.other({ story: body.values['story-id'] })
    return structuredClone(from.entry())
  })
  saver.change('story-id', 'after')
  await wait(2.5)
  expect(saver.state().doing).toBe('saving')
  saver.change('story-id', 'before')
  await wait(1)
  expect(from.entry().values.story).toBe('after')
  expect(saver.state().draft.mine).toEqual({ 'story-id': 'before' })
  await wait(5)
  expect(from.entry().values.story).toBe('before')
})

test('keeps trying when the server is away, and loses nothing', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  const away = new TypeError('Failed to fetch')
  from.server.change
    .mockRejectedValueOnce(away)
    .mockRejectedValueOnce(refused('unexpected'))
    .mockRejectedValueOnce(away)
  saver.change('story-id', 'x')
  await wait(2)
  expect(saver.state().doing).toBe('retrying')
  await wait(2)
  saver.change('size-id', 2)
  await wait(2)
  expect(saver.state().doing).toBe('retrying')
  expect(isSaved(saver.state())).toBe(false)
  await wait(10)
  expect(from.entry().values).toEqual({ name: 'A', story: 'x', size: 2 })
  expect(saver.state()).toMatchObject({ doing: 'nothing', error: undefined })
})

test('when only the answer got lost, nothing is added twice or taken for a change by someone else', async () => {
  const from = pretend()
  const saver = open(from)
  const { add, change } = {
    add: from.server.add.getMockImplementation()!,
    change: from.server.change.getMockImplementation()!,
  }
  from.server.add.mockImplementationOnce(async body => {
    await add(body)
    throw new TypeError('Failed to fetch')
  })
  saver.change('name-id', 'A')
  await wait(2)
  saver.change('name-id', 'AB')
  await wait(20)
  expect(from.server.add.mock.calls.map(([body]) => body.once)).toEqual(
    Array(2).fill(from.server.add.mock.lastCall![0].once),
  )
  expect(from.entry().values).toEqual({ name: 'AB' })

  from.server.change.mockImplementationOnce(async (id, body) => {
    await change(id, body)
    throw new TypeError('Failed to fetch')
  })
  saver.change('story-id', 'x')
  await wait(20)
  expect(saver.state().draft).toMatchObject({ mine: {}, clashes: {} })
  expect(from.entry().values).toEqual({ name: 'AB', story: 'x' })
})

test('what was refused stays on screen, while everything else is saved', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  saver.change('size-id', 'bad')
  saver.change('story-id', 'x')
  await wait(2)
  expect(from.entry().values).toEqual({ name: 'A', story: 'x' })
  expect(saver.state().draft.mine).toEqual({ 'size-id': 'bad' })
  expect(saver.state().draft.refused['size-id']!.problem.code).toBe('invalid_value')
  const calls = from.server.change.mock.calls.length
  await wait(60)
  expect(from.server.change).toHaveBeenCalledTimes(calls)
  saver.change('size-id', 5)
  expect(saver.state().draft.refused).toEqual({})
  await wait(2)
  expect(from.entry().values.size).toBe(5)
  expect(isSaved(saver.state())).toBe(true)
})

test('stops when it may not save, and says why', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  from.server.change.mockRejectedValueOnce(refused('in_trash'))
  saver.change('story-id', 'x')
  await wait(60)
  expect(from.server.change).toHaveBeenCalledTimes(1)
  expect(saver.state().error).toEqual(refused('in_trash'))
  expect(saver.state().draft.mine).toEqual({ 'story-id': 'x' })
  from.server.read.mockRejectedValueOnce(refused('not_found'))
  await saver.refresh()
  expect(saver.state().error).toEqual(refused('not_found'))
})

test('brings in what someone else changed, and asks only where both changed the same', async () => {
  const from = pretend({ name: 'A', size: 1, story: 'one' })
  const saver = open(from)
  from.other({ name: 'Theirs', size: 2, story: 'theirs' })
  saver.change('size-id', 2)
  saver.change('story-id', 'mine')
  await wait(2)
  expect(saver.state().draft.base['name-id']).toBe('Theirs')
  expect(saver.state().draft.mine).toEqual({ 'story-id': 'mine' })
  expect(saver.state().draft.clashes).toEqual({ 'story-id': { theirs: 'theirs', by: 'Jo' } })
  expect(from.entry().values.story).toBe('theirs')

  // Everything else goes on being saved. Waiting longer changes nothing, until someone decides.
  saver.change('name-id', 'B')
  saver.change('story-id', 'mine too')
  await wait(60)
  expect(from.entry().values).toEqual({ name: 'B', size: 2, story: 'theirs' })
  from.other({ story: 'theirs again' })
  await saver.refresh()
  expect(saver.state().draft.clashes['story-id']!.theirs).toBe('theirs again')
  from.other({ size: 9 })
  await saver.refresh()
  expect(saver.state().draft.clashes['story-id']!.theirs).toBe('theirs again')
  saver.decide('story-id', 'mine')
  await wait(2)
  expect(from.entry().values).toEqual({ name: 'B', size: 9, story: 'mine too' })

  saver.change('story-id', 'mine')
  from.other({ story: 'theirs' })
  await saver.refresh()
  saver.decide('story-id', 'theirs')
  await wait(60)
  expect(from.entry().values.story).toBe('theirs')
  expect(isSaved(saver.state())).toBe(true)
})

test('what is given up for what someone else wrote goes into the history, once', async () => {
  const from = pretend({ name: 'A', story: 'one', size: 1 })
  const part = `extra.${newId()}`
  from.other({}, [{ id: part.slice(6), name: 'Mood', kind: 'text', value: 'calm' }])
  const saver = open(from)
  from.other({ story: 'theirs', size: 2 }, [{ id: part.slice(6), name: 'Mood', kind: 'text', value: 'theirs' }])
  saver.change('story-id', 'mine')
  saver.change('size-id', null)
  saver.change(part, { name: 'Mood', kind: 'text', value: 'wild' })
  await wait(2)
  expect(Object.keys(saver.state().draft.clashes).sort()).toEqual([part, 'size-id', 'story-id'].sort())

  // The answer to the first try gets lost, so the same is sent again with the same ID.
  const answer = from.server.change.getMockImplementation()!
  from.server.change.mockClear()
  from.server.change.mockImplementationOnce(async (id, body) => {
    await answer(id, body)
    throw new TypeError('Failed to fetch')
  })
  for (const each of ['story-id', 'size-id', part]) saver.decide(each, 'theirs')
  expect(saver.state().draft.mine).toEqual({})
  expect(isSaved(saver.state())).toBe(false)
  await wait(60)
  const sent = from.server.change.mock.calls.map(([, body]) => body)
  expect(sent[0]).toMatchObject({ values: {}, extra: [] })
  // Emptying something leaves nothing to keep.
  expect(sent[0]!.asides).toEqual([
    { id: expect.any(String), values: { 'story-id': 'mine' }, extra: [] },
    {
      id: expect.any(String),
      values: {},
      extra: [{ id: part.slice(6), name: 'Mood', kind: 'text', running: false, value: 'wild' }],
    },
  ])
  expect(sent.length).toBeGreaterThan(1)
  for (const each of sent) expect(each.asides).toEqual(sent[0]!.asides)
  expect(from.entry().values).toEqual({ name: 'A', story: 'theirs', size: 2 })
  expect(isSaved(saver.state())).toBe(true)

  // Someone changes something else before it was sent.
  saver.change('story-id', 'mine too')
  from.other({ story: 'theirs too' })
  await saver.refresh()
  saver.decide('story-id', 'theirs')
  from.other({ size: 3 })
  await wait(2)
  // The first try is too late, and the second has it as well.
  const again = from.server.change.mock.calls.slice(sent.length).map(([, body]) => body.asides)
  expect(again).toMatchObject(Array(2).fill([{ values: { 'story-id': 'mine too' } }]))

  // Nothing is sent again later, and what is kept over theirs isn't given up.
  saver.change('story-id', 'mine again')
  from.other({ story: 'theirs again' })
  await saver.refresh()
  saver.decide('story-id', 'mine')
  await wait(2)
  expect(from.server.change.mock.lastCall![1]).not.toHaveProperty('asides')
  expect(from.entry().values.story).toBe('mine again')
})

test('fields of its own are saved one by one, once they have a name', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  const [a, b] = [`extra.${newId()}`, `extra.${newId()}`]
  saver.change(a, { name: '', kind: 'number', value: 3 })
  saver.change(b, { name: 'Color', kind: 'text' })
  await wait(2)
  expect(from.entry().extra).toMatchObject([{ id: b.slice(6), name: 'Color', kind: 'text', value: null }])
  expect(isSaved(saver.state())).toBe(false)
  saver.change(a, { name: 'taken', kind: 'number', value: 3 })
  saver.change(b, { name: 'Color', kind: 'text', value: 'red' })
  await wait(2)
  expect(saver.state().draft.refused[a]!.problem.field).toBe('extra.0.name')
  expect(from.entry().extra).toMatchObject([{ value: 'red' }])
  saver.change(a, undefined)
  // Someone else changes the one that I remove.
  from.other({}, [{ id: b.slice(6), name: 'Color', kind: 'text', value: 'blue' }])
  saver.change(b, undefined)
  await wait(2)
  expect(from.entry().extra).toMatchObject([{ value: 'blue' }])
  expect(extrasOf(saver.state().draft)).toEqual([[b, undefined]])
  saver.decide(b, 'mine')
  await wait(2)
  expect(from.entry().extra).toEqual([])
  expect(extrasOf(saver.state().draft)).toEqual([])
  expect(isSaved(saver.state())).toBe(true)
})

test('a running field is only added to, never saved by itself', async () => {
  const from = pretend({ name: 'A', size: 1 })
  const entry = { ...structuredClone(from.entry()), extra: [{ id: 'x', name: 'Mood', kind: 'text', value: 'calm' }] }
  const running = fields.map(each => (each.key === 'size' ? { ...each, running: true } : each))
  expect(partsOf(entry as Entry, running)).toEqual({
    key: 'key',
    'name-id': 'A',
    'extra.x': { name: 'Mood', kind: 'text', value: 'calm' },
  })
  const last = { at: '2026-12-15', by: { id: 'me', name: 'me' }, count: 2 }
  const runs = { ...entry, extra: [{ ...entry.extra[0], running: true, last }] }
  expect(partsOf(runs as Entry, running)['extra.x']).toEqual({ name: 'Mood', kind: 'text', running: true })

  // One that starts to run takes its value along. From then on only its name can change here.
  const saver = open(from)
  const part = `extra.${newId()}`
  const sent = () => from.server.change.mock.lastCall![1].extra
  saver.change(part, { name: 'Mood', kind: 'text', value: 'calm', running: true })
  await wait(2)
  expect(sent()).toEqual([{ id: part.slice(6), name: 'Mood', kind: 'text', running: true, value: 'calm' }])
  expect(isSaved(saver.state())).toBe(true)
  saver.change(part, { name: 'Temper', kind: 'text', running: true })
  await wait(2)
  expect(sent()).toEqual([{ id: part.slice(6), name: 'Temper', kind: 'text', running: true }])
  // And one that stops keeps the value it had last.
  saver.change(part, { name: 'Temper', kind: 'text', value: 'wild' })
  await wait(2)
  expect(sent()).toEqual([{ id: part.slice(6), name: 'Temper', kind: 'text', running: false, value: 'wild' }])
})

test('what was added to the log shows up without touching what is being written', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  from.server.change.mockRejectedValue(new TypeError('Failed to fetch'))
  saver.change('story-id', 'mine')
  const last = { size: { at: '2026-12-15', by: { id: 'me', name: 'me' }, count: 1 } }
  from.server.read.mockResolvedValueOnce({ ...structuredClone(from.entry()), last })
  await saver.refresh()
  expect(saver.state().entry!.last).toEqual(last)
  expect(saver.state().draft).toMatchObject({ mine: { 'story-id': 'mine' }, clashes: {} })
  saver.stop()
})

test('finishing saves at once and says whether everything arrived', async () => {
  const from = pretend({ name: 'A' })
  const saver = open(from)
  saver.change('story-id', 'x')
  expect(await saver.finish()).toBe(true)
  expect(from.entry().values.story).toBe('x')
  from.server.change.mockRejectedValue(new TypeError('Failed to fetch'))
  saver.change('story-id', 'y')
  expect(await saver.finish()).toBe(false)
  saver.change('size-id', 'bad')
  expect(await saver.finish()).toBe(false)
})

test('IDs made in the browser have the usual form', () => {
  expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(newId()).not.toBe(newId())
})

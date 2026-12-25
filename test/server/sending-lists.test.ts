// Lists of a type that sends: each entry with its grid, and filtered, sorted and grouped by a cell of it.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { Entry, ListedEntry } from '../../src/shared/entries.ts'
import { labelOf, today, untouched } from '../../src/shared/sending.ts'
import {
  cellPart,
  cellStates,
  emptyShape,
  type Group,
  type Shape,
  type Test,
  type View,
} from '../../src/shared/views.ts'
import { changeChannel, changeType, makeChannel } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { setUp } from './sends-tools.ts'

const zone = 'Europe/Paris'
const dayFrom = (days: number) =>
  new Date(Date.parse(`${today(zone)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const hoursFrom = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
/** Earlier today in Paris: an hour ago, or just after midnight, when an hour ago was still yesterday, now. */
const earlierToday = () => {
  const hourAgo = new Date(Date.now() - 3_600_000)
  return (today(zone, hourAgo) === today(zone) ? hourAgo : new Date()).toISOString()
}

async function world(db: Database) {
  const world = await setUp(db)
  const { owner, article } = world
  const list = async (shape: Partial<Shape>, language?: string) => {
    const query = encodeURIComponent(JSON.stringify({ ...emptyShape, ...shape }))
    const answer = await owner.ask(
      'GET',
      `/entries?type=${article.id}&shape=${query}${language ? `&language=${language}` : ''}`,
    )
    if (answer.status !== 200) throw new Error(`Refused: ${answer.status} ${answer.codes}`)
    return answer.json as { items: ListedEntry[]; groups: Group[] }
  }
  const ids = async (shape: Partial<Shape>) => (await list(shape)).items.map(each => each.id).sort()
  const where = (channel: string, language: string, is: Test, value?: unknown): Partial<Shape> => ({
    conditions: [{ field: cellPart(channel, language), is, ...(value === undefined ? {} : { value }) }],
  })
  return { ...world, list, ids, where }
}

/** Entries whose cells say every thing a cell can say, in English on the blog, and some in French. */
async function everyState(w: Awaited<ReturnType<typeof world>>) {
  const { owner, make, write, blog, plan, mark } = w
  const add = (name: string) => make({ name, code: 'C' })
  const planned = async (name: string, body: object) => {
    const entry = await add(name)
    await plan(owner, entry.id, 'en', blog.id, body)
    return entry
  }
  const plain = await add('Plain')
  const french = await planned('Tomorrow', { planned: dayFrom(1) })
  await write(french.id, { name: 'Demain', code: 'CF' }, 'fr')
  await planned('Yesterday', { planned: dayFrom(-1) })
  await planned('Today', { planned: dayFrom(0) })
  await planned('Hour ago', { planned: hoursFrom(-1) })
  await planned('Later', { planned: hoursFrom(30) })
  const held = await planned('Held', { planned: dayFrom(-1) })
  await plan(owner, held.id, 'en', blog.id, { hold: true })
  await planned('Not going', { going: false })
  const gone = await add('Sent, not going')
  await mark(gone.id, 'en', blog.id)
  await plan(owner, gone.id, 'en', blog.id, { going: false })
  const sent = await add('Sent')
  await mark(sent.id, 'en', blog.id)
  const changed = await add('Changed')
  await mark(changed.id, 'en', blog.id)
  await write(changed.id, { name: 'Changed again' })
  const own = await add('Own text')
  await plan(owner, own.id, 'fr', blog.id, { text: 'Bonjour' })
  return { plain, french, own }
}

onBothEngines('a list of a type that sends', db => {
  test('has the grid of each entry, as the entry has it', async () => {
    const w = await world(db())
    await everyState(w)
    const { items } = await w.list({})
    for (const item of items) expect([item.title, item.grid]).toEqual([item.title, await w.gridOf(w.owner, item.id)])
  })

  test('says of each cell what its grid says, for every state, in each language', async () => {
    const w = await world(db())
    await everyState(w)
    const { items } = await w.list({})
    const translated = new Map<string, string[]>()
    for (const { id } of items)
      translated.set(id, ((await w.owner.ask('GET', `/entries/${id}`)).json as Entry).translated ?? [])
    expect(items.map(each => each.translated ?? [])).toEqual(items.map(each => translated.get(each.id)))
    const said = (item: ListedEntry, channel: string, code: string) => {
      if (!item.grid!.channels.includes(channel)) return null
      const release =
        item.grid!.releases.find(each => each.channel === channel && each.language === code) ?? untouched(code, channel)
      return labelOf(release, { written: code === 'en' || translated.get(item.id)!.includes(code), zone }).is
    }
    const seen = new Set<string>()
    for (const code of ['en', 'fr'])
      for (const channel of [w.blog.id, w.social.id])
        for (const state of cellStates) {
          const fits = items.filter(each => said(each, channel, code) === state).map(each => each.id)
          if (fits.length) seen.add(state)
          expect([code, channel, state, await w.ids(w.where(channel, code, 'any_of', [state]))]).toEqual([
            code,
            channel,
            state,
            fits.sort(),
          ])
          const others = items.filter(each => said(each, channel, code) !== state).map(each => each.id)
          expect(await w.ids(w.where(channel, code, 'none_of', [state]))).toEqual(others.sort())
        }
    // Every state was there to compare.
    expect([...seen].sort()).toEqual([...cellStates].sort())
  })

  test('is grouped by what a cell says, in the order of the grid, and counts each group', async () => {
    const w = await world(db())
    await everyState(w)
    const field = cellPart(w.blog.id, 'en')
    const { items, groups } = await w.list({ group: { field } })
    expect(groups.map(each => each.value)).toEqual(['due', 'planned', 'changed', 'sent', 'to_do', 'not_going'])
    expect(groups.map(each => each.entries)).toEqual([3, 3, 1, 2, 2, 1])
    expect(items.map(each => each.group)).toEqual(groups.flatMap(each => Array(each.entries).fill(each.value)))
  })

  test('is sorted by when a cell is planned, a day before the times of that day, and nothing planned last', async () => {
    const { owner, make, blog, plan, list } = await world(db())
    const at = (name: string, planned: string) =>
      make({ name, code: 'C' }).then(entry => plan(owner, entry.id, 'en', blog.id, { planned }))
    await at('Next week', dayFrom(7))
    await at('Day', dayFrom(2))
    await at('Morning', `${dayFrom(2)}T08:00:00+01:00`)
    await at('Evening', `${dayFrom(2)}T19:00:00+01:00`)
    await at('Yesterday', dayFrom(-1))
    await make({ name: 'None', code: 'C' })
    const field = cellPart(blog.id, 'en')
    const up = await list({ sort: [{ field }] })
    expect(up.items.map(each => each.title)).toEqual(['Yesterday', 'Day', 'Morning', 'Evening', 'Next week', 'None'])
    const down = await list({ sort: [{ field, down: true }] })
    expect(down.items.map(each => each.title)).toEqual(['Next week', 'Evening', 'Morning', 'Day', 'Yesterday', 'None'])
  })

  test('finds what is planned on one channel in one language in the next days, and keeps it as a view', async () => {
    const w = await world(db())
    const { owner, make, write, blog, social, plan, article, ids, where } = w
    const add = async (name: string) => {
      const entry = await make({ name, code: 'C' })
      await write(entry.id, { name: `${name} FR`, code: 'CF' }, 'fr')
      return entry
    }
    const [soon, today, later, english, elsewhere, past] = [
      await add('Soon'),
      await add('Today'),
      await add('Later'),
      await add('English'),
      await add('Elsewhere'),
      await add('Past'),
    ]
    await plan(owner, soon.id, 'fr', social.id, { planned: dayFrom(5) })
    await plan(owner, today.id, 'fr', social.id, { planned: earlierToday() })
    await plan(owner, later.id, 'fr', social.id, { planned: dayFrom(10) })
    await plan(owner, english.id, 'en', social.id, { planned: dayFrom(2) })
    await plan(owner, elsewhere.id, 'fr', blog.id, { planned: dayFrom(2) })
    await plan(owner, past.id, 'fr', social.id, { planned: dayFrom(-3) })
    const shape = { ...emptyShape, ...where(social.id, 'fr', 'next_days', 7) }
    expect(await ids(shape)).toEqual([soon.id, today.id].sort())
    expect(await ids(where(social.id, 'fr', 'last_days', 7))).toEqual([today.id, past.id].sort())
    expect(await ids(where(social.id, 'fr', 'on', dayFrom(5)))).toEqual([soon.id])
    expect(await ids(where(social.id, 'fr', 'between', [dayFrom(-3), dayFrom(5)]))).toEqual(
      [soon.id, today.id, past.id].sort(),
    )
    expect(await ids(where(social.id, 'fr', 'empty'))).toEqual([english.id, elsewhere.id].sort())
    expect(await ids(where(social.id, 'fr', 'not_empty'))).toEqual([soon.id, today.id, later.id, past.id].sort())

    const made = await owner.ask('POST', '/views', { type: article.id, name: 'This week on Social, in French', shape })
    expect(made.status).toBe(201)
    const views = (await owner.ask('GET', `/views?type=${article.id}`)).json.items as View[]
    const view = views.find(each => each.id === (made.json as View).id)!
    expect(view.shape).toEqual(shape)
    expect(await ids(view.shape)).toEqual([soon.id, today.id].sort())
  })

  test('leaves out entries whose grid does not have the channel, unless they have something for it', async () => {
    const w = await world(db())
    const { owner, make, article, blog, social, plan, ids, where } = w
    const old = await make({ name: 'Old', code: 'C' })
    const planned = await make({ name: 'Planned', code: 'C' })
    const print = await makeChannel(owner, { name: 'Print' })
    await new Promise(resolve => setTimeout(resolve, 5))
    await changeType(owner, article.id, { channels: [{ id: blog.id }, { id: social.id }, { id: print.id }] })
    await new Promise(resolve => setTimeout(resolve, 5))
    const fresh = await make({ name: 'Fresh', code: 'C' })
    await plan(owner, planned.id, 'en', print.id, { planned: dayFrom(3) })
    expect(await ids(where(print.id, 'en', 'any_of', ['to_do']))).toEqual([fresh.id])
    expect(await ids(where(print.id, 'en', 'any_of', ['planned']))).toEqual([planned.id])
    expect(await ids(where(print.id, 'en', 'none_of', ['to_do']))).toEqual([old.id, planned.id].sort())
    const { groups } = await w.list({ group: { field: cellPart(print.id, 'en') } })
    expect(groups).toEqual([
      { value: 'planned', entries: 1 },
      { value: 'to_do', entries: 1 },
      { value: null, entries: 1 },
    ])
  })

  test('refuses a channel that is unknown, removed or not of a type that sends, and a language it does not take', async () => {
    const w = await world(db())
    const { owner, blog, social, article, list } = w
    const french = await makeChannel(owner, { name: 'French only', languages: ['fr'] })
    await changeType(owner, article.id, { channels: [{ id: blog.id }, { id: social.id }, { id: french.id }] })
    const codes = async (field: string) =>
      (
        await owner.ask(
          'GET',
          `/entries?type=${article.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, conditions: [{ field, is: 'any_of', value: ['due'] }] }))}`,
        )
      ).codes
    const unknown = ['unknown_name conditions.0.field']
    expect(await codes(cellPart('nothing', 'en'))).toEqual(unknown)
    expect(await codes(cellPart(blog.id, 'de'))).toEqual(unknown)
    expect(await codes(cellPart(french.id, 'en'))).toEqual(unknown)
    expect((await list(w.where(french.id, 'fr', 'any_of', ['to_do']))).items).toEqual([])
    expect(await codes(`channel:${blog.id}`)).toEqual(['unknown_name conditions.0.field'])
    await changeChannel(owner, social.id, { removed: true })
    expect(await codes(cellPart(social.id, 'en'))).toEqual(unknown)
    await changeType(owner, article.id, { sending: false })
    expect(await codes(cellPart(blog.id, 'en'))).toEqual(unknown)
    expect((await list({})).items.every(each => each.grid === undefined)).toBe(true)
  })

  test('counts text that an entry has in a field of its own as written in that language', async () => {
    const w = await world(db())
    const extra = [{ name: 'Motto', kind: 'text', value: 'Hi' }]
    const values = { name: 'Own', code: 'C' }
    const made = await w.owner.ask('POST', '/entries', { type: w.article.id, values, extra })
    expect([made.status, made.codes]).toEqual([201, []])
    const { marker } = (await w.owner.ask('GET', `/entries/${made.json.id}?language=fr`)).json as Entry
    const motto = { id: (made.json as Entry).extra[0]!.id, value: 'Salut' }
    const saved = await w.owner.ask('PATCH', `/entries/${made.json.id}?language=fr`, { marker, extra: [motto] })
    expect([saved.status, saved.codes]).toEqual([200, []])
    const plain = await w.make({ name: 'Plain', code: 'C' })
    expect(await w.ids(w.where(w.blog.id, 'fr', 'any_of', ['to_do']))).toEqual([made.json.id])
    expect(await w.ids(w.where(w.blog.id, 'fr', 'any_of', ['no_text']))).toEqual([plain.id])
    const { items } = await w.list({})
    expect(items.find(each => each.id === made.json.id)!.translated).toEqual(['fr'])
    expect(items.find(each => each.id === plain.id)!.translated).toEqual([])
  })

  test('refuses a state that a cell cannot have', async () => {
    const w = await world(db())
    const answer = await w.owner.ask(
      'GET',
      `/entries?type=${w.article.id}&shape=${encodeURIComponent(JSON.stringify({ ...emptyShape, ...w.where(w.blog.id, 'en', 'any_of', ['soon']) }))}`,
    )
    expect(answer.codes).toEqual(['invalid_value conditions.0.value'])
  })
})

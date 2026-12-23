// Doing the same to several entries at once. Each is saved on its own, so one that can't change doesn't
// hold back the others, and the answer says which ones didn't and why.

import { can } from '../../shared/access.ts'
import type { Outcome, SentOutcome } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { same } from '../../shared/same.ts'
import { canPlan, takes } from '../../shared/sending.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { recordAll } from '../data/activity.ts'
import { save } from '../data/database.ts'
import * as stored from '../data/sending.ts'
import { listTypes } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { type Asked, type ChangeInput, changeOne } from './entries.ts'
import { gridFrom, keyOf, mayNotPlan, planOf, rowsOf } from './sending.ts'
import { markSent, removeSend, type SendInput } from './sends.ts'
import { restore, trash } from './trash.ts'

/** The entries someone chose, as they saw them. */
export type Chosen = { id: string; marker: string }[]

async function eachOf<T>(items: T[], idOf: (item: T) => string, work: (item: T) => Promise<unknown>) {
  const outcome: Outcome = { done: [], failed: [] }
  for (const item of items) {
    try {
      await work(item)
      outcome.done.push(idOf(item))
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      outcome.failed.push({ id: idOf(item), problems: error.problems })
    }
  }
  return settled(outcome)
}

/** When none could change, all for the same reason, that is the answer, as it would be for one alone. */
function settled(outcome: Outcome) {
  const [first, ...rest] = outcome.failed
  if (!outcome.done.length && first && rest.every(each => same(each.problems, first.problems)))
    throw new Refused(...(first.problems as [Problem]))
  return outcome
}

export const changeSeveral = (
  { db }: Tools,
  person: Person,
  { entries, ...change }: Omit<ChangeInput, 'marker' | 'asides' | 'extra' | 'key'> & { entries: Chosen },
) =>
  eachOf(
    entries,
    each => each.id,
    ({ id, marker }) => save(db, db => changeOne(db, person, id, { ...change, marker, extra: [] })),
  )

export const trashSeveral = (
  tools: Tools,
  person: Person,
  { entries, language }: { entries: Chosen; language?: Asked },
) =>
  eachOf(
    entries,
    each => each.id,
    ({ id, marker }) => trash(tools, person, id, { marker, language }),
  )

export const restoreSeveral = (
  tools: Tools,
  person: Person,
  { entries, language }: { entries: { id: string; marker?: string | undefined }[]; language?: Asked },
) =>
  eachOf(
    entries,
    each => each.id,
    ({ id, marker }) => restore(tools, person, id, { marker, language }),
  )

/** One cell of each entry, all in the same language and channel. Says which sends it recorded, to take them back. */
export async function markSeveralSent(
  tools: Tools,
  person: Person,
  {
    cells,
    language,
    channel,
    ...input
  }: Omit<SendInput, 'marker' | 'link'> & {
    language: string
    channel: string
    cells: { entry: string; marker: number }[]
  },
): Promise<SentOutcome> {
  const sends: SentOutcome['sends'] = []
  const outcome = await eachOf(
    cells,
    each => each.entry,
    async ({ entry, marker }) => {
      const { id, missing } = await markSent(tools, person, entry, language, channel, { ...input, marker })
      sends.push({ id, entry, missing })
    },
  )
  return { ...outcome, sends }
}

/** Takes back sends that were a mistake, each as it would be alone. */
export const removeSeveralSends = (tools: Tools, person: Person, { sends }: { sends: string[] }) =>
  eachOf(
    sends,
    id => id,
    id => removeSend(tools, person, id),
  )

const changed = () => new Refused({ code: 'changed', message: 'Someone else has just changed this. Look again first.' })

/**
 * Plans the same cell of several entries for one day or moment, in one save and as many queries for many
 * as for one. A cell that changed since, or isn't going, stays as it was.
 */
export function planSeveral(
  { db }: Tools,
  person: Person,
  input: { language: string; channel: string; planned: string | null; cells: { entry: string; marker: number }[] },
) {
  const { language, channel, cells } = input
  const brand = person.brand.id
  if (!can(person.access, 'send')) throw mayNotPlan()
  return save(db, async db => {
    const planned = planOf(input.planned, person.brand.timeZone)
    const types = await listTypes(db, brand)
    const channels = await stored.listChannels(db, brand)
    const where = channels.find(each => each.id === channel)
    const entries = new Map(
      (
        await stored.gridEntries(
          db,
          brand,
          cells.map(each => each.entry),
        )
      ).map(each => [each.id, each]),
    )
    const releases = await stored.releasesOf(db, [...entries.keys()])
    const outcome: Outcome = { done: [], failed: [] }
    const asked: (stored.ToPlan & { type: string })[] = []
    for (const { entry: id, marker } of cells) {
      try {
        const entry = entries.get(id)
        const type = types.find(each => each.id === entry?.type_id)
        const level = type ? levelFor(person, type.id) : 'none'
        // As for one entry: hidden, missing and not sending all look the same.
        if (!entry || !type || level === 'none' || (entry.trashed_at && level !== 'edit') || !type.sending)
          throw notFound()
        if (!canPlan(person.access, level)) throw mayNotPlan()
        if (entry.trashed_at)
          throw new Refused({ code: 'in_trash', message: 'This is in the trash. Restore it first.' })
        const rows = rowsOf(person, type)
        const grid = gridFrom(type, rows, channels, entry.created_at, releases.get(id) ?? [])
        if (!where || !grid.channels.includes(channel) || !rows.includes(language) || !takes(where, language))
          throw notFound()
        const now = grid.releases.find(each => each.language === language && each.channel === channel)
        if ((now?.marker ?? 0) !== marker) throw changed()
        if (now?.going === false)
          throw new Refused({ code: 'invalid_value', field: 'going', message: "This isn't going there." })
        asked.push({ entry: id, language: keyOf(type, language), channel, marker, type: type.id })
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        outcome.failed.push({ id, problems: error.problems })
      }
    }
    const done = new Set(await stored.planReleases(db, brand, asked, planned, person.id))
    for (const { entry } of asked)
      if (done.has(entry)) outcome.done.push(entry)
      else outcome.failed.push({ id: entry, problems: changed().problems })
    await recordAll(
      db,
      asked
        .filter(each => done.has(each.entry))
        .map(({ entry, type }) => ({
          action: 'release_changed' as const,
          brand,
          user: person.id,
          subject: entry,
          details: { type, cells: [{ language, channel }] },
        })),
    )
    return settled(outcome)
  })
}

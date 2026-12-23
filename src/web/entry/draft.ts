// An entry while someone is writing it: what the server has, what they changed, and where the two disagree.

import type { Entry, ExtraField } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { Field } from '../../shared/types.ts'
import { newId } from './id.ts'

export { newId }

/**
 * Everything about an entry that changes by itself: its fields by their ID, the fields that only
 * it has as "extra.<ID>", and "key".
 */
export type Parts = Record<string, unknown>
export type ExtraPart = Omit<ExtraField, 'id' | 'last'>

export interface Draft {
  /** What the server last said. */
  base: Parts
  /** What was changed here since. */
  mine: Parts
  /** What the server didn't accept. It stays on screen, and isn't sent again until it changes. */
  refused: Record<string, { value: unknown; problem: Problem }>
  /** What someone else changed at the same time. Neither side is dropped without asking. */
  clashes: Record<string, { theirs: unknown; by: string }>
  /** What was written here and given up for someone else's. It still has to go into the history. */
  asides: { id: string; parts: Parts }[]
}

export const draftFrom = (base: Parts): Draft => ({ base, mine: {}, refused: {}, clashes: {}, asides: [] })

/** Leaves out the values of running fields. They are added to the log, and never saved by themselves. */
export function partsOf(entry: Entry, fields: Field[]): Parts {
  const parts: Parts = { key: entry.key }
  for (const { id, key, running } of fields)
    if (!running && entry.values[key] !== undefined) parts[id] = entry.values[key]
  for (const { id, last: _, value, ...extra } of entry.extra)
    parts[`extra.${id}`] = extra.running || value === undefined ? extra : { ...extra, value }
  return parts
}

const plainForm = (value: unknown): unknown => {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map(plainForm)
  if (typeof value !== 'object' || value === null) return value
  return Object.entries(value)
    .filter(([, each]) => !isEmpty(each))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, each]) => [name, plainForm(each)])
}
const comparable = (value: unknown) => {
  const plain = plainForm(value)
  return isEmpty(plain) ? '' : JSON.stringify(plain)
}
/** Whether two values mean the same. Empty is empty, however it is written. */
export const same = (a: unknown, b: unknown) => comparable(a) === comparable(b)

const only = <T>(record: Record<string, T>, keep: (part: string, value: T) => boolean) =>
  Object.fromEntries(Object.entries(record).filter(([part, value]) => keep(part, value)))

export const current = ({ mine, base }: Draft, part: string) => (part in mine ? mine[part] : base[part])

export const extrasOf = (draft: Draft) =>
  [...new Set([...Object.keys(draft.base), ...Object.keys(draft.mine)])]
    .filter(part => part.startsWith('extra.'))
    .map(part => [part, current(draft, part) as ExtraPart | undefined] as const)
    // One that was removed here, while someone else changed it, still has to be decided about.
    .filter(([part, value]) => value || part in draft.clashes)

export const change = (draft: Draft, part: string, value: unknown): Draft => ({
  ...draft,
  mine: { ...draft.mine, [part]: value },
  refused: only(draft.refused, each => each !== part),
})

/** The parts that the server doesn't have yet. */
export const unsaved = ({ mine, base }: Draft) => only(mine, (part, value) => !same(value, base[part]))

const isNameless = (part: string, value: unknown) =>
  part.startsWith('extra.') && value !== undefined && isEmpty((value as ExtraPart).name.trim())

interface Body {
  values: Parts
  extra: object[]
}
export interface Sending {
  body: Body & { key?: string; asides?: (Body & { id: string })[] }
  parts: Parts
}

/** Parts in the form the API expects. */
function bodyOf(parts: Parts): Body {
  const names = Object.keys(parts)
  const extra = names
    .filter(part => part.startsWith('extra.'))
    .map(part => {
      const id = part.slice('extra.'.length)
      const extra = parts[part] as ExtraPart | undefined
      if (!extra) return { id, remove: true }
      // Its translations are saved by writing in their language.
      const { value, running = false, translations: _, ...rest } = extra
      // One that was just turned into a running field can still have a value, which starts its log.
      return { id, ...rest, running, ...(running && isEmpty(value) ? {} : { value: value ?? null }) }
    })
  const values = Object.fromEntries(
    names.filter(part => part !== 'key' && !part.startsWith('extra.')).map(part => [part, parts[part] ?? null]),
  )
  return { values, extra }
}

/** What can be saved now. Parts that need a decision first stay behind. */
export function toSend(draft: Draft): Sending | undefined {
  const parts = only(
    unsaved(draft),
    (part, value) =>
      !(part in draft.clashes) &&
      !isNameless(part, value) &&
      !(part in draft.refused && same(draft.refused[part]!.value, value)),
  )
  const asides = draft.asides.map(({ id, parts }) => ({ id, ...bodyOf(parts) }))
  if (!Object.keys(parts).length && !asides.length) return undefined
  const key = 'key' in parts ? { key: String(parts.key ?? '') } : {}
  return { body: { ...bodyOf(parts), ...key, ...(asides.length ? { asides } : {}) }, parts }
}

/** After saving. Whatever was changed again in the meantime is still mine. */
export const accept = (draft: Draft, base: Parts, sent?: Sending): Draft => {
  const mine = only(
    draft.mine,
    (part, value) => !same(value, base[part]) && !(sent && part in sent.parts && same(value, sent.parts[part])),
  )
  const asides = draft.asides.filter(({ id }) => !sent?.body.asides?.some(each => each.id === id))
  return { ...draft, base, mine, refused: only(draft.refused, part => part in mine), asides }
}

/** Marks what was refused. Gives back the problems that aren't about any part that was sent. */
export function refuse(draft: Draft, sent: Sending, problems: Problem[]): { draft: Draft; rest: Problem[] } {
  const refused = { ...draft.refused }
  const rest = problems.filter(problem => {
    const [kind, name] = (problem.field ?? '').split('.') as [string, string?]
    const extras = Object.keys(sent.parts).filter(each => each.startsWith('extra.'))
    const part = kind === 'extra' ? extras[Number(name ?? Number.NaN)] : kind === 'values' ? name : kind
    if (!part || !(part in sent.parts)) return true
    refused[part] ??= { value: sent.parts[part], problem }
    return false
  })
  return { draft: { ...draft, refused }, rest }
}

/** Brings in what someone else changed. Only where both changed the same part is there something to decide. */
export function merge({ base, mine, refused, clashes, asides }: Draft, theirs: Parts, by: string): Draft {
  const left = only(mine, (part, value) => !same(value, theirs[part]))
  const now: Draft['clashes'] = {}
  for (const part of Object.keys(left))
    if (!same(theirs[part], base[part])) now[part] = { theirs: theirs[part], by }
    else if (clashes[part]) now[part] = clashes[part]
  return { base: theirs, mine: left, refused: only(refused, part => part in left), clashes: now, asides }
}

/** Ends a clash. Whichever isn't kept can still be found in the history. Theirs is there already. */
export const decide = (draft: Draft, part: string, whose: 'mine' | 'theirs'): Draft => ({
  ...draft,
  asides: whose === 'theirs' && isWorthKeeping(draft, part) ? [...draft.asides, asideOf(draft, part)] : draft.asides,
  mine: whose === 'mine' ? draft.mine : only(draft.mine, each => each !== part),
  refused: whose === 'mine' ? draft.refused : only(draft.refused, each => each !== part),
  clashes: only(draft.clashes, each => each !== part),
})

const asideOf = ({ mine }: Draft, part: string) => ({ id: newId(), parts: { [part]: mine[part] } })
const isWorthKeeping = ({ mine, clashes }: Draft, part: string) =>
  part in clashes && part !== 'key' && !isEmpty(mine[part]) && !isNameless(part, mine[part])

/** Made here, so that something new can go on changing while it is being saved. */

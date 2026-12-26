// Earlier versions of an entry: listing them, opening one, and bringing one back.

import type { Entry, Values } from '../../shared/entries.ts'
import { Refused } from '../../shared/errors.ts'
import { convert, isEmpty } from '../../shared/fields/index.ts'
import type { Change, History, Version, VersionItem } from '../../shared/history.ts'
import { plain } from '../../shared/keys.ts'
import { same } from '../../shared/same.ts'
import { entriesIn, filesIn as filesInText } from '../../shared/text/links.ts'
import { onlyWords } from '../../shared/text/unseen.ts'
import { type Field, type Kind, most } from '../../shared/types.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { type Database, save } from '../data/database.ts'
import { nameEntries, type StoredEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import {
  type Content,
  contentOf,
  type Revision,
  readConversions,
  readRevisions,
  type StoredConversion,
  trimRevisions,
} from '../data/history.ts'
import type { StoredType } from '../data/types.ts'
import { placeOf } from '../data/values.ts'
import type { JobKind } from '../jobs.ts'
import type { Tools } from '../tools.ts'
import { type Asked, linkValue, markerOf, oneEntry, openEntry, openToChange, partIn, saveChange } from './entries.ts'
import { checkValues, type ExtraInput, isIn } from './entry-check.ts'
import { filesFor } from './files.ts'

/** What an entry said, as its type would say it now. */
interface State extends Content {
  /** Fields with something that doesn't fit them any more, or that were running. */
  unfit: string[]
}

interface Step {
  revision: Revision
  now: State
  was: State | undefined
}

const isLong = (kind: Kind) => kind === 'long_text' || kind === 'rich_text'
const isPointer = (kind: Kind) => kind === 'link' || kind === 'file'

/**
 * Every version this person can see in a language, the newest first, each with what it said before and
 * after. What someone put aside was never part of the entry, so it is only for those who could still put
 * it there. In another language than the first, the type and the entry only have what that one has of its own.
 */
async function stepsOf(
  db: Database,
  person: Person,
  type: StoredType,
  entry: StoredEntry,
  language: string,
): Promise<Step[]> {
  const revisions = await readRevisions(db, entry.id, person.brand.versions, language)
  const read = reader(type, entry, await readConversions(db, type.id), person.brand.timeZone)
  let next: Content | undefined = contentOf(entry, type.fields)
  let readAt = new Date().toISOString()
  const steps: Step[] = []
  for (const revision of revisions) {
    if (!next) break
    const now = read(next, readAt)
    if (revision.kind === 'aside') {
      if (levelFor(person, type.id) !== 'edit') continue
      const mine = read(revision.before!, revision.since)
      steps.push({ revision, now: withAside(now, mine), was: now })
      continue
    }
    const was = revision.before
    steps.push({ revision, now, was: was && read(was, revision.since) })
    next = was
    readAt = revision.since
  }
  return steps
}

const withAside = (now: State, { values, extra }: State): State => ({
  values: { ...now.values, ...values },
  extra: [...now.extra.map(each => extra.find(one => one.id === each.id) ?? each), ...extra.filter(isNewIn(now))],
  unfit: now.unfit,
})
const isNewIn =
  ({ extra }: Content) =>
  ({ id }: { id: string }) =>
    !extra.some(each => each.id === id)

/**
 * Fields change over time, and what was written in them doesn't. Leaves out fields that are gone or that
 * run now, because the log has everything those said.
 */
function reader(type: StoredType, entry: StoredEntry, conversions: StoredConversion[], zone: string) {
  const fields = type.fields.filter(each => !each.hidden && !each.running)
  const isRunning = (id: string) => entry.extra.some(each => each.id === id && each.running)
  return (content: Content, at: string): State => {
    const values: Content['values'] = {}
    const unfit: string[] = []
    for (const field of fields) {
      if (content.running?.includes(field.id)) unfit.push(field.id)
      let value = content.values[field.id]
      const had = !isEmpty(value)
      for (const each of conversions)
        if (each.was.id === field.id && each.at > at && !isEmpty(value))
          value = convert(value, each.was, each.became, zone)?.value
      if (field.options) value = knownOptions(field, value)
      if (!isEmpty(value)) values[field.id] = value
      else if (had) unfit.push(field.id)
    }
    return {
      values,
      extra: content.extra.map(({ value, ...each }) =>
        isRunning(each.id) || isEmpty(value) ? each : { ...each, value },
      ),
      unfit,
    }
  }
}
const isSame =
  ({ id }: { id: string }) =>
  (each: { id: string }) =>
    each.id === id

function knownOptions({ kind, options = [] }: Field, value: unknown) {
  const known = [value ?? []].flat().filter(each => options.some(option => option.id === each))
  return kind === 'choices' ? known : known[0]
}

/** Links to entries that this person can't see are left out, and in a text only their words stay. */
const shownValue = (kind: Kind, value: unknown, seen: Named['seen']) =>
  kind === 'link'
    ? linkValue(value as string[] | undefined, seen)
    : kind === 'rich_text' && typeof value === 'string'
      ? onlyWords(value, isIn(seen))
      : value

interface Named {
  seen: Awaited<ReturnType<typeof nameEntries>>
}

const pointersIn = (state: State | undefined, type: StoredType, kind: 'link' | 'file') => [
  ...type.fields.filter(each => each.kind === kind).flatMap(each => (state?.values[each.id] ?? []) as string[]),
  ...(state?.extra ?? []).filter(each => each.kind === kind).flatMap(each => (each.value ?? []) as string[]),
]

const seenBy = (person: Person, found: Named['seen']) => found.filter(each => levelFor(person, each.type) !== 'none')

function changesIn({ was, now }: Step, type: StoredType, named: Named): Change[] {
  if (!was) return []
  const changes: Change[] = []
  const compare = (about: Pick<Change, 'id' | 'name' | 'kind' | 'unit' | 'extra'>, before: unknown, after: unknown) => {
    const [a, b] = [before, after].map(each => shownValue(about.kind, each, named.seen))
    if (same(a, b)) return
    const how = isEmpty(a) ? 'added' : isEmpty(b) ? 'removed' : 'changed'
    changes.push({ ...about, how, ...(isLong(about.kind) ? {} : { was: a, now: b }) })
  }
  for (const { id, name, kind, unit, hidden, running } of type.fields)
    if (!hidden && !running && !now.unfit.includes(id) && !was.unfit.includes(id))
      compare({ id, name, kind, ...(unit ? { unit } : {}) }, was.values[id], now.values[id])
  for (const each of [...now.extra, ...was.extra.filter(isNewIn(now))]) {
    const { id, name, kind, unit } = each
    const [before, after] = [was, now].map(state => state.extra.find(isSame(each)))
    const about = { id, name, kind, ...(unit ? { unit } : {}), extra: true as const }
    if (!before || !after) {
      const [a, b] = [before, after].map(one => shownValue(kind, one?.value, named.seen))
      changes.push({ ...about, how: after ? 'added' : 'removed', ...(isLong(kind) ? {} : { was: a, now: b }) })
      continue
    }
    if (before.name !== after.name) changes.push({ ...about, how: 'renamed', was: before.name })
    // One that was running has what it said in the log.
    if (!before.running && !after.running) compare(about, before.value, after.value)
  }
  return changes
}

function itemOf(step: Step, type: StoredType, named: Named): VersionItem {
  const { id, kind, by, since, at, from } = step.revision
  return {
    ...{ id, by, since, at },
    kind: kind !== 'added' && !step.was ? 'earliest' : kind,
    ...(from ? { from } : {}),
    changes: changesIn(step, type, named),
  }
}

export async function historyOf({ db }: Tools, person: Person, id: string, asked?: Asked): Promise<History> {
  const opened = await openEntry(db, person, id, 'view', asked)
  return openedHistory(db, person, opened)
}

export async function openedHistory(
  db: Database,
  person: Person,
  opened: Awaited<ReturnType<typeof openEntry>>,
): Promise<History> {
  const [type, entry] = partIn(opened.type, opened.entry, opened.at)
  const steps = await stepsOf(db, person, type, entry, opened.at.key)
  const ids = steps.flatMap(({ now, was }) => [...pointersIn(now, type, 'link'), ...pointersIn(was, type, 'link')])
  const seen = seenBy(person, await nameEntries(db, person.brand.id, [...new Set(ids)]))
  return {
    title: entry.title,
    type: type.id,
    items: steps.map(each => itemOf(each, type, { seen })).filter(hasSomething),
    next: null,
    most: person.brand.versions,
    isCut: (steps.at(-1)?.revision.number ?? 1) > 1,
    linked: seen,
  }
}

/** A change that this person can't see, or that is gone with its field, isn't worth a line. It would only raise questions. */
const hasSomething = ({ kind, changes }: VersionItem) => kind !== 'changed' || changes.length > 0

export async function oneVersion(
  { db }: Tools,
  person: Person,
  id: string,
  version: string,
  asked?: Asked,
): Promise<Version> {
  const opened = await openEntry(db, person, id, 'view', asked)
  const [type, entry] = partIn(opened.type, opened.entry, opened.at)
  const steps = await stepsOf(db, person, type, entry, opened.at.key)
  const step = steps.find(each => each.revision.id === version)
  if (!step) throw notFound()
  const current = steps.find(each => each.revision.kind !== 'aside')!.now
  const states = [step.now, step.was]
  const texts = type.fields.filter(each => each.kind === 'rich_text').map(each => each.id)
  const inTexts = states.flatMap(state => texts.flatMap(each => entriesIn((state?.values[each] ?? '') as string)))
  const ids = new Set([...states.flatMap(each => pointersIn(each, type, 'link')), ...inTexts])
  const known = await nameEntries(db, person.brand.id, [...ids, ...pointersIn(current, type, 'link')])
  const isNow = isStill(step, current, type, { seen: seenBy(person, known) })
  const seen = seenBy(
    person,
    known.filter(each => ids.has(each.id)),
  )
  const files = [...new Set(states.flatMap(state => filesInState(state, type)))]

  const written = ({ values, extra }: State) => ({
    values: Object.fromEntries(
      type.fields
        .map(({ id, key, kind }) => [key, shownValue(kind, values[id], seen)])
        .filter(([, value]) => value !== undefined),
    ) as Values,
    extra: extra.map(({ value, ...each }) => {
      const shown = shownValue(each.kind, value, seen)
      return shown === undefined ? each : { ...each, value: shown }
    }),
  })
  return {
    ...itemOf(step, type, { seen }),
    ...written(step.now),
    ...(step.was ? { was: written(step.was) } : {}),
    title: (step.now.values[type.fields.find(each => each.title)!.id] as string | undefined) ?? '',
    type: type.id,
    isNow,
    mayRestore: levelFor(person, type.id) === 'edit' && !entry.trashed && !isNow,
    linked: seen,
    files: await describeFiles(db, await filesFor(db, person, files)),
    marker: markerOf(entry),
  }
}

/**
 * Whether the entry still says this, so that going back would change nothing. Fields that going back
 * leaves alone don't count, and for what was put aside only its own do. Links to what this person can't see don't
 * count either, so that what is offered never shows that they differ.
 */
function isStill({ revision, now }: Step, current: State, type: StoredType, named: Named) {
  const only = revision.kind === 'aside' ? revision.before : undefined
  const ids = Object.keys(only ? only.values : { ...now.values, ...current.values })
  const extras = only ? only.extra : [...now.extra, ...current.extra]
  const kindOf = (id: string) => type.fields.find(each => each.id === id)?.kind
  const shown = (id: string, state: State) => shownValue(kindOf(id) ?? 'text', state.values[id], named.seen)
  const own = (each: State['extra'][number] | undefined) =>
    each && { ...each, value: shownValue(each.kind, each.value, named.seen) }
  return (
    ids.every(id => now.unfit.includes(id) || same(shown(id, now), shown(id, current))) &&
    extras.every(each => {
      const [then, today] = [now, current].map(state => state.extra.find(isSame(each)))
      return (today && (today.running || then?.running)) || same(own(then), own(today))
    })
  )
}

/** Also those in its texts. */
const filesInState = (state: State | undefined, type: StoredType) => [
  ...pointersIn(state, type, 'file'),
  ...type.fields
    .filter(each => each.kind === 'rich_text')
    .flatMap(each => filesInText((state?.values[each.id] ?? '') as string)),
]

/**
 * Makes an entry say again what it said in a version, or only what someone put aside. What it says now
 * goes into the history first. Whatever is gone meanwhile, such as a deleted file, is left out.
 */
export async function restoreVersion(
  { db }: Tools,
  person: Person,
  id: string,
  version: string,
  marker: string,
  asked?: Asked,
): Promise<Entry> {
  return save(db, async db => {
    const { entry, type: whole, at } = await openToChange(db, person, id, marker, asked)
    // Another language only goes back in what it has of its own.
    const [type, part] = partIn(whole, entry, at)
    const step = (await stepsOf(db, person, type, part, at.key)).find(each => each.revision.id === version)
    if (!step) throw notFound()
    const { revision, now } = step
    const only = revision.kind === 'aside' ? revision.before : undefined

    const inTexts = (id: string) => entriesIn((now.values[id] ?? '') as string)
    const texts = type.fields.filter(each => each.kind === 'rich_text').flatMap(each => inTexts(each.id))
    const linked = await nameEntries(db, person.brand.id, [...pointersIn(now, type, 'link'), ...texts])
    const files = await filesFor(db, person, pointersIn(now, type, 'file'))
    const there = ({ kind, many = true }: Pick<Field, 'kind' | 'many'>, value: unknown) => {
      if (!isPointer(kind)) return value ?? null
      const ids = (value ?? []) as string[]
      const found =
        kind === 'file'
          ? ids.filter(each => files.includes(each))
          : ids.filter(each => each !== id && linked.some(one => one.id === each))
      return many ? found : found.slice(0, 1)
    }

    const values: Record<string, unknown> = {}
    // What it had then counts as chosen before, so links to what this person can't see and removed options come back
    // too. Links it didn't have then go, also those that this person can't see, so that going back is exact.
    const before = { ...entry, shared: { ...entry.shared }, own: { ...entry.own }, links: { ...entry.links } }
    const hadLinks = (id: string, ids: unknown) => {
      before.links[id] = [...new Set(ids as string[])]
    }
    for (const { id, kind, title, hidden, running, perLanguage, many = false } of type.fields) {
      if (hidden || running || now.unfit.includes(id) || (only && !(id in only.values))) continue
      if (title && isEmpty(now.values[id])) continue
      values[id] = there({ kind, many }, now.values[id])
      if (kind === 'link') hadLinks(id, values[id])
      else if (kind === 'rich_text') hadLinks(id, there({ kind: 'link' }, inTexts(id)))
      else if (kind === 'choice' || kind === 'choices')
        before[placeOf({ kind, perLanguage }) === 'versions' ? 'own' : 'shared'][id] = now.values[id]
    }

    const extra: ExtraInput[] = []
    // One that runs or ran stays, because its log would go with it. What was put aside leaves all others alone.
    const ran = now.extra.filter(each => each.running)
    const staying = part.extra.filter(
      each => each.running || ran.some(isSame(each)) || (only && !only.extra.some(isSame(each))),
    )
    const back = now.extra.filter(each => !staying.some(isSame(each)))
    const taken = [...type.fields.filter(each => !each.hidden), ...staying].map(each => plain(each.name))
    const names = back.map(each => plain(each.name))
    for (const { value, running = false, ...each } of back) {
      let { name } = each
      for (let i = 2; taken.includes(plain(name)) || (name !== each.name && names.includes(plain(name))); i++)
        name = `${each.name.slice(0, most.name - 4)} ${i}`
      taken.push(plain(name))
      const given = there(each, value)
      if (each.kind === 'link') hadLinks(each.id, given)
      extra.push({ ...each, name, running, value: given })
    }
    for (const each of part.extra)
      if (!staying.includes(each) && isNewIn(now)(each)) extra.push({ id: each.id, remove: true })

    const { change, problems } = await checkValues(db, person, whole, { values, extra }, before, undefined, {
      exact: true,
    })
    if (problems.length) throw new Refused(...(problems as [(typeof problems)[0]]))
    const writing = { ...change, key: entry.key, keyFollows: false }
    if (await saveChange(db, person, whole, entry, writing, { at, from: revision.at }))
      await record(db, {
        ...{ action: 'version_restored', brand: person.brand.id, user: person.id, subject: id },
        details: { type: type.id, from: revision.at },
      })
    return oneEntry({ db }, person, id, asked)
  })
}

export const trimHistory: JobKind = { every: 60 * 60 * 1000, run: trimRevisions }

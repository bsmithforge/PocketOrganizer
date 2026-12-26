// Bringing in a zip that was looked at, all of it or none of it, and taking it back with Undo. Each entry comes in
// through step 1's rules for one file: a new one starts empty, and its file then fills it, as a file dropped on it
// would. The pictures and other files are taken in first, outside the save, so that a damaged one refuses it all.

import { createHash } from 'node:crypto'
import { can } from '../../shared/access.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { findOption } from '../../shared/fields/choice.ts'
import type { ImportChoices, ImportDone } from '../../shared/imports.ts'
import { freeKey, isKey, makeKey, plain } from '../../shared/keys.ts'
import type { Languages } from '../../shared/languages.ts'
import type { Condition, Order, Shape } from '../../shared/shape.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { entriesNamed } from '../data/as-file.ts'
import { changeBrand } from '../data/brand.ts'
import { type Database, save } from '../data/database.ts'
import { addEntry, deleteEntry, forget, readMany } from '../data/entries.ts'
import { addFile, changeFile } from '../data/files.ts'
import { addRevision } from '../data/history.ts'
import { inMain, writeLanguages } from '../data/languages.ts'
import { putAll } from '../data/order.ts'
import { brandsOf, findMember, listMembers } from '../data/people.ts'
import { changeChannel, deleteChannel, listChannels } from '../data/sending.ts'
import type { Arrived } from '../data/storage.ts'
import { listTypes, type StoredType, typesIn } from '../data/types.ts'
import { removeView } from '../data/views.ts'
import type { Tools } from '../tools.ts'
import { applyFile, readBack } from './as-file.ts'
import { languageIn, markerOf } from './entries.ts'
import type { FieldInput } from './field-check.ts'
import { type Checked, checkFile } from './file-check.ts'
import { nowOfMany, othersOf } from './file-now.ts'
import { takeSteps, type Undo } from './file-steps.ts'
import { removeUnused } from './files.ts'
import { letGo, needsToBring } from './held.ts'
import { type Plan, planImport } from './import-plan.ts'
import { describedIn, type TypeFile } from './import-read.ts'
import { inputOf, type PlannedType } from './import-types.ts'
import { setLanguages } from './languages.ts'
import { makeChannel } from './sending.ts'
import { restore, trash } from './trash.ts'
import { deleteType, editType, makeType, saveType } from './types.ts'
import { makeView } from './views.ts'

/** Undo of a zip that was brought in, for whoever brought it in, as long as nothing changed since. */
export interface ImportUndo {
  brand: string
  user: string
  until: number
  added: string[]
  changed: { entry: string; type: string; sides: Undo['sides'] }[]
  trashed: string[]
  types: string[]
  views: string[]
  channels: string[]
  /** The fields it added to types that were here, by the ID of each type. */
  fields: Record<string, string[]>
  place: { timeZone?: string; languages?: Languages }
  /** What everything it touched was just after. */
  marker: string
}

export interface Imports {
  /** The places reading a zip now. One at a time in each, so that nobody can keep the app busy. */
  reading: Set<string>
  undos: Map<string, ImportUndo>
}

const lasts = 10 * 60_000
const mostKept = 50
const batch = 500

const changed = () =>
  new Refused({ code: 'changed', message: 'This changed since it was looked at. Look at what it would do again.' })

/** Reads a zip for one place at a time. */
export async function oneAtATime<T>(tools: Pick<Tools, 'imports'>, person: Person, work: () => Promise<T>) {
  const { reading } = tools.imports
  if (reading.has(person.brand.id))
    throw new Refused({
      code: 'is_running',
      message: 'Something else is being brought in here. Try again in a moment.',
    })
  reading.add(person.brand.id)
  try {
    return await work()
  } finally {
    reading.delete(person.brand.id)
  }
}

/** Brings in what someone sent, as they chose after looking at it, all of it or none of it. */
export const bringIn = (tools: Tools, person: Person, key: string, choices: ImportChoices) =>
  oneAtATime(tools, person, () => bringInNow(tools, person, key, choices))

async function bringInNow(tools: Tools, person: Person, key: string, choices: ImportChoices): Promise<ImportDone> {
  const plan = await planImport(tools, person, key)
  if (plan.marker !== choices.marker) throw changed()
  const chosen = checkChoices(person, plan, choices)
  const taken = await takeFiles(tools, plan)
  try {
    const done = await save(tools.db, db => bring({ ...tools, db }, person, plan, choices, chosen, taken))
    await letGo(tools, person, key)
    const touched = [...done.undo.added, ...done.undo.changed.map(each => each.entry), ...done.undo.trashed]
    if (!touched.length && !done.undo.types.length) return done.answer
    const marker = await fingerprintAll(tools.db, await again(tools.db, person), touched)
    keepUndo(tools.imports.undos, key, { ...done.undo, brand: person.brand.id, user: person.id, marker })
    return { ...done.answer, undo: key }
  } finally {
    for (const each of taken.values()) await each.arrived.drop()
  }
}

/** For each type, what to do with each name it doesn't have. */
type Chosen = Map<PlannedType, Map<string, 'type' | 'keep' | 'leave'>>

/** Everything a clash or a name a type doesn't have waits for has to be chosen, and nothing else. */
export function checkChoices(person: Person, plan: Plan, choices: ImportChoices): Chosen {
  const problems: Problem[] = []
  const wrong = (code: Problem['code'], field: string, message: string) => problems.push({ code, field, message })
  const chosen: Chosen = new Map()
  const given = choices.unknown ?? {}
  for (const type of plan.types) {
    const each = new Map<string, 'type' | 'keep' | 'leave'>()
    chosen.set(type, each)
    const said = Object.hasOwn(given, type.key) ? given[type.key]! : {}
    for (const name of type.unknown.keys()) {
      const picked = Object.hasOwn(said, name) ? said[name] : undefined
      const field = `unknown.${type.key}.${name}`
      if (!picked) wrong('required', field, `Say what to do with "${name}".`)
      else if (picked === 'type' && !can(person.access, 'types'))
        wrong(
          'not_allowed',
          field,
          'Only people who may change types can add a field. Keep it on the entries, or leave it out.',
        )
      else each.set(name, picked)
    }
    for (const name of Object.keys(said))
      if (!type.unknown.has(name)) wrong('unknown_name', `unknown.${type.key}.${name}`, `No entry has "${name}".`)
  }
  for (const key of Object.keys(given))
    if (!plan.types.some(each => each.key === key))
      wrong('unknown_name', `unknown.${key}`, 'There is no such type here.')
  const files = new Set(
    plan.entries.filter(each => each.is === 'changed').flatMap(each => each.files.map(one => one.path)),
  )
  for (const path of Object.keys(choices.keep ?? {}))
    if (!files.has(path)) wrong('unknown_name', `keep.${path}`, 'There is no such clash.')
  for (const path of choices.trash ?? [])
    if (!plan.missing.some(each => each.path === path)) wrong('unknown_name', 'trash', `"${path}" isn't missing.`)
  if (problems.length) throw new Refused(...(problems as [Problem]))
  return chosen
}

interface Taken {
  arrived: Arrived
  checked: Checked
}

/** Every file of the zip that isn't here yet, checked as an upload is. One that can't be taken refuses it all. */
async function takeFiles(tools: Pick<Tools, 'files' | 'mostUpload'>, plan: Plan) {
  const taken = new Map<string, Taken>()
  try {
    for (const id of plan.bring) {
      const { name, file } = plan.bundle.files.get(id)!
      const arrived = await tools.files.take(streamOf(plan.bundle.zip.stream(file)), tools.mostUpload)
      const where = { field: file.path }
      if (!arrived)
        throw new Refused({ code: 'too_large', ...where, message: `"${name}" is larger than a file can be here.` })
      try {
        taken.set(id, { arrived, checked: await checkFile(name, arrived) })
      } catch (error) {
        await arrived.drop()
        if (error instanceof Refused)
          throw new Refused(...(error.problems.map(each => ({ ...each, ...where })) as [Problem]))
        throw error
      }
    }
    return taken
  } catch (error) {
    for (const each of taken.values()) await each.arrived.drop()
    throw error
  }
}

/** What the zip unpacks, as uploads arrive. A file that isn't what the zip says fails at its end. */
function streamOf(parts: AsyncIterable<Buffer>): ReadableStream<Uint8Array> {
  const each = parts[Symbol.asyncIterator]()
  return new ReadableStream({
    async pull(stream) {
      const { done, value } = await each.next()
      if (done) stream.close()
      else stream.enqueue(value)
    },
    async cancel() {
      await each.return?.()
    },
  })
}

/** The person again, after what they may do or the place itself changed. */
export async function again(db: Database, person: Person): Promise<Person> {
  const brand = (await brandsOf(db, person.id)).find(each => each.id === person.brand.id)!
  const member = (await findMember(db, brand.id, person.id))!
  return { ...person, brand, access: member.access, types: await typesIn(db, brand.id) }
}

async function bring(
  tools: Tools,
  person: Person,
  plan: Plan,
  choices: ImportChoices,
  chosen: Chosen,
  taken: Map<string, Taken>,
) {
  const { db } = tools
  const brand = person.brand.id
  const notices: string[] = []
  const undo: Omit<ImportUndo, 'marker' | 'until' | 'brand' | 'user'> = {
    ...{ added: [], changed: [], trashed: [], types: [], views: [], channels: [], fields: {}, place: {} },
  }
  let me = await again(db, person)
  const before = await listTypes(db, brand)
  for (const type of plan.types)
    if (type.here && before.find(each => each.id === type.here!.id)?.marker !== type.here.marker) throw changed()

  // ------------------------------------------------ the place
  const { place } = plan
  if (place.timeZone) {
    undo.place.timeZone = me.brand.timeZone
    if (!(await changeBrand(db, brand, me.brand.marker, { ...me.brand, timeZone: place.timeZone }))) throw changed()
    await record(db, { action: 'settings_changed', brand, user: me.id, details: { changed: ['timeZone'] } })
  }
  if (place.languages) {
    undo.place.languages = { languages: me.brand.languages, language: me.brand.language }
    await setLanguages(tools, me, place.languages)
  }
  me = await again(db, person)
  for (const each of place.channels) {
    const made = await makeChannel(tools, me, {
      name: each.name,
      languages: (each.languages ?? []).filter(code => me.brand.languages.includes(code)),
      formatted: each.formatted ?? true,
    })
    undo.channels.push(made.id)
    if (each.removed) await changeChannel(db, brand, { ...made, removed: true })
  }
  const channels = await listChannels(db, brand)

  // ------------------------------------------------ types
  const asField = (name: string, kind: FieldInput['kind'], taken: string[]): FieldInput => {
    const made = makeKey(name, '_').replace(/^[\d_]+/, '')
    return {
      ...(isKey(made) ? { key: freeKey(made, taken, '_') } : {}),
      ...{ name, kind, title: false, help: '', required: false, inList: false, hidden: false },
    }
  }
  const added = (type: PlannedType, taken: string[]) =>
    [...type.unknown].flatMap(([name, { kind }]) =>
      chosen.get(type)?.get(name) === 'type' ? [asField(name, kind, taken)] : [],
    )
  for (const type of plan.types) {
    if (!type.made) continue
    const input = inputOf(type.made.read, type.made.type.key, type.key, before, channels)
    const fields = [
      ...input.fields,
      ...added(
        type,
        input.fields.flatMap(each => each.key ?? []),
      ),
    ]
    const made = await makeType(tools, me, { ...input, fields })
    undo.types.push(made.id)
    me = await again(db, person)
  }
  for (const type of plan.types) {
    const here = type.here
    const extra =
      here && levelFor(me, here.id) === 'edit'
        ? added(
            type,
            here.fields.map(each => each.key),
          )
        : []
    if (!here || !extra.length) continue
    const made = await editType(tools, me, here.id, { marker: here.marker, fields: [...here.fields, ...extra] })
    undo.fields[here.id] = made.fields.filter(each => !here.fields.some(one => one.id === each.id)).map(each => each.id)
    me = await again(db, person)
  }
  const now = await listTypes(db, brand)
  const typeOf = (type: PlannedType) =>
    now.find(each => each.id === (type.here?.id ?? undefined) || each.key === type.made?.type.key)!
  // Links to the other types it makes, and when each channel started, which making a type can't say.
  for (const type of plan.types) {
    if (!type.made) continue
    const stored = typeOf(type)
    const read = type.made.read
    const targets = (keys: string[]) =>
      keys.flatMap(key => {
        const to = plan.types.find(each => each.key === key)
        return to && (to.here || to.made) ? [typeOf(to).id] : []
      })
    const fields = stored.fields.map(each => {
      const to = read.fields[each.key]?.to
      return to ? { ...each, to: [...new Set(targets(to))] } : each
    })
    const since = new Map(
      (read.channels ?? []).flatMap(each =>
        typeof each === 'string' ? [] : [[plain(each.name), each.since] as const],
      ),
    )
    const kept = stored.channels.map(each => {
      const name = channels.find(one => one.id === each.id)?.name
      const at = name === undefined ? undefined : since.get(plain(name))
      return at ? { ...each, since: at } : each
    })
    if (JSON.stringify([fields, kept]) !== JSON.stringify([stored.fields, stored.channels]))
      await saveType(db, me, { ...stored, fields, channels: kept })
  }
  me = await again(db, person)
  const types = await listTypes(db, brand)
  const stored = (type: PlannedType) => types.find(each => each.id === typeOf(type).id)!

  // ------------------------------------------------ files
  for (const [zipId, { arrived, checked }] of taken)
    await addFile(db, brand, {
      id: plan.files.get(zipId)!,
      ...checked,
      size: arrived.size,
      hash: arrived.hash,
      by: me.id,
    })
  if (plan.bundle.described) {
    const { files } = describedIn((await plan.bundle.zip.read(plan.bundle.described)).toString('utf8'))
    for (const each of files) {
      const zipId = /^files\/([0-9a-f-]{36})\//.exec(each.file)?.[1]
      if (!zipId || !taken.has(zipId)) continue
      await changeFile(db, plan.files.get(zipId)!, {
        ...(each.description ? { description: each.description } : {}),
        ...(each.translations ? { translations: each.translations } : {}),
      })
    }
  }

  // ------------------------------------------------ entries
  const coming = plan.entries.filter(each => each.is === 'added' || each.is === 'changed' || each.is === 'same')
  for (const entry of coming) {
    if (entry.is !== 'added') continue
    const type = stored(entry.type)
    const empty = { key: entry.key, keyFollows: false, shared: {}, own: {}, extra: [], texts: {}, links: {}, files: {} }
    await addEntry(db, brand, type, empty, { by: me.id, once: undefined, id: entry.id })
    await addRevision(db, brand, { entry: entry.id, number: 1, kind: 'added', by: me.id })
    await record(db, { action: 'entry_added', brand, user: me.id, subject: entry.id, details: { type: type.id } })
    undo.added.push(entry.id)
  }
  for (const entry of coming) {
    if (entry.is === 'same') continue
    const sides: Undo['sides'] = []
    for (const file of entry.files) {
      const read = await readBack(db, me, entry.id, file.text, {
        version: file.version,
        known: file.known,
        left: file.left,
        files: plan.files,
        bringing: entry.is === 'added',
        as: { id: entry.zipId, type: entry.type.made?.read.type },
      })
      if (read.mistakes.length)
        throw new Refused(
          ...(read.mistakes.map(each => ({ ...each, field: `${file.path}${each.field ? `:${each.field}` : ''}` })) as [
            Problem,
          ]),
        )
      if (entry.is === 'changed' && read.marker !== file.read?.marker) throw changed()
      const unknown = Object.fromEntries(
        (read.reads[0]?.compared.unknown ?? []).map(
          each => [each.name, chosen.get(entry.type)?.get(each.name) === 'keep' ? 'keep' : 'leave'] as const,
        ),
      )
      const keep = choices.keep && Object.hasOwn(choices.keep, file.path) ? choices.keep[file.path]! : {}
      const applied = await applyFile(tools, me, entry.id, read, { keep, unknown })
      sides.push(...applied.back)
    }
    if (entry.is === 'changed' && sides.length)
      undo.changed.push({ entry: entry.id, type: stored(entry.type).id, sides })
  }
  for (const path of choices.trash ?? []) {
    const { id } = plan.missing.find(each => each.path === path)!
    await trash(tools, me, id)
    undo.trashed.push(id)
  }

  // ------------------------------------------------ views and boards of the types it made
  const members = await listMembers(db, brand, '', 1000)
  for (const type of plan.types) {
    if (!type.made) continue
    const here = stored(type)
    const { views = [], board = {} } = type.made.read
    for (const view of views) {
      const shape = await shapeIn(db, me, here, view.shape, channels, members)
      try {
        const made = await makeView(tools, me, { type: here.id, name: view.name, shared: view.shared ?? false, shape })
        undo.views.push(made.id)
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        notices.push(`The view "${view.name}" of ${here.plural.toLowerCase()} can't be made: ${error.message}`)
      }
    }
    const ids = new Map(coming.filter(each => each.type === type).map(each => [each.key, each.id]))
    await putAll(
      db,
      brand,
      Object.entries(board).flatMap(([key, place]) =>
        ids.has(key) ? [[ids.get(key)!, place] as [string, string]] : [],
      ),
    )
  }

  // Last, so that nothing ever points at a file that isn't there.
  for (const [zipId, { arrived }] of taken) await arrived.keep(plan.files.get(zipId)!)
  const answer: ImportDone = {
    added: undo.added.length,
    changed: undo.changed.length,
    trashed: undo.trashed.length,
    types: undo.types.length,
    notices: [...plan.notices, ...notices],
  }
  return { answer, undo }
}

/** A view as its type's file names what it is shaped by, with the IDs that the app keeps instead. */
async function shapeIn(
  db: Database,
  person: Person,
  type: StoredType,
  given: NonNullable<TypeFile['views']>[number]['shape'],
  channels: { id: string; name: string }[],
  members: { id: string; name: string }[],
): Promise<Shape> {
  const field = (key: string) => type.fields.find(each => each.key === key)
  const refIn = (ref: string) => {
    const found = field(ref)
    if (found) return found.id
    const running = /^log:(.+)$/.exec(ref)
    if (running) return `log:${field(running[1]!)?.id ?? running[1]}`
    const cell = /^channel:(.+):([^:]+)$/.exec(ref)
    if (cell) return `channel:${channels.find(each => plain(each.name) === plain(cell[1]!))?.id ?? cell[1]}:${cell[2]}`
    return ref
  }
  const named = (given.conditions ?? []).flatMap(each => {
    const kind = field(each.field)?.kind
    return kind === 'link' ? [each.value].flat().filter((one): one is string => typeof one === 'string') : []
  })
  const entries = (
    await entriesNamed(db, person.brand.id, { ids: [], names: named.filter(each => each.includes('/')) })
  ).filter(each => levelFor(person, each.type) !== 'none')
  const conditions = (given.conditions ?? []).flatMap((each): Condition[] => {
    const at = field(each.field)
    const kept = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(kept).filter(one => one !== undefined)
      if (typeof value !== 'string') return value
      if (at?.kind === 'choice' || at?.kind === 'choices') return findOption(at, value)?.id ?? value
      if (at?.kind === 'link') return entries.find(one => one.name === value)?.id
      if (each.field === 'entry:added_by' || each.field === 'entry:changed_by')
        return members.find(one => one.name === value)?.id
      return value
    }
    const value = each.value === undefined ? undefined : kept(each.value)
    // What names someone or something that isn't here leaves the view without it.
    if (each.value !== undefined && (value === undefined || (Array.isArray(value) && !value.length))) return []
    return [{ field: refIn(each.field), is: each.is, ...(value === undefined ? {} : { value }) }]
  })
  const order = (each: { field: string; down?: boolean | undefined }): Order => ({
    field: refIn(each.field),
    ...(each.down ? { down: true } : {}),
  })
  return {
    match: given.match === 'any' ? 'any' : 'all',
    conditions,
    sort: (given.sort ?? []).map(order),
    group: given.group ? order(given.group) : null,
    columns: given.columns ? given.columns.map(refIn) : null,
    ...(given.display ? { display: given.display } : {}),
    ...(given.lanes ? { lanes: refIn(given.lanes) } : {}),
  }
}

// ---------------------------------------------------------------- Undo

/** What these entries hold in every language, in short, read in batches, to see whether anything changed. */
async function fingerprintAll(db: Database, person: Person, ids: string[]) {
  const hash = createHash('sha256')
  const types = await listTypes(db, person.brand.id)
  for (let i = 0; i < ids.length; i += batch) {
    const main = await readMany(db, person.brand.id, ids.slice(i, i + batch), true)
    hash.update(JSON.stringify(main.map(each => [each.id, markerOf(each)])))
    for (const type of types) {
      const of = main.filter(each => each.type === type.id)
      if (!of.length) continue
      for (const code of [type.language, ...othersOf(type, person)]) {
        const at = code === type.language ? inMain : languageIn(person, type, code)
        const entries =
          at === inMain
            ? of
            : await readMany(
                db,
                person.brand.id,
                of.map(each => each.id),
                true,
                at,
              )
        const nows = await nowOfMany(db, person, type, at, entries)
        hash.update(JSON.stringify([code, entries.map(each => [markerOf(each), nows.get(each.id)?.state])]))
      }
    }
  }
  return hash.digest('hex').slice(0, 16)
}

/** Kept by the same key as the zip was, which nobody can guess. */
function keepUndo(undos: Map<string, ImportUndo>, key: string, undo: Omit<ImportUndo, 'until'>) {
  const now = Date.now()
  for (const [each, one] of undos) if (one.until < now) undos.delete(each)
  while (undos.size >= mostKept) undos.delete(undos.keys().next().value!)
  undos.set(key, { ...undo, until: now + lasts })
}

/** Takes back a zip this person brought in a moment ago, unless anything it touched changed since. */
export async function undoImport(tools: Tools, person: Person, key: string) {
  needsToBring(person)
  const undo = tools.imports.undos.get(key)
  if (!undo || undo.brand !== person.brand.id || undo.user !== person.id || undo.until < Date.now()) throw notFound()
  await save(tools.db, async db => {
    const done = { ...tools, db }
    const touched = [...undo.added, ...undo.changed.map(each => each.entry), ...undo.trashed]
    if ((await fingerprintAll(db, person, touched)) !== undo.marker)
      throw new Refused({
        code: 'changed',
        message:
          'Something it brought in has changed since, so it can’t be undone. Earlier versions has what each was.',
      })
    const types = await listTypes(db, person.brand.id)
    for (const { entry, type, sides } of undo.changed) {
      const stored = types.find(each => each.id === type)!
      for (const { code, steps, exactly } of sides) await takeSteps(done, person, entry, stored, code, steps, exactly)
    }
    for (const id of undo.trashed) await restore(done, person, id)
    for (const id of undo.added) await deleteEntry(db, person.brand.id, id)
    for (const id of undo.views) await removeView(db, person.brand.id, id)
    for (const [id, fields] of Object.entries(undo.fields)) {
      const type = types.find(each => each.id === id)
      if (!type) continue
      await saveType(db, person, {
        ...type,
        fields: type.fields.map(each => (fields.includes(each.id) ? { ...each, hidden: true } : each)),
      })
    }
    for (const id of undo.types) await deleteType(done, person, id)
    for (const id of undo.channels) await deleteChannel(db, person.brand.id, id)
    if (undo.place.languages)
      await writeLanguages(db, person.brand.id, undo.place.languages.languages, undo.place.languages.language)
    if (undo.place.timeZone) {
      const { brand } = await again(db, person)
      await changeBrand(db, brand.id, brand.marker, { ...brand, timeZone: undo.place.timeZone })
    }
  })
  tools.imports.undos.delete(key)
  await removeUnused(tools.db, tools.files)
  await forget(tools.db)
}

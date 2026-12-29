// Bringing in a zip that was looked at, all of it or none of it, and taking it back with Undo. Each entry comes in
// through step 1's rules for one file: a new one starts empty, and its file then fills it, as a file dropped on it
// would. The pictures and other files are taken in first, outside the save, so that a damaged one refuses it all.

import { can } from '../../shared/access.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { findOption } from '../../shared/fields/choice.ts'
import type { ImportChoices, ImportDone } from '../../shared/imports.ts'
import { isKey, keyGiver, makeKey, plain } from '../../shared/keys.ts'
import type { Condition, Order, Shape } from '../../shared/shape.ts'
import { levelFor, type Person } from '../access.ts'
import { record, recordAll } from '../data/activity.ts'
import { entriesNamed, idsInUse } from '../data/as-file.ts'
import { changeBrand } from '../data/brand.ts'
import { removeFiles } from '../data/collections.ts'
import { type Database, save } from '../data/database.ts'
import { addFile, changeFile } from '../data/files.ts'
import { newId } from '../data/ids.ts'
import { mainLanguage } from '../data/languages.ts'
import { addEntries, addFirstRevisions, addPointers } from '../data/many.ts'
import { putAll } from '../data/order.ts'
import { listMembers } from '../data/people.ts'
import { changeChannel, listChannels } from '../data/sending.ts'
import type { Arrived } from '../data/storage.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import { reserved } from '../markdown/shape.ts'
import type { Tools } from '../tools.ts'
import { applyFile, changesIn, type ReadBack, readBack } from './as-file.ts'
import type { ByFile } from './entries.ts'
import type { FieldInput } from './field-check.ts'
import { type Checked, checkFile } from './file-check.ts'
import type { Undo } from './file-steps.ts'
import { letGo } from './held.ts'
import { keepFolders } from './import-as-is.ts'
import { type Chosen, checkChoices } from './import-choices.ts'
import { addMany, addNotes } from './import-many.ts'
import { sayPast } from './import-past.ts'
import { type Plan, type PlannedEntry, type PlannedFile, planImport, zippedAs } from './import-plan.ts'
import { describedIn, type TypeFile } from './import-read.ts'
import { inputOf, type PlannedType } from './import-types.ts'
import { again, didAnything, fingerprintAll, type ImportUndo, keepUndo } from './import-undo.ts'
import { setLanguages } from './languages.ts'
import { makeChannel } from './sending.ts'
import { trash } from './trash.ts'
import { editType, makeType, saveType } from './types.ts'
import { makeView } from './views.ts'

export const changed = () =>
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
  const plan = await planImport(tools, person, key, choices)
  if (plan.marker !== choices.marker) throw changed()
  const chosen = checkChoices(person, plan, choices)
  // A file whose ID something else has by now, which the preview can't say, comes in with another.
  const made = plan.bring.map(each => [each, plan.files.get(each)!] as const)
  const inUse = await idsInUse(
    tools.db,
    'files',
    made.map(([, id]) => id),
  )
  for (const [zipId, id] of made) if (inUse.has(id)) plan.files.set(zipId, newId())
  const taken = await takeFiles(tools, plan)
  try {
    // What it all was just after is read in the same save, before anyone else can change any of it.
    const { done, marker } = await save(tools.db, async db => {
      const done = await bring({ ...tools, db }, person, plan, choices, chosen, taken)
      const marker = didAnything(done.undo) && (await fingerprintAll(db, await again(db, person), done.undo))
      return { done, marker }
    })
    await letGo(tools, person, key)
    if (!marker) return done.answer
    keepUndo(tools.imports.undos, key, { ...done.undo, brand: person.brand.id, user: person.id, marker })
    return { ...done.answer, undo: key }
  } finally {
    for (const each of taken.values()) await each.arrived.drop()
  }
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
    ...{
      added: [],
      changed: [],
      trashed: [],
      within: [],
      types: [],
      views: [],
      channels: [],
      collections: [],
      folders: [],
      fields: {},
      place: {},
    },
  }
  let me = await again(db, person)
  if (!mayStill(me, plan, choices)) throw changed()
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
  const added = (type: PlannedType, fields: { key?: string }[]) => {
    // A name that means something else in the app's own files, such as "type", gets another key.
    const keyFor = keyGiver([...reserved, ...fields.flatMap(each => each.key ?? [])], '_')
    return [...type.unknown].flatMap(([called, { name, kind, varies }]): FieldInput[] => {
      if (chosen.get(type)?.get(called) !== 'type') return []
      const made = makeKey(name, '_').replace(/^[\d_]+/, '')
      const key = isKey(made) ? keyFor(made) : undefined
      const field = { name, kind, title: false, help: '', required: false, inList: false, hidden: false }
      return [{ ...field, ...(key ? { key } : {}), ...(varies ? { perLanguage: true } : {}) }]
    })
  }
  /** Which field each of those names now is, so that the files are read into it, and a folder goes back out with it. */
  const nowHas = (type: PlannedType, fields: StoredType['fields']) => {
    const names = [...type.unknown].filter(([called]) => chosen.get(type)?.get(called) === 'type')
    const shown = new Map(fields.flatMap(each => (each.hidden ? [] : [[plain(each.name), each]])))
    const made = names.map(([called, { name }]) => {
      const { id, key } = shown.get(called)!
      return { id, key, called, name }
    })
    type.fresh = new Map(made.map(each => [each.id, each.called]))
    const { folder } = type
    if (!folder || !made.length) return
    if (folder.collection) folder.had = folder.shape
    const asNamed = Object.fromEntries(made.map(each => [each.key, each.name]))
    folder.shape = { ...folder.shape, names: { ...folder.shape.names, ...asNamed } }
  }
  for (const type of plan.types) {
    if (!type.made) continue
    const input = type.made.read
      ? inputOf(
          type.made.read,
          type.made.type.key,
          type.key,
          before.filter(each => levelFor(me, each.id) !== 'none'),
          channels,
        )
      : type.made.input
    const made = await makeType(
      tools,
      me,
      { ...input, fields: [...input.fields, ...added(type, input.fields)] },
      type.made.type.id,
    )
    nowHas(type, made.fields)
    undo.types.push(made.id)
    me = await again(db, person)
  }
  for (const type of plan.types) {
    const here = type.here
    const extra = here && levelFor(me, here.id) === 'edit' ? added(type, here.fields) : []
    if (!here || !extra.length) continue
    const made = await editType(tools, me, here.id, { marker: here.marker, fields: [...here.fields, ...extra] })
    nowHas(type, made.fields)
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
    if (!read) continue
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
  // One that nobody was asked about is left out, as its notice says.
  const keeps = (entry: PlannedEntry, file: PlannedFile, name: string) =>
    file.asks.has(name) && chosen.get(entry.type)?.get(plain(name)) === 'keep' ? 'keep' : 'leave'
  const many = await addMany(
    db,
    me,
    plan,
    coming.filter(each => each.is === 'added'),
    stored,
    keeps,
  )
  undo.added.push(...many.added)
  // Those that need more start empty, and their files then fill them, as a file dropped on each would.
  const slow = new Set(many.slow)
  for (const [type, entries] of Map.groupBy(many.slow, each => stored(each.type))) {
    const empty = { keyFollows: false, shared: {}, own: {}, extra: [], texts: {}, links: {}, files: {} }
    await addEntries(
      db,
      brand,
      type,
      entries.map(each => ({ id: each.id, writing: { ...empty, key: each.key } })),
      me.id,
    )
    const ids = entries.map(each => each.id)
    await addFirstRevisions(
      db,
      brand,
      ids.map(entry => ({ id: newId(), entry, language: mainLanguage, kind: 'added' as const })),
      me.id,
    )
    await recordAll(
      db,
      ids.map(subject => ({ action: 'entry_added' as const, brand, user: me.id, subject, details: { type: type.id } })),
    )
    undo.added.push(...ids)
  }
  await addPointers(db, brand, many.pointers, me.id)
  const typesOf = new Map(coming.map(each => [each.id, stored(each.type).id]))
  await addNotes(db, me, many.notes, entry => typesOf.get(entry)!)
  const byFile: ByFile = new Set()
  for (const entry of coming) {
    if (entry.is === 'same' || (entry.is === 'added' && !slow.has(entry))) continue
    const adding = entry.is === 'added'
    const readAgain = async (file: PlannedFile) => {
      const read = await readBack(db, me, entry.id, file.text, {
        ...zippedAs(entry, file, plan.files),
        bringing: adding,
      })
      if (!read.mistakes.length) return read
      const where = (field?: string) => `${file.path}${field ? `:${field}` : ''}`
      throw new Refused(...(read.mistakes.map(each => ({ ...each, field: where(each.field) })) as [Problem]))
    }
    // Every file of an entry has to be as it was looked at, before the first of them changes what the next is
    // compared with.
    const reads: ReadBack[] = []
    if (!adding) for (const file of entry.files) reads.push(await readAgain(file))
    if (reads.some((read, i) => read.marker !== entry.files[i]!.read?.marker)) throw changed()
    const sides: Undo['sides'] = []
    for (const [i, file] of entry.files.entries()) {
      const read = !adding && !sides.length ? reads[i]! : await readAgain(file)
      const unknown = Object.fromEntries(
        (read.reads[0]?.compared.unknown ?? []).map(each => [each.name, keeps(entry, file, each.name)] as const),
      )
      // What an earlier file of the entry changed is no clash that anyone was asked about, so this one is taken too.
      const given = choices.keep && Object.hasOwn(choices.keep, file.path) ? choices.keep[file.path]! : {}
      const clashes = changesIn(read.reads).filter(each => each.clash)
      const keep = Object.fromEntries(clashes.map(({ part }) => [part, given[part] ?? 'file'] as const))
      const applied = await applyFile(
        tools,
        me,
        entry.id,
        read,
        { keep, unknown },
        adding ? { adding } : { file: byFile },
      )
      // Undo takes back the last file first.
      sides.unshift(...applied.back)
    }
    if (entry.is === 'changed' && sides.length)
      undo.changed.push({ entry: entry.id, type: stored(entry.type).id, sides })
  }
  // A file whose clash kept what is here stays apart from its entry, so it keeps the copy it had.
  const apart = (entry: PlannedEntry) =>
    entry.files.some(file => Object.values(choices.keep?.[file.path] ?? {}).includes('here'))
  const folders = await keepFolders(db, me, plan, coming, stored, apart)
  undo.collections.push(...folders.made)
  undo.folders.push(...folders.changed)
  await sayPast(
    tools,
    me,
    plan,
    choices,
    coming.filter(each => each.is === 'added'),
    stored,
  )
  for (const path of choices.trash ?? []) {
    const { id, type } = plan.missing.find(each => each.path === path)!
    await trash(tools, me, id)
    undo.trashed.push(id)
    undo.within.push(stored(type).id)
    const collection = type.folder?.collection
    if (collection) undo.folders.push({ collection, given: [], had: await removeFiles(db, brand, collection, [id]) })
  }
  const touched = coming.filter(each => each.is !== 'same').map(each => stored(each.type).id)
  undo.within = [...new Set([...undo.within, ...touched])]

  // ------------------------------------------------ views and boards of the types it made
  const members = await listMembers(db, brand, '', 1000)
  for (const type of plan.types) {
    if (!type.made) continue
    const here = stored(type)
    const { views = [], board = {} } = type.made.read ?? {}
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

/**
 * Whether someone may still do all that they chose, since files can take a while to arrive and their access may have
 * changed meanwhile. What they lost isn't named.
 */
function mayStill(person: Person, { place, types, entries, missing }: Plan, { trash = [] }: ImportChoices) {
  const comes = new Set([
    ...entries.filter(each => each.is !== 'unreadable').map(each => each.type),
    ...missing.filter(each => trash.includes(each.path)).map(each => each.type),
  ])
  const makes = types.some(each => each.made) || place.languages || place.channels.length
  return (
    [...comes].every(({ here }) => !here || levelFor(person, here.id) === 'edit') &&
    (!makes || can(person.access, 'types')) &&
    (!place.timeZone || can(person.access, 'settings'))
  )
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

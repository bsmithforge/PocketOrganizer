// What a file that comes back would change. Each part is compared with the copy that was given out, if the app
// still has it, and with the entry as it is now: what only the file changed is a change, what only the app changed
// since stays, and what both changed is a clash, for someone to choose.

import type { FileChange, FileUnknown } from '../../shared/as-file.ts'
import { type ExtraField, extraKinds, isTranslatable, mostExtra } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { isDay } from '../../shared/fields/date.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { plain } from '../../shared/keys.ts'
import { once } from '../../shared/once.ts'
import { same } from '../../shared/same.ts'
import type { Channel } from '../../shared/sending.ts'
import { entriesIn } from '../../shared/text/links.ts'
import type { Field, Kind } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import type { StoredEntry } from '../data/entries.ts'
import { newId } from '../data/ids.ts'
import { fieldsWithRecords, type StoredItem } from '../data/log.ts'
import type { StoredType } from '../data/types.ts'
import { unwiki } from '../markdown/folder.ts'
import {
  type EntryState,
  type ExtraState,
  type FileParts,
  fieldName,
  itemsIn,
  named,
  type Part,
  translationsIn,
  wordIn,
} from '../markdown/form.ts'
import { nameOf } from '../markdown/shape.ts'
import { type Context, idsInText, isEntryName, namesIn, valueIn, whenIn } from '../markdown/values.ts'
import { type Node, plainOf, rawOf } from '../markdown/yaml.ts'
import type { ExtraInput } from './entry-check.ts'
import { checkOne } from './entry-check.ts'
import { compareCells } from './file-cells.ts'
import { compareLog } from './file-log.ts'
import { fieldsOf, type SayingInput } from './log.ts'
/** One thing that saving does, in the order it is done. */
export type Step =
  | { value: string; to: unknown }
  | { extra: ExtraInput }
  /** The text of a field of the entry's own in another language, which is saved in that language. */
  | { translation: string; extra: ExtraInput }
  | { add: SayingInput & { field?: string } }
  | { correct: string; marker: number; input: SayingInput }
  | { remove: string }
  | { cell: string; input: { going?: boolean; planned?: string | null; hold?: boolean; text?: string | null } }
  | { sent: string; at: string; link: string | null; note: string; writer?: string }
  /** Only Undo puts an item back, and takes out what was marked sent. */
  | { restore: string }
  | { unsent: string }

export interface Planned {
  change: FileChange
  steps: Step[]
}

export interface Compared {
  planned: Planned[]
  mistakes: Problem[]
  /**
   * With the field of its own each would become, unless it holds names of its own and can't be one. `fits` says
   * whether keeping it could work at all.
   */
  unknown: (FileUnknown & { extra?: ExtraInput; fits: boolean })[]
  notices: string[]
}

export interface Sides {
  person: Person
  type: StoredType
  /** In the language of the file. */
  entry: StoredEntry
  part: Part
  now: EntryState
  /** Every field of the entry's own. A file of another language than the first can have one of them at its top. */
  own: ExtraState[]
  items: StoredItem[]
  channels: Channel[]
  file: FileParts
  base?: { state: EntryState; parts: FileParts } | undefined
  context: Context
  /** The entry is being brought in from the file, so the notes and sends in it keep who wrote them. */
  bringing?: boolean | undefined
  /** Its notes are checked later, with what many entries look up at once. One that is refused then is read again. */
  notesLater?: boolean | undefined
  /** The fields its type was just given for names in these files, each with the name in small letters, by ID. */
  fresh?: Map<string, string> | undefined
  /** The kind that suits a name the type doesn't have in every file of the entry, by the name in small letters. */
  kinds?: Map<string, Kind> | undefined
  /** Lets everyone else have a turn, between the notes of a long log. */
  pause?: (() => Promise<void>) | undefined
}

const isPointer = (kind: Kind) => kind === 'link' || kind === 'file'

/** Every name and ID of an entry that a file mentions, to look them all up at once. */
export function mentionedIn(file: FileParts, type: StoredType): string[] {
  const found: string[] = []
  const text = (node: Node | undefined) => {
    const words = wordIn(node)
    if (words)
      found.push(
        ...namesIn('rich_text', { is: 'value', line: 0, value: words, written: words, quoted: true }),
        ...idsInText(words),
      )
  }
  for (const [id, node] of file.fields) {
    const field = byIdIn(type.fields).get(id)!
    if (field.kind === 'link') found.push(...namesIn('link', node))
    if (field.kind === 'rich_text') text(node)
  }
  for (const item of itemsIn(file.extra) ?? []) {
    const value = item.is === 'names' ? named(item, 'value') : undefined
    if (value && wordIn(named(item, 'kind')) === 'link') found.push(...namesIn('link', value))
  }
  for (const item of itemsIn(file.log) ?? []) {
    if (item.is !== 'names') continue
    for (const name of ['links', 'value']) {
      const node = named(item, name)
      if (node) found.push(...namesIn('link', node))
    }
    text(named(item, 'text'))
  }
  // A name the type doesn't have can be a field of the entry's own that holds links.
  for (const { node } of file.unknown) found.push(...namesIn('link', unwiki(node)).filter(isEntryName))
  return [...new Set(found)]
}

/** A guess at the kind of a field from its value, for a name the type doesn't know. */
export function guessKind(node: Node): Kind {
  if (node.is === 'list') return 'tags'
  if (node.is !== 'value') return 'long_text'
  if (typeof node.value === 'boolean') return 'toggle'
  if (typeof node.value === 'number') return 'number'
  const text = node.written
  if (isDay(text)) return 'date'
  if (whenIn(text, 'UTC')) return 'date_time'
  // Only a kind that then takes the value, so that keeping it is never refused.
  const takes = (kind: Kind) => rules[kind].check(text, { kind } as Field, 'UTC') !== undefined
  if (text.includes('\n')) return 'long_text'
  if (/^https?:\/\/\S+$/i.test(text) && takes('url')) return 'url'
  if (takes('email')) return 'email'
  return takes('text') ? 'text' : 'long_text'
}

/** The kind that takes what either of these does, for a name that holds one here and the other there. */
export function kindForBoth(a: Kind, b: Kind): Kind {
  if (a === b) return a
  const either = (kind: Kind) => a === kind || b === kind
  if (either('tags')) return 'tags'
  if (either('long_text')) return 'long_text'
  return either('date') && either('date_time') ? 'date_time' : 'text'
}

/** Each of these by its name in small letters. The first counts, where two have the same. */
const byName = <T extends { name: string }>(all: T[]) =>
  new Map([...all].reverse().map(each => [plain(each.name), each]))

/** The fields of a type by their IDs, and those that show by their names in small letters. */
export const byIdIn = once((fields: Field[]) => new Map(fields.map(each => [each.id, each])))
export const byNameIn = once((fields: Field[]) => byName(fields.filter(each => !each.hidden)))

/** A name at the top that the type doesn't have, as it is asked about. */
export const askedAs = (type: StoredType, { name, line, node }: FileParts['unknown'][number]) => ({
  ...{ name, line, kind: guessKind(node), value: plainOf(node) },
  // One that is a field here but for its capitals can't be another.
  fits: canBeField(node) && !byNameIn(type.fields).has(plain(name)),
})

/** Whether a value can be a field: not one with names of its own, nor a list that isn't words. */
function canBeField(node: Node) {
  if (node.is !== 'list') return node.is === 'value'
  const words = node.items.map(each => (each.is === 'value' ? (each.value === null ? '' : each.written) : undefined))
  return rules.tags.check(words, { kind: 'tags' } as Field, 'UTC') !== undefined
}

export async function compare(db: Database, sides: Sides): Promise<Compared> {
  const { person, type, entry, part, now, file, base, context } = sides
  const mistakes: Problem[] = []
  const notices = new Set<string>()
  const planned: Planned[] = []
  const wrong = (line: number | undefined, message: string, field?: string) =>
    mistakes.push({ code: 'invalid_value', ...(line ? { line } : {}), ...(field ? { field } : {}), message })
  const zone = person.brand.timeZone
  /** A new link in a text to something that isn't there keeps its words, as it does on the page. */
  const linksNowhere = (text: string, had: string[], name: string) => {
    if (
      entriesIn(text).some(id => !context.ids.leadsTo(id) && !had.includes(id)) ||
      /\]\(entry:[a-z0-9_-]+\//.test(text)
    )
      notices.add(`A link in "${name}" leads to something that isn't there, so it is only words.`)
  }

  const own = byName(sides.own)
  const ownNamed = (name: string) => own.get(plain(name))
  /** The value of a field of the entry's own, as the file has it, or nothing once what is wrong with it is said. */
  const ownValue = (field: Field, node: Node | undefined, had: unknown, at: string) => {
    const read = node ? valueIn(field, node, context, had) : { value: undefined }
    let problem = 'problem' in read ? read.problem : undefined
    let value = 'problem' in read || isEmpty(read.value) ? undefined : read.value
    if (value !== undefined && !isPointer(field.kind)) {
      value = rules[field.kind].check(value, field, zone)
      if (value === undefined) problem = `"${field.name}" must be ${rules[field.kind].expected}.`
    }
    if (problem === undefined) return { value }
    wrong(node?.line, problem, at)
    return undefined
  }
  const fresh = new Set(sides.fresh?.values())
  const isFresh = (name: string) => fresh.has(plain(name))
  /** Each name at the top that may be a field of the entry's own, also one its type was just given a field for. */
  const atTop = file.unknown.filter(each => !isFresh(each.name) || ownNamed(each.name))

  // ------------------------------------------------ fields of the type
  /** Running fields whose line changed: what it says now, and where. */
  const lines = new Map<string, { value: unknown; line?: number | undefined; change: FileChange }>()
  const inFile = new Set(part.fields)
  const asNamed = byName(file.unknown)
  for (const field of type.fields.filter(each => !each.hidden)) {
    const held = inFile.has(field)
    // A field that was just made for a name takes what every file has by it, also one that didn't change, whatever its
    // key is. What the entry keeps by that name stays in its own field, and what can't be a field is left out.
    const madeFor = sides.fresh?.get(field.id)
    const inTop = file.fields.get(field.id)
    const node = inTop ?? (madeFor === undefined ? undefined : asNamed.get(madeFor)?.node)
    if (!held && !node) continue
    if (madeFor !== undefined && node) {
      const own = ownNamed(madeFor)
      if (own && inTop) atTop.push({ name: own.name, line: node.line, node })
      if (own || !canBeField(node)) continue
    }
    if (base && madeFor === undefined && rawOf(node) === rawOf(base.parts.fields.get(field.id))) continue
    const had = now.values[field.id]
    const read = node ? valueIn(field, node, context, had) : { value: undefined }
    if ('problem' in read) {
      wrong(node?.line, read.problem, nameOf(part.shape, field))
      continue
    }
    if (read.notice) notices.add(read.notice)
    let value = isEmpty(read.value) ? undefined : read.value
    if (value !== undefined && !isPointer(field.kind)) {
      value = checkOne(field, value, zone, had)
      if (value === undefined) {
        wrong(node?.line, `"${field.name}" must be ${rules[field.kind].expected}.`, nameOf(part.shape, field))
        continue
      }
    }
    if (same(value ?? null, had ?? null)) continue
    if (field.kind === 'rich_text' && typeof value === 'string')
      linksNowhere(value, entry.links[field.id] ?? [], field.name)
    const change: FileChange = {
      about: 'value',
      part: `value:${field.key}`,
      field: field.key,
      ...(node ? { line: node.line } : {}),
      ...(had === undefined ? {} : { was: had }),
      ...(value === undefined ? {} : { becomes: value }),
      ...(base && !same(base.state.values[field.id] ?? null, had ?? null) ? { clash: true } : {}),
      ...(!held && !field.perLanguage && type.languages ? { everyLanguage: true } : {}),
      ...(field.running ? { running: true } : {}),
    }
    if (field.running) lines.set(field.id, { value, line: node?.line, change })
    else planned.push({ change, steps: [{ value: field.key, to: value ?? null }] })
  }

  // ------------------------------------------------ fields of the entry's own
  const extras = [...now.extra]
  const shown = ({ id: _, ...rest }: ExtraState) => rest as Omit<ExtraField, 'id' | 'last'>
  /** What the list of them changes one to, by its name, which the top of the file may say too. */
  const listed = new Map<string, unknown>()
  if (file.extra && !part.holdsShared)
    wrong(file.extra.line, 'This is written in the file of the first language.', 'extra')
  else if (part.holdsShared && (file.extra || base?.parts.extra)) {
    const own = itemsIn(file.extra)
    if (own && own.length > mostExtra)
      wrong(file.extra?.line, `An entry can have up to ${mostExtra} fields of its own.`, 'extra')
    const items = own?.slice(0, mostExtra)
    if (!items) wrong(file.extra?.line, '"extra" is a list of fields, each with its name, kind and value.', 'extra')
    const baseItems = base ? (itemsIn(base.parts.extra) ?? []) : undefined
    const nameIn = (node: Node) => (node.is === 'names' ? wordIn(named(node, 'name')) : undefined)
    const comparable = (each: ExtraState | undefined) =>
      each && {
        kind: each.kind,
        unit: each.unit,
        running: each.running ?? false,
        value: each.value,
        translations: each.translations ?? {},
      }
    const inFile = new Set(atTop.map(each => plain(each.name)))
    for (const [i, item] of (items ?? []).entries()) {
      const at = `extra.${i}`
      const name = nameIn(item)
      const kind = item.is === 'names' ? wordIn(named(item, 'kind')) : undefined
      if (item.is !== 'names' || !name || !kind) {
        wrong(item.line, 'A field of its own needs a name and a kind.', at)
        continue
      }
      for (const pair of item.pairs)
        if (!['name', 'kind', 'unit', 'running', 'value', 'translations'].includes(pair.name))
          wrong(pair.line, `A field of its own has no "${pair.name}".`, `${at}.${pair.name}`)
      if (!(extraKinds as readonly string[]).includes(kind)) {
        wrong(item.line, `"${kind}" isn't a kind that a field of its own can have.`, `${at}.kind`)
        continue
      }
      inFile.add(plain(name))
      const baseItem = baseItems?.find(each => plain(nameIn(each) ?? '') === plain(name))
      if (baseItems && baseItem && rawOf(item) === rawOf(baseItem)) continue
      const old = now.extra.find(each => plain(each.name) === plain(name))
      const unit = wordIn(named(item, 'unit'))
      const running = named(item, 'running')
      const asField = { kind: kind as Kind, name, many: true, unit, options: undefined } as unknown as Field
      const valueNode = named(item, 'value')
      const read = ownValue(asField, valueNode, old?.value, `${at}.value`)
      if (!read) continue
      const { value } = read
      const translations = Object.fromEntries(
        Object.entries(translationsIn(named(item, 'translations'), 'value') ?? {}).map(([code, each]) => [
          code,
          each.value!,
        ]),
      )
      const translatedNode = named(item, 'translations')
      if (translatedNode) {
        const can =
          type.languages &&
          isTranslatable({ kind: kind as Kind, running: running?.is === 'value' && running.value === true })
        if (!can)
          wrong(
            translatedNode.line,
            'Only words that are written in each language have translations.',
            `${at}.translations`,
          )
        for (const code of Object.keys(translations))
          if (code === type.language || !person.brand.languages.includes(code))
            wrong(translatedNode.line, `There is no other language "${code}" here.`, `${at}.translations.${code}`)
        if (!can) continue
      }
      const after: ExtraState = {
        id: old?.id ?? newId(),
        name,
        kind: kind as ExtraField['kind'],
        ...(unit ? { unit } : {}),
        ...(running?.is === 'value' && running.value === true ? { running: true } : {}),
        ...(value === undefined ? {} : { value }),
        ...(Object.keys(translations).length ? { translations } : {}),
      }
      if (old && same(comparable(old), comparable(after))) continue
      listed.set(plain(name), value)
      const was = base?.state.extra.find(each => plain(each.name) === plain(name))
      const clash = base !== undefined && was !== undefined && !same(comparable(was), comparable(old))
      const change: FileChange = {
        about: 'extra',
        part: `extra:${plain(name)}`,
        name,
        line: item.line,
        ...(old ? { was: shown(old) } : {}),
        becomes: shown(after),
        ...(clash ? { clash: true } : {}),
      }
      const valueChanged = !same(old?.value ?? null, after.value ?? null)
      // A field of its own that keeps every value gets its value from the log, as one of the type does, also a new one.
      const keeps = Boolean(after.running && (!old || old.running))
      const input: ExtraInput = {
        id: after.id,
        // Only a new name is checked against the others, since the type may have one like it by now.
        ...(old?.name === name ? {} : { name }),
        kind: after.kind,
        unit: after.unit,
        running: after.running ?? false,
        ...(keeps ? {} : { value: after.value ?? null }),
      }
      const steps: Step[] = [{ extra: input }]
      for (const code of new Set([...Object.keys(after.translations ?? {}), ...Object.keys(old?.translations ?? {})]))
        if (after.translations?.[code] !== old?.translations?.[code])
          steps.push({ translation: code, extra: { id: after.id, value: after.translations?.[code] ?? '' } })
      if (!old) extras.push(after)
      if (keeps && valueChanged) lines.set(after.id, { value: after.value, line: valueNode?.line, change })
      if (!keeps || !old || !same({ ...comparable(old), value: null }, { ...comparable(after), value: null }))
        planned.push({ change, steps })
    }
    let recorded: Set<string> | undefined
    for (const old of now.extra) {
      if (inFile.has(plain(old.name)) || !items) continue
      const was = base?.state.extra.find(each => each.id === old.id)
      // Added in the app since the file was given out.
      if (base && !was) continue
      // Taking it out would delete its records for good, which only the entry's page may do.
      recorded ??= await fieldsWithRecords(db, entry.id)
      // For links it is always so, since those it kept may lead to what is hidden from whoever brings the file.
      if ((old.running && old.kind === 'link') || recorded.has(old.id)) {
        wrong(
          file.extra?.line,
          `"${old.name}" keeps every value it was given, so a file can't rename it or take it out. Do that on the entry's page.`,
          'extra',
        )
        continue
      }
      planned.push({
        change: {
          about: 'extra',
          part: `extra:${plain(old.name)}`,
          name: old.name,
          was: shown(old),
          ...(was && !same(comparable(was), comparable(old)) ? { clash: true } : {}),
        },
        steps: [{ extra: { id: old.id, remove: true } }],
      })
    }
  }

  // A name at the top that the entry keeps as a field of its own is that field, wherever in the file it is written.
  const unknown: Compared['unknown'] = []
  const told = new Set<string>()
  const before = byName(base?.parts.unknown ?? [])
  for (const { name, line, node } of atTop) {
    const called = plain(name)
    const old = ownNamed(name)
    if (!old && !listed.has(called)) {
      const kind = sides.kinds?.get(called) ?? guessKind(node)
      const read = node.is === 'names' ? undefined : valueIn({ kind, name, many: true } as Field, node, context)
      unknown.push({
        ...askedAs(type, { name, line, node }),
        kind,
        // Undo finds the field by its ID.
        ...(read && 'value' in read
          ? { extra: { id: newId(), name, kind: kind as ExtraInput['kind'], value: read.value } }
          : {}),
      })
      continue
    }
    // Words in another language than the first are a translation. Anything else is the same in every language.
    const isWords = old !== undefined && !part.holdsShared && isTranslatable(old)
    const had = isWords ? old.translations?.[context.code] : old?.value
    const wasNode = before.get(called)?.node
    // One that was asked about just now, and kept for another file of the entry, wasn't taken from this one before.
    if (wasNode && !sides.kinds?.has(called) && rawOf(node) === rawOf(wasNode)) continue
    const kind = old?.kind ?? guessKind(node)
    const field = { ...old, name: old?.name ?? name, kind, many: true } as unknown as Field
    const valueNode = (each: Node) => (kind === 'link' ? unwiki(each) : each)
    const read = ownValue(field, valueNode(node), had, name)
    if (!read) continue
    const { value } = read
    if (told.has(called) || (listed.has(called) && !same(listed.get(called) ?? null, value ?? null))) {
      wrong(line, `"${field.name}" is there twice.`, name)
      continue
    }
    told.add(called)
    if (!old || listed.has(called) || same(value ?? null, had ?? null)) continue
    // Another language's copy doesn't list them, so there only what its top said tells what it was.
    const wasRead = wasNode && valueIn(field, valueNode(wasNode), context, had)
    const was = part.holdsShared
      ? base && { value: base.state.extra.find(each => plain(each.name) === called)?.value }
      : wasRead && 'value' in wasRead
        ? wasRead
        : undefined
    const { translations, value: _, ...rest } = shown(old)
    const holding = (each: unknown) => ({
      ...rest,
      ...(each === undefined ? {} : { value: each }),
      ...(translations && !isWords ? { translations } : {}),
    })
    const change: FileChange = {
      about: 'extra',
      ...{ part: `extra:${called}`, name: old.name, line, was: holding(had), becomes: holding(value) },
      ...(was && !same(was.value ?? null, had ?? null) ? { clash: true } : {}),
    }
    if (old.running) lines.set(old.id, { value, line, change })
    else if (isWords) {
      const extra = { id: old.id, value: value ?? '' }
      planned.push({ change, steps: [{ translation: context.code, extra }] })
    } else planned.push({ change, steps: [{ extra: { id: old.id, value: value ?? null } }] })
  }

  // ------------------------------------------------ the log
  const touched = new Set<string>()
  if (file.log && !part.holdsShared) wrong(file.log.line, 'This is written in the file of the first language.', 'log')
  else if (part.holdsShared && (file.log || base?.parts.log))
    await compareLog(db, sides, { extras, mistakes, notices, planned, touched, wrong })

  // A running field's line holds its newest value. Changing it adds a value for today, unless the log changed too.
  for (const [id, { value, line, change }] of lines) {
    const field = fieldsOf(type, entry).find(each => each.id === id) ?? { id, called: id, name: id }
    if (!touched.has(id)) {
      planned.push({ change, steps: [{ add: { field: field.called, value: value ?? null } }] })
      continue
    }
    const newest = sides.file.log && newestIn(sides, extras, id)
    if (newest === undefined || !same(newest ?? null, value ?? null))
      wrong(line, `"${field.name}" says one thing, and its newest value in the log another. Change one of them.`)
  }

  // ------------------------------------------------ where it goes
  compareCells(sides, { mistakes, notices, planned, wrong })

  return { planned, mistakes, unknown, notices: [...notices] }
}

/** The value of a running field in the newest item of the log of a file, or undefined if it has none. */
function newestIn(sides: Sides, extras: ExtraState[], id: string): unknown {
  const name = fieldName(sides.part, extras, id)
  const items = (itemsIn(sides.file.log) ?? []).filter(
    each => each.is === 'names' && plain(wordIn(named(each, 'field')) ?? '') === plain(name ?? ''),
  )
  const atOf = (each: Node) => whenIn(wordIn(named(each, 'at')) ?? '', sides.person.brand.timeZone) ?? ''
  const newest = items.sort((a, b) => atOf(b).localeCompare(atOf(a)))[0]
  if (!newest) return undefined
  const field =
    sides.type.fields.find(each => each.id === id) ?? (extras.find(each => each.id === id) as unknown as Field)
  const node = named(newest, 'value')
  if (!node) return null
  const read = valueIn({ ...field, many: true }, node, sides.context)
  if ('problem' in read || isEmpty(read.value)) return null
  return isPointer(field.kind) ? read.value : checkOne(field, read.value, sides.person.brand.timeZone, undefined)
}

export interface Collect {
  mistakes: Problem[]
  notices: Set<string>
  planned: Planned[]
  wrong: (line: number | undefined, message: string, field?: string) => void
}

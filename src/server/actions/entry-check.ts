// Turns the values someone sends into what is stored, or says everything that is wrong.

import { type ExtraField, extraKinds, isTranslatable, type Linked, mostExtra } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { findOption } from '../../shared/fields/choice.ts'
import { endsBefore, type When } from '../../shared/fields/date.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { plain } from '../../shared/keys.ts'
import { same } from '../../shared/same.ts'
import { entriesIn } from '../../shared/text/links.ts'
import { withUnseen } from '../../shared/text/unseen.ts'
import { isTranslated, mergeTranslations } from '../../shared/translations.ts'
import { canRun, type Field } from '../../shared/types.ts'
import { levelFor, type Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { nameEntries, type StoredEntry, type StoredExtra, type StoredValues, type Writing } from '../data/entries.ts'
import { newId } from '../data/ids.ts'
import { type InLanguage, inMain, mainLanguage } from '../data/languages.ts'
import type { StoredType } from '../data/types.ts'
import { placeOf } from '../data/values.ts'
import { checkFiles, filesFor, filesInText } from './files.ts'

/** A field of its own for one entry. Those that aren't mentioned stay as they are. */
export interface ExtraInput {
  id?: string | undefined
  name?: string | undefined
  kind?: ExtraField['kind'] | undefined
  unit?: string | undefined
  running?: boolean | undefined
  value?: unknown
  remove?: boolean | undefined
}

export interface ValuesInput {
  /** By the key or the ID of a field. null empties one, and those left out stay as they are. */
  values: Record<string, unknown>
  extra: ExtraInput[]
}

type Change = Pick<Writing, 'shared' | 'own' | 'extra' | 'texts' | 'links' | 'files'>

/** Where the checks find the entries and files that values name: in the database, or among those a batch looked up. */
export interface LookUp {
  entries(ids: string[]): Promise<Linked[]>
  files(ids: string[]): Promise<string[]>
}
export const lookIn = (db: Database, person: Person): LookUp => ({
  entries: ids => nameEntries(db, person.brand.id, ids),
  files: ids => filesFor(db, person, ids),
})

type Wrong = (code: Problem['code'], field: string, message: string) => void
const isRunning = (name: string) => `"${name}" keeps every value with its date. Add the new one to the log instead.`

export async function checkValues(
  db: Database,
  person: Person,
  type: StoredType,
  { values, extra }: ValuesInput,
  before: StoredEntry | undefined,
  /** The language it is written in. */
  at: InLanguage = inMain,
  {
    exact = false,
    look = lookIn(db, person),
  }: {
    /** Texts that are exactly as they were once, so nothing they don't have goes back in. */
    exact?: boolean
    look?: LookUp
  } = {},
): Promise<{ change: Change; problems: Problem[] }> {
  // Another language can do without its own name for now, and goes on using that of the first.
  const needsTitle = at.key === mainLanguage
  const problems: Problem[] = []
  const wrong: Wrong = (code, field, message) => problems.push({ code, field, message })
  const zone = person.brand.timeZone
  const shared: StoredValues = { ...before?.shared }
  const own: StoredValues = { ...before?.own }
  const texts: Record<string, string> = {}
  const links: Record<string, string[]> = {}
  const files: Record<string, string[]> = {}

  const set = (record: StoredValues, id: string, value: unknown) => {
    if (value === undefined) delete record[id]
    else record[id] = value
  }

  /** The fields that were given, and the name each was given by. */
  const seen = new Map<string, string>()
  /** Which entries that it links to this person can see, once a text needs to know. */
  let isSeen: ((id: string) => boolean) | undefined
  const title = type.fields.find(each => each.title)!
  for (const [name, given] of Object.entries(values)) {
    const at = `values.${name}`
    const field = type.fields.find(each => !each.hidden && (each.id === name || each.key === name))
    if (!field) {
      wrong('unknown_name', at, `There is no field called "${name}".`)
      continue
    }
    // Nothing of a field given twice is used, so that what is kept never comes from a value that was refused.
    if (seen.has(field.id)) {
      wrong('invalid_value', at, 'This field is there twice.')
      continue
    }
    seen.set(field.id, name)
    if (field.kind === 'link') {
      const had = before?.links[field.id] ?? []
      const ids = await checkLinks(
        db,
        person,
        field,
        given,
        { had, self: before?.id },
        message => wrong('invalid_value', at, message),
        look,
      )
      if (field.running && before && !same(ids, had)) wrong('is_running', at, isRunning(field.name))
      links[field.id] = ids
      continue
    }
    if (field.kind === 'file') {
      const ids = await checkFiles(db, person, field, given, message => wrong('invalid_value', at, message), look.files)
      if (field.running && before && !same(ids, before.files[field.id] ?? []))
        wrong('is_running', at, isRunning(field.name))
      files[field.id] = ids
      continue
    }
    const place = placeOf(field)
    const had = (place === 'versions' ? before?.own : before?.shared)?.[field.id]
    const value = isEmpty(given) ? undefined : checkOne(field, given, zone, had)
    if (!isEmpty(given) && value === undefined)
      wrong('invalid_value', at, `"${field.name}" must be ${rules[field.kind].expected}.`)
    else if (field.title && needsTitle && isEmpty(value)) wrong('required', at, `"${title.name}" can't be empty.`)
    else if (field.running && before && !same(isEmpty(value) ? undefined : value, had))
      wrong('is_running', at, isRunning(field.name))
    if (place === 'texts') {
      const had = before?.texts[field.id]
      texts[field.id] = (value as string | undefined) ?? ''
      if (!exact && had?.includes('entry:')) {
        isSeen ??= await seenAmong(db, person, Object.values(before!.links).flat(), look)
        texts[field.id] = withUnseen(had, texts[field.id]!, isSeen)
      }
      links[field.id] = await linksInText(
        db,
        person,
        texts[field.id]!,
        { had: before?.links[field.id] ?? [], self: before?.id },
        look,
      )
      files[field.id] = await filesInText(db, person, texts[field.id]!, look.files)
    } else set(place === 'versions' ? own : shared, field.id, isEmpty(value) ? undefined : value)
  }

  if (!before && !seen.has(title.id)) wrong('required', `values.${title.key}`, `"${title.name}" can't be empty.`)
  checkEnds(type, { shared, own }, seen, wrong)

  const extras = await checkExtra(db, person, type, extra, { before, at, look }, { links, files }, wrong)
  return { change: { shared, own, extra: extras, texts, links, files }, problems }
}

/**
 * An end can't come before its start. Only when one of them is given, so that changing something else never fails
 * because of them. The problem is about the end, unless only the start was given.
 */
function checkEnds(type: StoredType, values: Pick<Change, 'shared' | 'own'>, seen: Map<string, string>, wrong: Wrong) {
  const given = (field: Field) => (placeOf(field) === 'versions' ? values.own : values.shared)[field.id] as When
  for (const date of type.dates) {
    const [start, end] = [date.field, date.end].map(id => type.fields.find(each => each.id === id && !each.hidden))
    if (!start || !end || !(seen.has(start.id) || seen.has(end.id))) continue
    const [from, to] = [given(start), given(end)]
    if (from === undefined || to === undefined || !endsBefore(from, to)) continue
    const [about, other] = seen.has(end.id) ? [end, start] : [start, end]
    const message =
      about === end
        ? `"${end.name}" can't be before "${other.name}".`
        : `"${start.name}" can't be after "${other.name}".`
    wrong('before_start', `values.${seen.get(about.id)}`, message)
  }
}

/** Checks one value, where choices can also be given by name. */
export function checkOne(field: Field, given: unknown, zone: string, before: unknown) {
  if (!field.options) return rules[field.kind].check(given, field, zone)
  const byName = (each: unknown) => (typeof each === 'string' && findOption(field, each)?.id) || each
  const value = rules[field.kind].check(Array.isArray(given) ? given.map(byName) : byName(given), field, zone)
  // An option that was removed can stay where it is, but can't be picked again.
  const had = [before ?? []].flat()
  const removed = field.options.filter(each => each.hidden && !had.includes(each.id)).map(each => each.id)
  return [value ?? []].flat().some(each => removed.includes(each as string)) ? undefined : value
}

/** Whether an entry is one of these, to know which links in a text someone may see. */
export const isIn = (seen: Pick<Linked, 'id'>[]) => {
  const ids = new Set(seen.map(each => each.id))
  return (id: string) => ids.has(id)
}

/**
 * Which of the entries that something links to this person can see. A link in a text to any other was shown to them
 * as only its words, and goes back on save where those still are.
 */
export async function seenAmong(db: Database, person: Person, ids: string[], look = lookIn(db, person)) {
  const known = ids.length ? await look.entries([...new Set(ids)]) : []
  return isIn(known.filter(each => levelFor(person, each.type) !== 'none'))
}

/** What a text links to. One that leads nowhere is only text, so nothing is refused because of it. */
export async function linksInText(
  db: Database,
  person: Person,
  text: string,
  { had, self }: { had: string[]; self: string | undefined },
  look = lookIn(db, person),
): Promise<string[]> {
  const ids = entriesIn(text).filter(each => each !== self)
  const known = await look.entries(ids)
  // Something this person can't see counts if someone else linked to it.
  const counts = known.filter(each => levelFor(person, each.type) !== 'none' || had.includes(each.id))
  return ids.filter(id => counts.some(each => each.id === id))
}

/**
 * What it linked to before that this person can't see stays, where it was, since they were never shown it.
 * Only one link can take the place of another, in a field that holds one. A link that is refused is left out, so that
 * nothing that keeps what is fine, such as what is put aside, can keep it.
 */
export async function checkLinks(
  db: Database,
  person: Person,
  field: Pick<Field, 'name' | 'to' | 'many'>,
  given: unknown,
  { had, self }: { had: string[]; self: string | undefined },
  wrong: (message: string) => void,
  look = lookIn(db, person),
): Promise<string[]> {
  const sent = isEmpty(given) ? [] : [given].flat()
  if (!sent.every(each => typeof each === 'string')) {
    wrong(`"${field.name}" must be a list of the IDs of entries.`)
    return had
  }
  const known = await look.entries([...new Set([...had, ...sent])])
  const seen = known.filter(each => levelFor(person, each.type) !== 'none')
  const ids = [...new Set(sent)].filter(id => {
    if (had.includes(id)) return true
    const target = seen.find(each => each.id === id)
    const problem =
      !target || target.trashed
        ? `"${field.name}" links to something that isn't there.`
        : field.to?.length && !field.to.includes(target.type)
          ? `"${field.name}" can't link to that type.`
          : id === self
            ? `"${field.name}" can't link to the entry it is in.`
            : undefined
    if (problem) wrong(problem)
    return !problem
  })
  if (!field.many && ids.length > 1) wrong(`"${field.name}" can only link to one entry.`)
  const unseen = had.filter(id => !ids.includes(id) && !seen.some(each => each.id === id))
  if (!unseen.length || (!field.many && ids.length)) return ids
  // Each stays after the link it came after, of those still there.
  const after = new Map<string | undefined, string[]>()
  let last: string | undefined
  for (const id of had)
    if (unseen.includes(id)) after.set(last, [...(after.get(last) ?? []), id])
    else if (ids.includes(id)) last = id
  return [...(after.get(undefined) ?? []), ...ids.flatMap(id => [id, ...(after.get(id) ?? [])])]
}

async function checkExtra(
  db: Database,
  person: Person,
  type: StoredType,
  inputs: ExtraInput[],
  { before, at: language, look }: { before: StoredEntry | undefined; at: InLanguage; look: LookUp },
  { links, files }: Pick<Change, 'links' | 'files'>,
  wrong: Wrong,
): Promise<StoredExtra[]> {
  const extras = [...(before?.extra ?? [])]
  const given = new Set<string>()
  for (const [i, input] of inputs.entries()) {
    const at = `extra.${i}`
    if (input.id !== undefined && given.has(input.id)) {
      wrong('invalid_value', `${at}.id`, 'This field is there twice.')
      continue
    }
    if (input.id !== undefined) given.add(input.id)
    const index = extras.findIndex(each => each.id === input.id)
    const old = extras[index]
    if (input.remove) {
      if (old) extras.splice(index, 1)
      if (old?.kind === 'link') links[old.id] = []
      if (old?.kind === 'file') files[old.id] = []
      continue
    }
    const kind = input.kind ?? old?.kind
    const name = input.name ?? old?.name
    if (!kind || !name) {
      wrong('required', `${at}.${kind ? 'name' : 'kind'}`, 'A field needs a name and a kind.')
      continue
    }
    if (!(extraKinds as readonly string[]).includes(kind))
      wrong('invalid_value', `${at}.kind`, 'This kind of field has to be part of the type.')
    if (old && old.kind !== kind) {
      wrong('invalid_value', `${at}.kind`, "This can't change. Remove the field and add another.")
      continue
    }
    const unit = input.unit ?? old?.unit
    if (unit && kind !== 'number') wrong('unknown_name', `${at}.unit`, 'Only a number can have a unit.')
    const running = input.running ?? old?.running ?? false
    if (running && !canRun(kind)) wrong('invalid_value', `${at}.running`, "Long text can't keep every value.")

    const field: StoredExtra = {
      id: old?.id ?? input.id ?? newId(),
      name,
      kind,
      ...(unit ? { unit } : {}),
      ...(running ? { running } : {}),
      ...(old?.translations ? { translations: old.translations } : {}),
    }
    // Written in another language, its text is a translation, and the original stays as it was.
    const isTranslation = language.key !== mainLanguage && isTranslatable(field)
    if (type.fields.some(each => each.id === field.id)) {
      wrong('invalid_value', `${at}.id`, 'A field of the type has this ID. Send its value with the others.')
      continue
    }
    // Once it runs, values are added to the log.
    const isKept = old?.running && running
    let value: unknown = old?.value
    if (kind === 'link') {
      if ('value' in input) {
        const had = before?.links[field.id] ?? []
        const to = { ...field, many: true }
        const ids = await checkLinks(
          db,
          person,
          to,
          input.value,
          { had, self: before?.id },
          message => wrong('invalid_value', `${at}.value`, message),
          look,
        )
        if (isKept && !same(ids, had)) wrong('is_running', `${at}.value`, isRunning(name))
        links[field.id] = ids
      }
      value = undefined
    } else if (kind === 'file') {
      if ('value' in input) {
        const ids = await checkFiles(
          db,
          person,
          { name, many: true },
          input.value,
          message => wrong('invalid_value', `${at}.value`, message),
          look.files,
        )
        if (isKept && !same(ids, before?.files[field.id] ?? [])) wrong('is_running', `${at}.value`, isRunning(name))
        files[field.id] = ids
      }
      value = undefined
    } else if ('value' in input) {
      const given = isEmpty(input.value)
        ? undefined
        : rules[kind].check(input.value, field as Field, person.brand.timeZone)
      if (!isEmpty(input.value) && isEmpty(given))
        wrong('invalid_value', `${at}.value`, `"${name}" must be ${rules[kind].expected}.`)
      else if (isKept && !same(isEmpty(given) ? undefined : given, old.value))
        wrong('is_running', `${at}.value`, isRunning(name))
      if (!isTranslation) value = isEmpty(given) ? undefined : given
      else {
        const translations = mergeTranslations(field.translations, { [language.key]: { value: String(given ?? '') } })
        if (isTranslated(translations)) field.translations = translations
        else delete field.translations
      }
    }
    const next = { ...field, ...(isEmpty(value) ? {} : { value }) }
    if (old) extras[index] = next
    else extras.push(next)
  }
  // Only looked at when something was sent, because the type may have gained a field with the same name since.
  const names = type.fields.filter(each => !each.hidden).map(each => plain(each.name))
  for (const [i, { id, name }] of inputs.entries()) {
    if (name === undefined) continue
    const taken = [...names, ...extras.filter(each => each.id !== id).map(each => plain(each.name))]
    if (id ? taken.includes(plain(name)) : taken.filter(each => each === plain(name)).length > 1)
      wrong('already_exists', `extra.${i}.name`, 'Another field has this name.')
  }
  if (extras.length > mostExtra)
    wrong('invalid_value', 'extra', `An entry can have up to ${mostExtra} fields of its own.`)
  return extras
}

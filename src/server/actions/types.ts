// Defining what can be kept track of.

import { type Access, atLeast, can, type Level, levelOn } from '../../shared/access.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { freeKey, isKey, makeKey, plain } from '../../shared/keys.ts'
import type { TypeChannel } from '../../shared/sending.ts'
import { checkTranslations, mergeTranslations, type Translations } from '../../shared/translations.ts'
import type { EntryType, LanguageFiles } from '../../shared/types.ts'
import { levelFor, needs, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import { isWrittenIn } from '../data/languages.ts'
import { startRunning } from '../data/log.ts'
import { changeMember, findMember } from '../data/people.ts'
import { listChannels } from '../data/sending.ts'
import {
  addType,
  type Counts,
  changeType,
  countEntries,
  hasEntries,
  listTypes,
  removeType,
  type StoredField,
  type StoredType,
} from '../data/types.ts'
import { moveField, placeOf, usedOptions } from '../data/values.ts'
import type { Tools } from '../tools.ts'
import { checkDates, type DateInput, fitted } from './calendar.ts'
import { reprint } from './copy.ts'
import { checkFields, type FieldInput } from './field-check.ts'

type Db = Tools['db']

export interface TypeInput {
  key?: string | undefined
  name: string
  plural: string
  icon: string
  color: string
  private: boolean
  guidance: string
  languages?: boolean | undefined
  language?: string | undefined
  translations?: Translations | undefined
  sending?: boolean | undefined
  /** "since: null" also gives a channel to the entries that are there already. */
  channels?: { id: string; since?: null | undefined }[] | undefined
  calendar?: boolean | undefined
  dates?: DateInput[] | undefined
  /** The single choice field that gives its boards their lanes, or null for the default. */
  lanes?: string | null | undefined
  languageFiles?: LanguageFiles | undefined
  fields: FieldInput[]
}

/** Every type this person can see. */
export async function visibleTypes({ db }: Tools, person: Person): Promise<EntryType[]> {
  const counts = await countEntries(db, person.brand.id)
  return (await listTypes(db, person.brand.id))
    .filter(each => levelFor(person, each.id) !== 'none')
    .map(each => show(person, each, counts.get(each.id)))
}

export async function oneType({ db }: Pick<Tools, 'db'>, person: Person, id: string): Promise<EntryType> {
  const type = await findType(db, person, id, 'view')
  return show(person, type, (await countEntries(db, person.brand.id)).get(id))
}

/** Finds a type this person can see. Needing more than they have says so, since they know that it exists. */
export async function findType(db: Db, person: Person, id: string, needed: Level): Promise<StoredType> {
  const level = levelFor(person, id)
  const [type] = level === 'none' ? [] : await listTypes(db, person.brand.id, id)
  if (!type) throw notFound()
  if (!atLeast(level, needed))
    throw new Refused({ code: 'not_allowed', message: 'You can look at this, but not change it.' })
  return type
}

/** A type as this person may see it. */
function show(person: Person, { fields, ...type }: StoredType, counts?: Counts): EntryType {
  const toTypes = (to: string[]) => {
    const seen = to.filter(each => levelFor(person, each) !== 'none')
    // Hidden ones are mentioned, or they would get lost when the type is saved again.
    return seen.length < to.length ? [...seen, 'other'] : seen
  }
  const level = levelFor(person, type.id)
  return {
    ...type,
    level,
    entries: counts?.entries ?? 0,
    // Only someone who may delete the type, and empty its trash, learns what is in there.
    ...(can(person.access, 'types') && level === 'edit' ? { trashed: counts?.trashed ?? 0 } : {}),
    fields: fields
      .filter(each => !each.hidden || can(person.access, 'types'))
      .map(each => (each.to ? { ...each, to: toTypes(each.to) } : each)),
    // Nor do the dates of removed fields say that there are any, nor its lanes.
    dates: can(person.access, 'types') ? type.dates : type.dates.flatMap(each => fitted(each, fields) ?? []),
    ...(type.lanes && !can(person.access, 'types') && fields.find(each => each.id === type.lanes)?.hidden
      ? { lanes: undefined }
      : {}),
  }
}

/** Whether a field can give the lanes of a board: a single choice that shows. */
export const isLanes = (fields: StoredField[], id: string) =>
  fields.some(each => each.id === id && each.kind === 'choice' && !each.hidden)

/**
 * The single choice field that gives the boards of a type their lanes: by its ID or key, or by its name when it is
 * new. Null goes back to the default. A field that was removed keeps it, and gives the lanes again when it is back.
 */
function checkLanes(
  given: string | null | undefined,
  inputs: FieldInput[] | undefined,
  fields: StoredField[],
  had: string | undefined,
): { lanes: string | undefined; problems: Problem[] } {
  if (given === undefined) return { lanes: fields.some(each => each.id === had) ? had : undefined, problems: [] }
  if (given === null) return { lanes: undefined, problems: [] }
  const at = fields.findIndex(each => each.id === given || each.key === given)
  const field = fields[at >= 0 ? at : (inputs ?? []).findIndex(each => each.name.trim() === given.trim())]
  if (field?.kind === 'choice' && !field.hidden) return { lanes: field.id, problems: [] }
  const message = 'The lanes of a board are the options of a single choice field.'
  return { lanes: undefined, problems: [{ code: 'invalid_value', field: 'lanes', message }] }
}

/**
 * Every language in one file names a group for each language after the first, so no field may be called like one.
 * The Default, one file for each language, isn't kept.
 */
function checkLanguageFiles(
  given: LanguageFiles | undefined,
  fields: StoredField[],
  had: LanguageFiles | undefined,
  codes: string[],
): { languageFiles?: 'first_language_first'; problems: Problem[] } {
  const chosen = given ?? had
  if (chosen !== 'first_language_first') return { problems: [] }
  const clash = fields.find(each => !each.hidden && codes.some(code => code.toLowerCase() === each.key))
  if (!clash) return { languageFiles: chosen, problems: [] }
  const message = `"${clash.name}" is called like a language, so every language can't be in one file.`
  return { problems: [{ code: 'invalid_value', field: 'languageFiles', message }] }
}

export const circumstances = (db: Db, person: Person, type?: StoredType, sending = type?.sending ?? false) => ({
  before: type?.fields ?? [],
  types: person.types.map(each => each.id).filter(each => levelFor(person, each) !== 'none'),
  usedOptions: (field: StoredField) => usedOptions(db, type!.id, field),
  zone: person.brand.timeZone,
  languages: person.brand.languages,
  sending,
})

/** Checks what isn't about fields. The key is made from the name unless it was chosen. */
function checkNames(person: Person, input: Partial<TypeInput>, others: StoredType[]) {
  const problems: Problem[] = []
  const { key, plural } = input
  const taken = others.map(each => each.key)
  if (key !== undefined && !isKey(key))
    problems.push({
      code: 'invalid_value',
      field: 'key',
      message: 'A key has small letters, digits, - and _, and starts with a letter.',
    })
  else if (key !== undefined && taken.includes(key))
    problems.push({ code: 'already_exists', field: 'key', message: 'Another type has this key.' })
  const same = others.some(each => levelFor(person, each.id) !== 'none' && plain(each.plural) === plain(plural ?? ''))
  if (same)
    problems.push({ code: 'already_exists', field: 'plural', message: 'There is already a type with this name.' })
  return problems
}

/** The language a type is written in first has to be one of the place's, and can't take over text that is there. */
async function checkLanguage(
  db: Db,
  person: Person,
  language: string | undefined,
  before?: StoredType,
): Promise<Problem[]> {
  if (language === undefined || language === before?.language) return []
  if (!person.brand.languages.includes(language))
    return [
      {
        code: 'invalid_value',
        field: 'language',
        message: `There is no language "${language}" here. Add it to the languages first.`,
      },
    ]
  if (before && (await isWrittenIn(db, before.id, language)))
    return [
      {
        code: 'already_exists',
        field: 'language',
        message: 'Some entries already have text in this language, so it has to stay another one.',
      },
    ]
  return []
}

/**
 * The usual channels of a type, each counting from when it was added, unless it was given to every entry.
 * One that was removed from the place can stay, but not be added.
 */
async function checkChannels(
  db: Db,
  person: Person,
  given: TypeInput['channels'],
  before?: StoredType,
): Promise<{ channels: TypeChannel[]; problems: Problem[] }> {
  const had = before?.channels ?? []
  if (given === undefined) return { channels: had, problems: [] }
  const all = await listChannels(db, person.brand.id)
  const now = new Date().toISOString()
  const problems: Problem[] = []
  given.forEach(({ id }, i) => {
    const kept = had.some(each => each.id === id)
    if (!all.some(each => each.id === id && (kept || !each.removed)))
      problems.push({ code: 'invalid_value', field: `channels.${i}`, message: 'There is no such channel.' })
    else if (given.findIndex(each => each.id === id) < i)
      problems.push({ code: 'already_exists', field: `channels.${i}`, message: 'This channel is there twice.' })
  })
  const channels = given.map(({ id, since }) => {
    const old = had.find(each => each.id === id)
    // A new type has no entries yet, so its channels count for all of them.
    return { id, since: since === null || !before ? null : old ? old.since : now }
  })
  return { channels, problems }
}

export const refuse = (problems: Problem[]) => {
  if (problems.length) throw new Refused(...(problems as [Problem]))
}

export async function makeType({ db }: Tools, person: Person, input: TypeInput): Promise<EntryType> {
  needs(person, 'types')
  return save(db, async db => {
    const others = await listTypes(db, person.brand.id)
    const { fields, problems } = await checkFields(
      input.fields,
      circumstances(db, person, undefined, input.sending ?? false),
    )
    const language = await checkLanguage(db, person, input.language)
    const translations = checkTranslations(input.translations, person.brand.languages, 'translations')
    const channels = await checkChannels(db, person, input.channels)
    const dated = checkDates(input.dates, input.fields, fields)
    const laned = checkLanes(input.lanes, input.fields, fields, undefined)
    const layout = checkLanguageFiles(input.languageFiles, fields, undefined, person.brand.languages)
    refuse([
      ...checkNames(person, input, others),
      ...language,
      ...translations,
      ...channels.problems,
      ...problems,
      ...dated.problems,
      ...laned.problems,
      ...layout.problems,
    ])
    const taken = others.map(each => each.key)
    const key = input.key ?? freeKey(makeKey(input.name, '-').replace(/^[\d-]+/, '') || 'type', taken, '-')
    const { lanes: _, languageFiles: _files, ...rest } = input
    const type = {
      ...rest,
      ...(laned.lanes ? { lanes: laned.lanes } : {}),
      ...(layout.languageFiles ? { languageFiles: layout.languageFiles } : {}),
      languages: input.languages ?? false,
      language: input.language ?? person.brand.language,
      translations: mergeTranslations({}, input.translations),
      sending: input.sending ?? false,
      channels: channels.channels,
      calendar: input.calendar ?? false,
      dates: dated.dates,
      key,
      fields,
    }
    const id = await addType(db, person.brand.id, type, person.id)
    const now = await keepAccess(db, person, { id, private: input.private })
    await record(db, { action: 'type_added', brand: person.brand.id, user: person.id, subject: id })
    return oneType({ db }, now, id)
  })
}

export async function editType(
  { db }: Tools,
  person: Person,
  id: string,
  { marker, ...change }: Partial<TypeInput> & { marker: number },
): Promise<EntryType> {
  needs(person, 'types')
  return save(db, async db => {
    const before = await findType(db, person, id, 'edit')
    const others = (await listTypes(db, person.brand.id)).filter(each => each.id !== id)
    const checked = change.fields
      ? await checkFields(change.fields, circumstances(db, person, before, change.sending ?? before.sending))
      : { fields: before.fields, problems: [] }
    // Links that point to this type can't say "self", because that is only for a new one.
    const fields = checked.fields.map(each =>
      each.to ? { ...each, to: each.to.map(to => (to === 'self' ? id : to)) } : each,
    )
    const language = await checkLanguage(db, person, change.language, before)
    const translated = checkTranslations(change.translations, person.brand.languages, 'translations')
    const channels = await checkChannels(db, person, change.channels, before)
    const dated = checkDates(change.dates, change.fields, fields, before.dates)
    const laned = checkLanes(change.lanes, change.fields, fields, before.lanes)
    const layout = checkLanguageFiles(change.languageFiles, fields, before.languageFiles, person.brand.languages)
    refuse([
      ...checkNames(person, change, others),
      ...language,
      ...translated,
      ...channels.problems,
      ...checked.problems,
      ...dated.problems,
      ...laned.problems,
      ...layout.problems,
    ])
    const {
      lanes: _,
      languageFiles: _files,
      ...given
    } = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined))
    const translations = mergeTranslations(before.translations, change.translations)
    const { lanes: _had, languageFiles: _hadFiles, ...kept } = before
    const after: StoredType = {
      ...kept,
      ...given,
      ...(laned.lanes ? { lanes: laned.lanes } : {}),
      ...(layout.languageFiles ? { languageFiles: layout.languageFiles } : {}),
      fields,
      translations,
      channels: channels.channels,
      dates: dated.dates,
      marker,
    }
    await saveType(db, person, after)
    for (const field of fields) {
      const old = before.fields.find(each => each.id === field.id)
      if (old && placeOf(old) !== placeOf(field)) await moveField(db, id, old, field)
      if (old && field.running && !old.running) await startRunning(db, person.brand.id, id, field)
    }
    const now = await keepAccess(db, person, after)
    const changed = [
      ...Object.keys(given),
      ...(change.lanes === undefined ? [] : ['lanes']),
      ...(change.languageFiles === undefined ? [] : ['languageFiles']),
    ]
    await record(db, {
      action: 'type_changed',
      brand: person.brand.id,
      user: person.id,
      subject: id,
      details: { changed },
    })
    return oneType({ db }, now, id)
  })
}

/** Stores a changed type, unless someone else changed it since it was read. */
export async function saveType(db: Db, person: Person, type: StoredType) {
  const [before] = await listTypes(db, person.brand.id, type.id)
  if (!(await changeType(db, person.brand.id, type)))
    throw new Refused({ code: 'changed', message: 'Someone else has just changed this type. Look again first.' })
  if (before && whatGoesOut(before) !== whatGoesOut(type)) await reprint(db, type, { type: type.id })
}

/** What sends of a type are made of: which fields are shared, and where each keeps its values. And whether it sends. */
const whatGoesOut = ({ sending, fields }: StoredType) =>
  JSON.stringify([
    sending,
    fields.map(each => [each.id, each.kind, each.shared, each.hidden, Boolean(each.perLanguage)]),
  ])

/** Whoever makes a type, or makes one private, can still use it afterwards. */
async function keepAccess(db: Db, person: Person, type: { id: string; private: boolean }): Promise<Person> {
  const types = [...person.types.filter(each => each.id !== type.id), { id: type.id, private: type.private }]
  if (levelOn(person.access, type) === 'edit') return { ...person, types }
  const member = (await findMember(db, person.brand.id, person.id))!
  const access: Access = { ...member.access, types: { ...member.access.types, [type.id]: 'edit' } }
  if (!(await changeMember(db, person.brand.id, person.id, access, member.marker)))
    throw new Refused({ code: 'changed', message: 'Your own access has just changed. Try again.' })
  return { ...person, types, access }
}

export async function deleteType({ db }: Tools, person: Person, id: string) {
  needs(person, 'types')
  await save(db, async db => {
    await findType(db, person, id, 'edit')
    if (await hasEntries(db, id))
      throw new Refused({ code: 'not_empty', message: 'This type still has entries. Delete those for good first.' })
    await removeType(db, person.brand.id, id)
    for (const type of await listTypes(db, person.brand.id)) {
      if (!type.fields.some(each => each.to?.includes(id))) continue
      const fields = type.fields.map(each => (each.to ? { ...each, to: each.to.filter(to => to !== id) } : each))
      await saveType(db, person, { ...type, fields })
    }
    await record(db, { action: 'type_removed', brand: person.brand.id, user: person.id, subject: id })
  })
}

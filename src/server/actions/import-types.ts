// The place and the types a zip in the app's own shape brings in, as the plan of an import works them out. Nothing is
// saved here. See import-plan.ts.

import { can } from '../../shared/access.ts'
import type { Problem } from '../../shared/errors.ts'
import type { ImportSuggested } from '../../shared/imports.ts'
import { freeKey, isKey, makeKey, plain } from '../../shared/keys.ts'
import { type Channel, newChannel } from '../../shared/sending.ts'
import type { Kind } from '../../shared/types.ts'
import { levelFor, type Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { listChannels } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { FolderShape } from '../markdown/folder.ts'
import type { FolderPlan } from './import-folder.ts'
import { type Bundle, type SettingsFile, settingsIn, type TypeFile, typeIn } from './import-read.ts'
import { type TypeInput, typeFrom } from './types.ts'

/** A type that entries come into. */
export interface PlannedType {
  /** Its key in the zip. */
  key: string
  here?: StoredType
  /**
   * What makeType would make, with the ID it will have: from its file in the zip, whose links to other new types are
   * added once they exist, or as suggested from a folder brought as it is.
   */
  made?: { input: TypeInput; type: StoredType; read?: TypeFile; path?: string }
  /** For a folder brought as it is: its shape, the type suggested for it, its name, and the collection it updates. */
  folder?: {
    shape: FolderShape
    suggested?: ImportSuggested
    /** What may be chosen about, though nothing that comes in has it now. */
    also?: FolderPlan['had']
    name: string
    collection?: string
    /** The shape that collection had, once a field was added to the type for a name in its files. */
    had?: FolderShape
    /** The channels of the type it comes into, to ask where its new entries were sent before. */
    past?: { id: string; name: string }[]
  }
  refused: Problem[]
  /** Names its entries have that it doesn't, each by itself in small letters, with how many entries have it. */
  unknown: Map<string, { name: string; kind: Kind; count: number; varies: boolean }>
  /** The fields it was given for those names when they come in, each with the name in small letters, by ID. */
  fresh?: Map<string, string>
  /** What its file calls it, for one that can't be made. */
  called?: { name: string; plural: string }
}

export interface PlannedPlace {
  timeZone?: string
  languages?: { languages: string[]; language: string }
  /** The languages of a folder brought as it is that the place lacks, and that may be added or left out. */
  lacking?: string[]
  channels: NonNullable<SettingsFile['channels']>
  refused: Problem[]
}

/**
 * The channels that a zip adds, as they will be. Until they are there, each goes by its name after "new:", which no
 * channel's ID can be, so that the preview can read where an entry goes.
 */
export const channelsToBe = ({ channels }: PlannedPlace, codes: string[]): Channel[] =>
  channels.map(({ name, languages = [], formatted = true, removed = false }) => ({
    ...{ id: `${newChannel}${name}`, name, formatted, removed, marker: 0 },
    languages: languages.filter(each => codes.includes(each)),
  }))

/** The place's own files that can't be read, such as a type's. */
export type Unreadable = { path: string; mistakes: Problem[] }[]

// ---------------------------------------------------------------- the place

export async function planPlace(
  db: Database,
  person: Person,
  bundle: Bundle,
  empty: { types: boolean; entries: boolean },
  unreadable: Unreadable,
): Promise<PlannedPlace> {
  const place: PlannedPlace = { channels: [], refused: [] }
  if (!bundle.settings) return place
  const { settings, problems } = settingsIn((await bundle.zip.read(bundle.settings)).toString('utf8'))
  if (!settings) {
    unreadable.push({ path: bundle.settings.path, mistakes: problems })
    return place
  }
  const { brand } = person
  // A place with no entries yet takes the time zone of the one the zip came from, as the spec says, and one with no
  // types yet its languages in their order too, since nothing here is written in one yet.
  if (empty.entries && settings.time_zone && settings.time_zone !== brand.timeZone) {
    if (can(person.access, 'settings')) place.timeZone = settings.time_zone
    else
      place.refused.push({
        code: 'not_allowed',
        message: 'Only people who may change the settings can change the time zone.',
      })
  }
  const wanted = settings.languages ?? []
  const languages =
    empty.types && wanted.length
      ? { languages: wanted, language: settings.language ?? wanted[0]! }
      : {
          languages: [...brand.languages, ...wanted.filter(each => !brand.languages.includes(each))],
          language: brand.language,
        }
  const channels = await listChannels(db, brand.id)
  const added = (settings.channels ?? []).filter(each => !channels.some(one => plain(one.name) === plain(each.name)))
  const changes = languages.languages.join() !== brand.languages.join() || languages.language !== brand.language
  if ((changes || added.length) && !can(person.access, 'types'))
    place.refused.push({
      code: 'not_allowed',
      message: 'Only people who may change types can add languages and channels. Entries in them stay out.',
    })
  else {
    if (changes) place.languages = languages
    place.channels = added
  }
  return place
}

// ---------------------------------------------------------------- types

export async function planTypes(
  db: Database,
  person: Person,
  bundle: Bundle,
  all: StoredType[],
  unreadable: Unreadable,
  /** The list it was dropped on. Its type takes the zip's, when the zip holds one, and nothing else comes in. */
  into?: StoredType,
): Promise<PlannedType[]> {
  const keys = new Set([...bundle.types.keys(), ...bundle.content.map(each => each.type)])
  const channels = await listChannels(db, person.brand.id)
  const taken = all.map(each => each.key)
  const seen = all.filter(each => levelFor(person, each.id) !== 'none')
  const planned: PlannedType[] = []
  for (const key of keys) {
    const type: PlannedType = { key, refused: [], unknown: new Map() }
    planned.push(type)
    if (into && key !== into.key && keys.size > 1) {
      type.refused.push({ code: 'invalid_value', message: `This list holds ${into.plural.toLowerCase()} only.` })
      continue
    }
    const here = into ?? all.find(each => each.key === key && levelFor(person, each.id) !== 'none')
    if (here) {
      type.here = here
      if (levelFor(person, here.id) !== 'edit')
        type.refused.push({
          code: 'not_allowed',
          message: `You may only look at ${here.plural.toLowerCase()}, so none can come in.`,
        })
      continue
    }
    const file = bundle.types.get(key)
    if (!file) {
      type.refused.push({
        code: 'unknown_name',
        message: `There is no type "${key}" here, and the zip doesn't say what it is.`,
      })
      continue
    }
    const { type: read, problems } = typeIn((await bundle.zip.read(file)).toString('utf8'))
    if (!read) {
      unreadable.push({ path: file.path, mistakes: problems })
      type.refused.push({ code: 'invalid_value', message: "The file of its type can't be read." })
      continue
    }
    type.called = { name: read.name, plural: read.plural }
    if (!can(person.access, 'types')) {
      type.refused.push({ code: 'not_allowed', message: `Only people who may change types can make "${read.plural}".` })
      continue
    }
    // The key it had, unless anything here has it already, which only gives it another.
    const wanted = isKey(read.type) ? read.type : makeKey(read.name, '-').replace(/^[\d-]+/, '') || 'type'
    const free = freeKey(wanted, taken, '-')
    taken.push(free)
    // A link can lead only to types this person can see, so that one they can't is as if it weren't there.
    const input = inputOf(read, free, key, seen, channels)
    const made = await typeFrom(db, person, { ...input, channels: [] })
    if (made.problems.length) {
      unreadable.push({ path: file.path, mistakes: made.problems })
      type.refused.push({ code: 'invalid_value', message: "The file of its type can't be read." })
      continue
    }
    const id = bundle.newType(key)
    type.made = { input, type: { ...made.type, id, marker: 0 } as StoredType, read, path: file.path }
  }
  return planned
}

/** What makeType takes, from a type's file. Links to types that the zip makes are added once those exist. */
export function inputOf(
  read: TypeFile,
  key: string,
  zipKey: string,
  types: StoredType[],
  channels: { id: string; name: string }[],
): TypeInput {
  const target = (each: string) =>
    each === zipKey ? ['self'] : types.filter(one => one.key === each).map(one => one.id)
  return {
    key,
    name: read.name,
    plural: read.plural,
    icon: read.icon,
    color: read.color,
    private: read.private ?? false,
    guidance: read.guidance,
    languages: read.languages ?? false,
    language: read.language,
    ...(read.files ? { languageFiles: read.files } : {}),
    sending: read.sending ?? false,
    channels: (read.channels ?? []).flatMap(each => {
      const name = typeof each === 'string' ? each : each.name
      return channels.filter(one => plain(one.name) === plain(name)).map(one => ({ id: one.id }))
    }),
    calendar: read.calendar ?? false,
    dates: (read.dates ?? []).map(each => ({
      field: each.field,
      end: each.end ?? null,
      place: each.place ?? null,
      yearly: each.yearly ?? false,
    })),
    ...(read.lanes ? { lanes: read.lanes } : {}),
    fields: Object.entries(read.fields).map(([field, each]) => ({
      key: field,
      name: each.name,
      kind: each.kind,
      title: each.title ?? false,
      help: each.help ?? '',
      required: each.required ?? false,
      inList: each.in_list ?? false,
      hidden: false,
      running: each.running ?? false,
      perLanguage: each.per_language ?? false,
      shared: each.shared ?? false,
      ...(each.steps ? { steps: true } : {}),
      ...(each.many !== undefined ? { many: each.many } : {}),
      ...(each.unit !== undefined ? { unit: each.unit } : {}),
      ...(each.default !== undefined ? { default: each.default } : {}),
      ...(each.options
        ? {
            options: each.options.map(one =>
              typeof one === 'string' ? { name: one, hidden: false } : { name: one.name, hidden: true },
            ),
          }
        : {}),
      ...(each.to ? { to: [...new Set(each.to.flatMap(target))] } : {}),
    })),
  }
}

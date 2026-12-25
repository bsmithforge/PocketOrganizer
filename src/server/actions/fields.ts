// Changing what a field is, and deleting one with its values.

import { Refused } from '../../shared/errors.ts'
import { convert, inWords, isEmpty, partsOf } from '../../shared/fields/index.ts'
import { freeKey, plain } from '../../shared/keys.ts'
import {
  type Conversion,
  canConvert,
  canRun,
  type EntryType,
  type Kind,
  most,
  type Option,
  settingsOf,
} from '../../shared/types.ts'
import { needs, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { forgetCopies } from '../data/as-file.ts'
import { save } from '../data/database.ts'
import { addConversion, forgetField } from '../data/history.ts'
import { newId } from '../data/ids.ts'
import { mainLanguage } from '../data/languages.ts'
import { addItems, changeItem, clearRecords, newestOf, readRecords, type StoredItem } from '../data/log.ts'
import type { StoredField, StoredType } from '../data/types.ts'
import { clearField, type FieldValue, readField, titlesOf, writeField } from '../data/values.ts'
import type { Tools } from '../tools.ts'
import { removeUnused } from './files.ts'
import { findType, oneType, saveType } from './types.ts'

type Db = Tools['db']

const findField = (type: StoredType, id: string) => {
  const field = type.fields.find(each => each.id === id)
  if (!field) throw notFound()
  return field
}

export interface ConversionInput {
  kind: Kind
  unit?: string | undefined
  marker: number
  /** Only shows what would happen, unless this is true. */
  apply: boolean
}

/** Changes the kind of a field and converts its values, or shows what that would do. */
export async function convertField(
  { db }: Tools,
  person: Person,
  typeId: string,
  fieldId: string,
  input: ConversionInput,
): Promise<{ conversion: Conversion; type: EntryType }> {
  needs(person, 'types')
  return save(db, async db => {
    const type = await findType(db, person, typeId, 'edit')
    const from = findField(type, fieldId)
    if (from.title || !canConvert(from.kind, input.kind))
      throw new Refused({
        code: 'invalid_value',
        field: 'kind',
        message: from.title ? 'The title is always short text.' : `"${from.kind}" can't become "${input.kind}".`,
      })
    if (from.running && !canRun(input.kind))
      throw new Refused({
        code: 'is_running',
        field: 'kind',
        message: `"${from.name}" keeps every value, which long text can't. Switch that off first.`,
      })
    const zone = person.brand.timeZone
    const values = await readField(db, typeId, from)
    const records = (await readRecords(db, person.brand.id, typeId, from.id)).map(item => ({
      item,
      said: saidBy(item),
    }))
    // The value of a running field is a copy of its newest record.
    const all = [...(from.running ? [] : values), ...records.flatMap(each => each.said)]
    const to = targetField(from, input, all, zone)
    const make = (each: FieldValue) => ({ ...each, made: convert(each.value, from, to, zone) })
    const isKept = (each: Made) => !each.made || each.made.loses
    const results = (from.running ? [] : values).map(make)
    const kept = results.filter(isKept)
    // A record counts once, by the first thing it ever said that doesn't survive.
    const logged = records.flatMap(({ item, said }) => {
      const made = said.map(make)
      return made.length ? [{ item, result: made.find(each => !each.made) ?? made.find(isKept) ?? made[0]! }] : []
    })
    const keptRecords = logged.filter(each => isKept(each.result))
    const counted = [...results, ...logged.map(each => each.result)]
    const lost = counted.filter(isKept)

    if (input.apply) {
      const brand = person.brand.id
      const convertOne = (value: unknown) => ({
        value: isEmpty(value) ? undefined : convert(value, from, to, zone)?.value,
      })
      for (const { item } of logged) {
        const earlier = item.earlier.map(each => ({ ...each, ...convertOne(each.value) }))
        await changeItem(db, brand, item, to.kind, { ...item, ...convertOne(item.value) }, earlier)
      }
      const newest = async (field: StoredField) =>
        [...(await newestOf(db, { type: typeId }, field.id))]
          .filter(([, { value }]) => value !== undefined)
          .map(([entry, { value }]) => ({ entry, language: mainLanguage, value }))
      await clearField(db, typeId, from, { by: person.id })
      const converted = results.flatMap(({ made, ...each }) => (made ? [{ ...each, value: made.value }] : []))
      await writeField(db, to, from.running ? await newest(to) : converted)
      const fields = type.fields.map(each => (each.id === from.id ? to : each))
      if (lost.length) {
        // What didn't fit stays in a hidden field of the old kind, so nothing is lost.
        const old = beforeField(from, type.fields)
        const copies = keptRecords.map(({ item }) => ({ ...item, field: old, by: item.added.by.id, on: item.added.at }))
        await addItems(db, brand, copies)
        await writeField(db, old, from.running ? await newest(old) : kept)
        fields.push(old)
      }
      await addConversion(db, typeId, from, to)
      await saveType(db, person, { ...type, fields, marker: input.marker })
      const details = { from: from.kind, to: to.kind, kept: lost.length }
      await record(db, { action: 'field_converted', brand: person.brand.id, user: person.id, subject: typeId, details })
    }
    return {
      conversion: {
        fits: counted.length - lost.length,
        loses: lost.filter(each => each.made).length,
        fails: lost.filter(each => !each.made).length,
        examples: await examples(db, type, from, lost, zone),
      },
      type: await oneType({ db }, person, typeId),
    }
  })
}

type Made = FieldValue & { made: ReturnType<typeof convert> }

/** Everything that a record says, or said before it was corrected. */
const saidBy = ({ entry, value, earlier }: StoredItem): FieldValue[] =>
  [value, ...earlier.map(each => each.value)]
    .filter(each => !isEmpty(each))
    .map(value => ({ entry, language: mainLanguage, value }))

/** The same field, as the new kind. A choice gets an option for each different value there is. */
function targetField(
  from: StoredField,
  { kind, unit }: ConversionInput,
  values: FieldValue[],
  zone: string,
): StoredField {
  const { options, unit: _, default: start, steps: __, ...same } = from
  const to: StoredField = { ...same, kind, perLanguage: from.perLanguage || kind === 'rich_text' }
  if (kind === 'number' && unit) to.unit = unit
  if (kind === 'choice' || kind === 'choices') to.options = options ?? optionsFrom(from, kind, values, zone)
  // "now" only means something for dates.
  const now = start === 'now'
  const converted = start === undefined || now ? undefined : convert(start, from, to, zone)
  if (now && (kind === 'date' || kind === 'date_time')) to.default = start
  else if (converted && settingsOf[kind].includes('default')) to.default = converted.value
  return to
}

function optionsFrom(from: StoredField, kind: Kind, values: FieldValue[], zone: string): Option[] {
  const names = new Map<string, string>()
  for (const { value } of values) {
    const parts = partsOf(value, from, zone)
    // A single choice can't hold several, so those values make no options either.
    if (kind === 'choice' && parts.length > 1) continue
    for (const part of kind === 'choices'
      ? parts.flatMap(each => (from.kind === 'tags' ? each : each.split(/[,;\n]/)))
      : parts) {
      const name = part.trim()
      if (name && name.length <= most.name && !name.includes('\n') && !names.has(plain(name)))
        names.set(plain(name), name)
    }
  }
  if (names.size > most.options)
    throw new Refused({
      code: 'too_many_options',
      field: 'kind',
      most: most.options,
      message: `There are ${names.size} different values, and a choice can have up to ${most.options} options.`,
    })
  return [...names.values()].map(name => ({ id: newId(), name, hidden: false }))
}

function beforeField(from: StoredField, fields: StoredField[]): StoredField {
  const taken = fields.map(each => each.key)
  const key = freeKey(`${from.key.slice(0, 50)}_before`, taken, '_')
  const name = `${from.name.slice(0, most.name - 9)} (before)`
  return { ...from, id: newId(), key, name, hidden: true, required: false, inList: false }
}

/** A few entries that would lose something. Those that don't fit at all come first. */
async function examples(
  db: Db,
  type: StoredType,
  from: StoredField,
  kept: Made[],
  zone: string,
): Promise<Conversion['examples']> {
  if (!kept.length) return []
  const titles = await titlesOf(db, type.id, type.fields)
  return kept
    .toSorted((a, b) => Number(Boolean(a.made)) - Number(Boolean(b.made)))
    .slice(0, 10)
    .map(each => ({
      entry: titles.get(each.entry) ?? '',
      value: inWords(each.value, from, zone).slice(0, 100),
      loses: Boolean(each.made),
    }))
}

/** Deletes a hidden field and every value it has. This can't be undone. */
export async function deleteField(
  { db, files }: Tools,
  person: Person,
  typeId: string,
  fieldId: string,
  marker: number,
) {
  needs(person, 'types')
  needs(person, 'purge')
  await save(db, async db => {
    const type = await findType(db, person, typeId, 'edit')
    const field = findField(type, fieldId)
    if (!field.hidden)
      throw new Refused({
        code: 'not_hidden',
        message: 'Hide this field first. Its values can then be deleted for good.',
      })
    await clearField(db, typeId, field, 'for good')
    await clearRecords(db, { type: typeId }, fieldId, 'for good')
    await forgetCopies(db, { type: typeId })
    await forgetField(db, typeId, fieldId)
    // Its boards go back to the default lanes of the type.
    const { lanes, ...rest } = type
    const fields = type.fields.filter(each => each.id !== fieldId)
    await saveType(db, person, { ...rest, ...(lanes && lanes !== fieldId ? { lanes } : {}), fields, marker })
    await record(db, { action: 'field_deleted', brand: person.brand.id, user: person.id, subject: typeId })
  })
  await removeUnused(db, files)
}

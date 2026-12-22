// Turns the fields someone sends into the fields a type will have, or says everything that is wrong.

import type { Problem } from '../../shared/errors.ts'
import { findOption } from '../../shared/fields/choice.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { freeKey, isKey, makeKey, plain } from '../../shared/keys.ts'
import { sharedFirst } from '../../shared/sending.ts'
import { checkTranslations, isTranslated, mergeTranslations, type Translations } from '../../shared/translations.ts'
import { canRun, type Field, type Kind, type Option, settingsOf, variesFirst } from '../../shared/types.ts'
import { newId } from '../data/ids.ts'
import type { StoredField } from '../data/types.ts'

export interface FieldInput {
  id?: string | undefined
  key?: string | undefined
  name: string
  kind: Kind
  title: boolean
  help: string
  required: boolean
  steps?: boolean | undefined
  inList: boolean
  hidden: boolean
  running?: boolean | undefined
  perLanguage?: boolean | undefined
  shared?: boolean | undefined
  translations?: Translations | undefined
  default?: unknown
  options?:
    | { id?: string | undefined; name: string; hidden: boolean; translations?: Translations | undefined }[]
    | undefined
  unit?: string | undefined
  to?: string[] | undefined
  many?: boolean | undefined
}

/** Names that mean something else at the top of a Markdown file. */
const reserved = ['type', 'id', 'key', 'language', 'releases', 'log', 'extra']

export interface Circumstances {
  /** The fields as they are now. */
  before: StoredField[]
  /** The types this person can see. */
  types: string[]
  /** The options of a field that entries use. They are never dropped, only hidden. */
  usedOptions(field: StoredField): Promise<Set<string>>
  zone: string
  /** Those of the place, which translations can be in. */
  languages: string[]
  /** Whether the type sends, which new fields start shared for. */
  sending: boolean
}

export async function checkFields(inputs: FieldInput[], around: Circumstances) {
  const problems: Problem[] = []
  const wrong = (code: Problem['code'], field: string, message: string) => problems.push({ code, field, message })
  const { before } = around

  for (const { id, name } of before)
    if (!inputs.some(each => each.id === id))
      wrong('required', 'fields', `"${name}" is missing. To remove a field, send it with hidden set to true.`)

  const titles = inputs.filter(each => each.title)
  if (titles.length !== 1) wrong('invalid_value', 'fields', 'Exactly one field must be the title.')

  if (inputs.filter(each => each.steps && !each.hidden).length > 1)
    wrong('invalid_value', 'fields', 'Only one visible choice can show steps.')

  const keys = new Set([...reserved, ...before.map(each => each.key)])
  const seen = { ids: new Set<string>(), keys: new Set<string>(), names: new Set<string>() }
  const fields: StoredField[] = []
  for (const [i, input] of inputs.entries()) {
    const at = `fields.${i}`
    const old = before.find(each => each.id === input.id)
    if (input.id !== undefined && (!old || seen.ids.has(input.id)))
      wrong('invalid_value', `${at}.id`, 'There is no such field, or it is listed twice. Leave this out for a new one.')
    if (old && old.kind !== input.kind)
      wrong('invalid_value', `${at}.kind`, 'To change the kind of a field, convert it, so that its values change too.')
    if (input.title && (input.kind !== 'text' || input.hidden))
      wrong('invalid_value', `${at}.title`, 'The title must be short text, and not hidden.')
    if (input.running && (input.title || !canRun(input.kind)))
      wrong('invalid_value', `${at}.running`, "The title and long text can't keep every value.")
    if (input.steps && input.kind !== 'choice')
      wrong('invalid_value', `${at}.steps`, 'Only a single choice can show steps.')
    if (old) seen.ids.add(old.id)

    const key = input.key ?? old?.key ?? freeKey(makeKey(input.name, '_').replace(/^[\d_]+/, '') || 'field', keys, '_')
    if (!isKey(key))
      wrong('invalid_value', `${at}.key`, 'A key has small letters, digits, - and _, and starts with a letter.')
    else if (reserved.includes(key)) wrong('invalid_value', `${at}.key`, `"${key}" has another meaning in files.`)
    else if (seen.keys.has(key)) wrong('already_exists', `${at}.key`, 'Another field has this key.')
    seen.keys.add(key)
    keys.add(key)
    if (!input.hidden && seen.names.has(plain(input.name)))
      wrong('already_exists', `${at}.name`, 'Another field has this name.')
    if (!input.hidden) seen.names.add(plain(input.name))
    for (const problem of checkTranslations(input.translations, around.languages, `${at}.translations`))
      wrong(problem.code, problem.field!, problem.message)
    const translations = mergeTranslations(old?.translations, input.translations)

    const field: StoredField = {
      id: old?.id ?? newId(),
      key,
      name: input.name,
      kind: input.kind,
      title: input.title,
      help: input.help,
      // An entry needs a title to be found again.
      required: input.required || input.title,
      inList: input.inList || input.title,
      hidden: input.hidden,
      ...(input.steps ? { steps: true } : {}),
      ...(input.running ? { running: true } : {}),
      // A title is always looked up in the same place, so a field that becomes one moves there.
      // The log belongs to the whole entry, so a field that keeps every value is the same in every language.
      // Both are decided here, so that a type can be sent back as it was read.
      perLanguage:
        input.title || (!input.running && (input.perLanguage ?? old?.perLanguage ?? variesFirst(input.kind))),
      shared: input.shared ?? old?.shared ?? sharedFirst(input.kind, around.sending),
      ...(isTranslated(translations) ? { translations } : {}),
    }
    for (const setting of ['options', 'unit', 'to', 'many', 'default'] as const) {
      if (input[setting] === undefined) continue
      if (!settingsOf[input.kind].includes(setting))
        wrong('unknown_name', `${at}.${setting}`, `This kind of field has no "${setting}".`)
    }
    const has = (setting: (typeof settingsOf)[Kind][number]) => settingsOf[input.kind].includes(setting)
    if (has('options')) field.options = await checkOptions(input, old, around, at, wrong)
    if (has('unit') && input.unit) field.unit = input.unit
    if (has('many')) field.many = input.many ?? false
    if (has('to')) field.to = checkTargets(input, old, around, at, wrong)
    const start = has('default') ? checkDefault(input.default, field, around.zone) : undefined
    if (start === 'wrong') wrong('invalid_value', `${at}.default`, `The default must be ${rules[input.kind].expected}.`)
    else if (start !== undefined) field.default = start.value
    fields.push(field)
  }
  return { fields, problems }
}

type Wrong = (code: Problem['code'], field: string, message: string) => void

/** Options left out are dropped, or hidden if an entry uses them. Adding a hidden one again brings it back. */
async function checkOptions(
  input: FieldInput,
  old: StoredField | undefined,
  around: Circumstances,
  at: string,
  wrong: Wrong,
) {
  const before = old?.options ?? []
  const sent = input.options ?? before
  const names = new Set<string>()
  const ids = new Set<string>()
  const options: Option[] = sent.map(({ id, name, hidden, translations }, i) => {
    if (id !== undefined && (!before.some(each => each.id === id) || ids.has(id)))
      wrong('invalid_value', `${at}.options.${i}.id`, 'There is no such option, or it is listed twice.')
    if (!hidden && names.has(plain(name)))
      wrong('already_exists', `${at}.options.${i}.name`, 'Another option has this name.')
    if (!hidden) names.add(plain(name))
    const again = before.find(
      each => each.hidden && plain(each.name) === plain(name) && !sent.some(one => one.id === each.id && !one.hidden),
    )
    const known = id ?? again?.id ?? newId()
    ids.add(known)
    for (const problem of checkTranslations(translations, around.languages, `${at}.options.${i}.translations`))
      wrong(problem.code, problem.field!, problem.message)
    const translated = mergeTranslations(before.find(each => each.id === known)?.translations, translations)
    return { id: known, name, hidden, ...(isTranslated(translated) ? { translations: translated } : {}) }
  })
  // One that was brought back may also have been sent as hidden.
  const kept = options.filter((each, i) => options.findIndex(one => one.id === each.id) === i)
  const left = before.filter(each => !ids.has(each.id))
  if (!left.length) return kept
  const used = await around.usedOptions(old!)
  return [...kept, ...left.filter(each => used.has(each.id)).map(each => ({ ...each, hidden: true }))]
}

/** "self" is the type being made. "other" stands for types that this person can't see, and keeps them. */
function checkTargets(
  input: FieldInput,
  old: StoredField | undefined,
  around: Circumstances,
  at: string,
  wrong: Wrong,
) {
  const unseen = (old?.to ?? []).filter(each => !around.types.includes(each))
  return [...new Set(input.to ?? [])].flatMap((each, i) => {
    if (each === 'other' && unseen.length) return unseen
    if (each !== 'self' && !around.types.includes(each))
      wrong('invalid_value', `${at}.to.${i}`, 'There is no such type.')
    return [each]
  })
}

function checkDefault(value: unknown, field: Field, zone: string): { value: unknown } | 'wrong' | undefined {
  if (isEmpty(value)) return undefined
  // A fixed date would soon be out of date.
  if (field.kind === 'date' || field.kind === 'date_time') return value === 'now' ? { value } : 'wrong'
  // New options have no ID yet, so they can be given by name.
  const byName = (each: unknown) => (typeof each === 'string' && findOption(field, each)?.id) || each
  const named = !field.options ? value : Array.isArray(value) ? value.map(byName) : byName(value)
  const checked = rules[field.kind].check(named, field, zone)
  return isEmpty(checked) ? 'wrong' : { value: checked }
}

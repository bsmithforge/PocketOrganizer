import { plain } from '../keys.ts'
import { once } from '../once.ts'
import type { Field } from '../types.ts'
import { type Rules, sortText } from './rules.ts'

type Options = NonNullable<Field['options']>
const calledAs = (name: string) => plain(name).trim()
const none: Options = []

// Looked up here, since every file of a folder asks for one, and a folder can have thousands of both.
const byId = once((options: Options) => new Map<unknown, Options[number]>(options.map(each => [each.id, each])))
const byName = once((options: Options) => {
  const found = new Map<string, Options[number]>()
  for (const each of [...options].sort((a, b) => Number(a.hidden) - Number(b.hidden)))
    if (!found.has(calledAs(each.name))) found.set(calledAs(each.name), each)
  return found
})

/** Finds an option by what it is called. One that was removed only counts if no other fits. */
export const findOption = ({ options = none }: Pick<Field, 'options'>, name: string) =>
  byName(options).get(calledAs(name))
export const optionOf = ({ options = none }: Pick<Field, 'options'>, id: unknown) => byId(options).get(id)
const nameOf = (field: Field, id: string) => optionOf(field, id)?.name ?? ''

const unique = <T>(items: T[]) => [...new Set(items)]
const isOption = (field: Field, id: unknown) => optionOf(field, id) !== undefined

export const choice: Rules<string> = {
  expected: 'one of the options',
  check: (value, field) => (isOption(field, value) ? (value as string) : undefined),
  toText: (value, field) => nameOf(field, value),
  fromText: (text, field) => findOption(field, text)?.id,
}

export const choices: Rules<string[]> = {
  expected: 'a list of options',
  check: (value, field) =>
    Array.isArray(value) && value.every(each => isOption(field, each)) ? unique(value as string[]) : undefined,
  toText: (value, field) => value.map(each => nameOf(field, each)),
}

export const tags: Rules<string[]> = {
  expected: 'a list of up to 100 words, each with up to 50 characters',
  check: value => {
    if (!Array.isArray(value) || !value.every(each => typeof each === 'string')) return undefined
    const words = unique(value.map(each => each.replace(/\s+/g, ' ').trim()).filter(Boolean))
    return words.length <= 100 && words.every(each => each.length <= 50) ? words : undefined
  },
  toText: value => value,
  sort: value => sortText(value.join(', ')),
}

// What someone chose after looking at an import, checked before anything is saved. See import-bring.ts.

import { can } from '../../shared/access.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import type { ImportChoices } from '../../shared/imports.ts'
import { plain } from '../../shared/keys.ts'
import { most } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import type { Plan } from './import-plan.ts'
import type { PlannedType } from './import-types.ts'

/** For each type, what to do with each name it doesn't have, by the name in small letters. */
export type Chosen = Map<PlannedType, Map<string, 'type' | 'keep' | 'leave'>>

/**
 * Everything a clash or a name a type doesn't have waits for has to be chosen, and nothing else. While someone is still
 * choosing, a clash may wait.
 */
export function checkChoices(
  person: Person,
  plan: Plan,
  choices: Omit<ImportChoices, 'marker'>,
  { choosing = false }: { choosing?: boolean } = {},
): Chosen {
  const problems: Problem[] = []
  const wrong = (code: Problem['code'], field: string, message: string) => problems.push({ code, field, message })
  const chosen: Chosen = new Map()
  const given = choices.unknown ?? {}
  for (const type of plan.types) {
    const each = new Map<string, 'type' | 'keep' | 'leave'>()
    chosen.set(type, each)
    const said = Object.hasOwn(given, type.key) ? given[type.key]! : {}
    const asked = [...type.unknown.values()].map(one => one.name)
    for (const name of asked) {
      const picked = Object.hasOwn(said, name) ? said[name] : undefined
      const field = `unknown.${type.key}.${name}`
      if (!picked) wrong('required', field, `Say what to do with "${name}".`)
      else if (picked === 'type' && !can(person.access, 'types'))
        wrong(
          'not_allowed',
          field,
          'Only people who may change types can add a field. Keep it on the entries, or leave it out.',
        )
      else each.set(plain(name), picked)
    }
    const fields = type.here?.fields.length ?? type.made?.input.fields.length ?? 0
    const more = [...each.values()].filter(one => one === 'type').length
    if (more && fields + more > most.fields)
      wrong(
        'invalid_value',
        `unknown.${type.key}`,
        `A type can have up to ${most.fields} fields, and this one would have ${fields + more}. Keep some on the entries, or leave them out.`,
      )
    const names = new Set(asked)
    for (const name of Object.keys(said))
      if (!names.has(name)) wrong('unknown_name', `unknown.${type.key}.${name}`, `No entry has "${name}".`)
  }
  for (const key of Object.keys(given))
    if (!plan.types.some(each => each.key === key))
      wrong('unknown_name', `unknown.${key}`, 'There is no such type here.')
  // By the path of the file each clash is in, and then its part.
  const clashes = new Map<string, Set<string>>()
  for (const entry of plan.entries)
    for (const { clash, file = entry.path, part } of entry.is === 'changed' ? entry.changes : [])
      if (clash) clashes.set(file, (clashes.get(file) ?? new Set()).add(part))
  const keep = choices.keep ?? {}
  for (const [path, parts] of clashes)
    for (const part of choosing ? [] : parts)
      if (!Object.hasOwn(keep, path) || !Object.hasOwn(keep[path]!, part))
        wrong('required', `keep.${path}.${part}`, 'Choose which to keep: the file, or what is here.')
  for (const [path, said] of Object.entries(keep)) {
    const parts = clashes.get(path)
    if (!parts) wrong('unknown_name', `keep.${path}`, 'There is no such clash.')
    for (const part of parts ? Object.keys(said) : [])
      if (!parts!.has(part)) wrong('unknown_name', `keep.${path}.${part}`, 'There is no such clash.')
  }
  const missing = new Set(plan.missing.map(each => each.path))
  for (const path of choices.trash ?? [])
    if (!missing.has(path)) wrong('unknown_name', 'trash', `"${path}" isn't missing.`)
  for (const [key, said] of Object.entries(choices.past ?? {})) {
    const asks = plan.types.find(each => each.key === key)?.folder?.past
    if (!asks) wrong('unknown_name', `past.${key}`, 'Nothing is asked about where these were sent.')
    else
      for (const channel of Object.keys(said))
        if (!asks.some(each => each.id === channel))
          wrong('unknown_name', `past.${key}.${channel}`, 'There is no such channel.')
  }
  for (const [key, shape] of Object.entries(choices.shape ?? {})) {
    const type = plan.types.find(each => each.key === key)
    const { suggested, also } = type?.folder ?? {}
    const at = `shape.${key}`
    if (!suggested || !also) {
      wrong(
        'unknown_name',
        at,
        type ? 'This type is here already, so it is used as it is.' : 'There is no such type here.',
      )
      continue
    }
    for (const name of ['name', 'plural'] as const)
      if (shape[name] !== undefined && !shape[name].trim()) wrong('required', `${at}.${name}`, "This can't be empty.")
    const fields = new Map(suggested.fields.map(each => [each.key, each]))
    for (const [field, change] of Object.entries(shape.fields ?? {})) {
      const found = fields.get(field)
      if (!found && !also.names.has(field)) wrong('unknown_name', `${at}.fields.${field}`, 'There is no such field.')
      else if (found?.title && change.leave)
        wrong('invalid_value', `${at}.fields.${field}.leave`, "Each entry needs a name, so this can't be left out.")
      else if (found?.title && change.kind && change.kind !== 'text')
        wrong('invalid_value', `${at}.fields.${field}.kind`, 'A name is always text.')
      if (change.name !== undefined && !change.name.trim())
        wrong('required', `${at}.fields.${field}.name`, "This can't be empty.")
    }
    for (const folder of shape.leave ?? [])
      if (!also.folders.has(folder)) wrong('unknown_name', `${at}.leave`, `There is no folder "${folder}" in it.`)
  }
  if (problems.length) throw new Refused(...(problems as [Problem]))
  return chosen
}

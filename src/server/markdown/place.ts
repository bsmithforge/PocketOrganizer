// The place's settings and its types, as files of an export. Fields, options, channels and types are named in them
// as people and files name them, never by the IDs the app keeps, so that another install can read them.

import type { Problem } from '../../shared/errors.ts'
import type { Channel } from '../../shared/sending.ts'
import type { Condition, Order, Shape } from '../../shared/shape.ts'
import { splitFile } from '../../shared/text/file.ts'
import type { Field } from '../../shared/types.ts'
import type { StoredType } from '../data/types.ts'
import type { StoredView } from '../data/views.ts'
import { type Names, type Node, names, type Out, readTop, writeTop } from './yaml.ts'

/** A file of names at the top and words below, as every file of an export is. */
const fileOf = (top: Names, below = '') => `---\n${writeTop(top)}---\n${below.trim() ? `\n${below.trim()}\n` : ''}`

export interface PlaceSettings {
  timeZone: string
  language: string
  languages: string[]
}

/** settings.md: the time zone, the languages in order, and the channels, also those that were removed. */
export function writeSettings(place: PlaceSettings, channels: Channel[]) {
  return fileOf(
    names([
      ['time_zone', place.timeZone],
      ['language', place.language],
      ['languages', place.languages],
      [
        'channels',
        channels.length
          ? channels.map(each =>
              names([
                ['name', each.name],
                ['languages', each.languages.length ? each.languages : undefined],
                ['formatted', each.formatted],
                ['removed', each.removed || undefined],
              ]),
            )
          : undefined,
      ],
    ]),
  )
}

/** What a type file needs to know of everything else, to name it. */
export interface Naming {
  /** The key of each type that may be named, by its ID. Others are "other". */
  types: Map<string, string>
  channels: Channel[]
  /** What each entry is called in files, such as "person/jo-park", by its ID, for those that may be seen. */
  entries: Map<string, string>
  /** The name of each person, by their ID. */
  people: Map<string, string>
}

const optionName = (field: Field, id: unknown) =>
  typeof id === 'string' ? (field.options?.find(each => each.id === id)?.name ?? id) : id

function fieldOut(field: Field, naming: Naming): Names {
  const options = field.options?.map(each =>
    each.hidden
      ? names([
          ['name', each.name],
          ['hidden', true],
        ])
      : each.name,
  )
  const fallback = field.default
  const choices = field.kind === 'choice' || field.kind === 'choices'
  const value = choices
    ? Array.isArray(fallback)
      ? fallback.map(each => optionName(field, each))
      : optionName(field, fallback)
    : fallback
  return names([
    ['name', field.name],
    ['kind', field.kind],
    ['title', field.title || undefined],
    ['help', field.help || undefined],
    ['required', field.required || undefined],
    ['in_list', field.inList || undefined],
    ['running', field.running || undefined],
    ['per_language', field.perLanguage || undefined],
    ['shared', field.shared || undefined],
    ['default', value as Out | undefined],
    ['options', options?.length ? options : undefined],
    ['unit', field.unit || undefined],
    ['to', field.to?.length ? field.to.map(each => naming.types.get(each) ?? 'other') : undefined],
    ['many', field.many || undefined],
    ['steps', field.steps || undefined],
  ])
}

/** What a list is shaped by, named as a file would name it: a field by its key, and a channel by its name. */
function refOut(ref: string, type: StoredType, naming: Naming) {
  const field = type.fields.find(each => each.id === ref)
  if (field) return field.key
  const running = /^log:(.+)$/.exec(ref)
  if (running) return `log:${type.fields.find(each => each.id === running[1])?.key ?? running[1]}`
  const cell = /^channel:([^:]+):([^:]+)$/.exec(ref)
  if (cell) return `channel:${naming.channels.find(each => each.id === cell[1])?.name ?? cell[1]}:${cell[2]}`
  return ref
}

function conditionOut(condition: Condition, type: StoredType, naming: Naming): Names {
  const field = type.fields.find(each => each.id === condition.field)
  const named = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(named)
    if (typeof value !== 'string') return value
    if (field?.kind === 'choice' || field?.kind === 'choices') return optionName(field, value)
    if (field?.kind === 'link') return naming.entries.get(value) ?? 'other'
    if (condition.field === 'entry:added_by' || condition.field === 'entry:changed_by')
      return naming.people.get(value) ?? value
    return value
  }
  return names([
    ['field', refOut(condition.field, type, naming)],
    ['is', condition.is],
    ['value', condition.value === undefined ? undefined : (named(condition.value) as Out)],
  ])
}

const orderOut = (order: Order, type: StoredType, naming: Naming) =>
  names([
    ['field', refOut(order.field, type, naming)],
    ['down', order.down || undefined],
  ])

function shapeOut(shape: Shape, type: StoredType, naming: Naming): Names {
  return names([
    ['display', shape.display],
    ['match', shape.match === 'any' ? 'any' : undefined],
    [
      'conditions',
      shape.conditions.length ? shape.conditions.map(each => conditionOut(each, type, naming)) : undefined,
    ],
    ['sort', shape.sort.length ? shape.sort.map(each => orderOut(each, type, naming)) : undefined],
    ['group', shape.group ? orderOut(shape.group, type, naming) : undefined],
    ['columns', shape.columns?.map(each => refOut(each, type, naming))],
    ['lanes', shape.lanes ? refOut(shape.lanes, type, naming) : undefined],
  ])
}

/**
 * types/<key>.md: a type as the spec's "A type" writes it, with its saved views and where its entries were put on its
 * boards, by their short names. Fields that were removed are left out, with their values. Its guidance is below.
 */
export function writeType(
  type: StoredType,
  { views, board }: { views: StoredView[]; board: [key: string, place: string][] },
  naming: Naming,
) {
  const fields = type.fields.filter(each => !each.hidden)
  const keyOf = (id: string | undefined) => (id ? type.fields.find(each => each.id === id)?.key : undefined)
  const channel = (id: string) => naming.channels.find(each => each.id === id)?.name ?? id
  return fileOf(
    names([
      ['type', type.key],
      ['name', type.name],
      ['plural', type.plural],
      ['icon', type.icon],
      ['color', type.color],
      ['private', type.private || undefined],
      ['languages', type.languages || undefined],
      ['language', type.language],
      ['files', type.languages ? type.languageFiles : undefined],
      ['sending', type.sending || undefined],
      [
        'channels',
        type.channels.length
          ? type.channels.map(each =>
              each.since
                ? names([
                    ['name', channel(each.id)],
                    ['since', each.since],
                  ])
                : channel(each.id),
            )
          : undefined,
      ],
      ['calendar', type.calendar || undefined],
      [
        'dates',
        type.dates.length
          ? type.dates.map(each =>
              names([
                ['field', keyOf(each.field)],
                ['end', keyOf(each.end)],
                ['place', keyOf(each.place)],
                ['yearly', each.yearly || undefined],
              ]),
            )
          : undefined,
      ],
      ['lanes', keyOf(type.lanes)],
      ['fields', names(fields.map(each => [each.key, fieldOut(each, naming)]))],
      [
        'views',
        views.length
          ? views.map(each =>
              names([
                ['name', each.name],
                ['shared', each.shared || undefined],
                ['shape', shapeOut(each.shape, type, naming)],
              ]),
            )
          : undefined,
      ],
      ['board', board.length ? names(board) : undefined],
    ]),
    type.guidance,
  )
}

// ---------------------------------------------------------------- reading

/** What a file of the place says at its top, as plain values, and the words below it, such as a type's guidance. */
export function readPlaceFile(given: string): { top: unknown; node?: Node; below: string; problems: Problem[] } {
  const file = given.replace(/\r\n?/g, '\n')
  const { fields, text } = splitFile(file)
  if (!fields)
    return {
      top: {},
      below: text,
      problems: [
        {
          code: 'invalid_value',
          line: 1,
          message: 'Its fields are missing: they go at its top, between lines with "---".',
        },
      ],
    }
  const inside = fields.replace(/^\uFEFF?---[ \t]*\n?/, '').replace(/(?:^|\n)---[ \t]*\n?$/, '')
  const read = readTop(inside, 2)
  if (!read.top) return { top: {}, below: text.trim(), problems: read.problems }
  return { top: objectOf(read.top), node: read.top, below: text.trim(), problems: read.problems }
}

const objectOf = (node: Node): unknown =>
  node.is === 'value'
    ? node.value
    : node.is === 'list'
      ? node.items.map(objectOf)
      : Object.fromEntries(node.pairs.map(each => [each.name, objectOf(each.node)]))

/** The line of what is at this path, such as ["fields", "weight", "kind"], or of the nearest part of it there is. */
export function lineOf(node: Node | undefined, path: PropertyKey[]): number {
  let line = node?.line ?? 2
  let at = node
  for (const step of path) {
    const next: Node | undefined =
      at?.is === 'names'
        ? at.pairs.find(each => each.name === step)?.node
        : at?.is === 'list' && typeof step === 'number'
          ? at.items[step]
          : undefined
    if (!next) break
    line = at?.is === 'names' ? (at.pairs.find(each => each.name === step)?.line ?? next.line) : next.line
    at = next
  }
  return line
}

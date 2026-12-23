// Where a file or a web address that was dropped or pasted on an entry's page fits.

import { isEmpty } from '../../shared/fields/index.ts'
import type { Field } from '../../shared/types.ts'

export interface Place {
  /** Where its value is kept: the ID of a field of the type, or "extra." and the ID of one of the entry's own. */
  part: string
  name: string
  /** Holds several, so what comes is added to what is there. */
  many: boolean
}

type Own = { name: string; kind: string; value?: unknown; running?: boolean | undefined } | undefined

/**
 * The fields of this kind that have room for so many: one that holds several, or an empty one for one. A field that
 * keeps every value with its date, or that is taken out of the type, is no place for it.
 */
export function placesFor(
  kind: 'file' | 'url',
  count: number,
  fields: Pick<Field, 'id' | 'name' | 'kind' | 'many' | 'hidden' | 'running'>[],
  extras: readonly (readonly [string, Own])[],
  valueIn: (part: string) => unknown,
): Place[] {
  const fits = (many: boolean, value: unknown) => many || (count === 1 && isEmpty(value))
  return [
    ...fields
      .filter(each => each.kind === kind && !each.hidden && !each.running)
      .map(each => ({ part: each.id, name: each.name, many: kind === 'file' && Boolean(each.many) }))
      .filter(each => fits(each.many, valueIn(each.part))),
    // A field of the entry's own holds several files, like the line that shows it.
    ...extras.flatMap(([part, own]) =>
      own && own.kind === kind && !own.running && fits(kind === 'file', own.value)
        ? [{ part, name: own.name, many: kind === 'file' }]
        : [],
    ),
  ]
}

/** A web address on its own, as it is pasted or dragged from another page. */
export function addressIn(text: string) {
  const address = text.trim()
  const parsed = /\s/.test(address) ? null : URL.parse(address)
  return parsed && /^https?:$/.test(parsed.protocol) ? address : undefined
}

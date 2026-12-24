// Where a date starts and where it ends belong together, as the type's dates pair them.

import { isWhen, moveEnd } from '../../shared/fields/date.ts'
import type { EntryType } from '../../shared/types.ts'

/** For a field where a date ends: the field where it starts. */
export const startFor = (type: Pick<EntryType, 'dates'>, end: string) =>
  type.dates.find(each => each.end === end)?.field

/** What a field where a date ends begins from when it is added: the value where that date starts. */
export const beginsFrom = (type: Pick<EntryType, 'dates'>, field: string, read: (part: string) => unknown) => {
  const start = startFor(type, field)
  return start && read(start)
}

/** For a field where a date starts: the field where it ends. */
export const endFor = (type: Pick<EntryType, 'dates'>, start: string) =>
  type.dates.find(each => each.field === start)?.end

/** Changes a value. When that is where a date starts, where it ends moves along, so that it lasts as long as before. */
export const withEnd =
  (type: Pick<EntryType, 'dates'>, read: (part: string) => unknown, change: (part: string, value: unknown) => void) =>
  (part: string, value: unknown) => {
    const end = endFor(type, part)
    const [was, last] = [read(part), end && read(end)]
    change(part, value)
    if (end && isWhen(was) && isWhen(value) && isWhen(last)) change(end, moveEnd(was, value, last))
  }

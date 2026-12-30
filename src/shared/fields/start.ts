import type { Field } from '../types.ts'
import { localTime } from './date.ts'

type Start = Pick<Field, 'kind' | 'default' | 'options'>

/** What a field of a new entry starts with. "now" becomes the day or moment it is added. */
export function startValue({ kind, default: start, options }: Start, zone: string, now = new Date()): unknown {
  if (options) {
    // An option may have been removed since it became the default.
    const left = [start ?? []].flat().filter(each => options.some(({ id, hidden }) => id === each && !hidden))
    return Array.isArray(start) && left.length ? left : left[0]
  }
  if (start !== 'now') return start
  if (kind === 'date_time') {
    // Nobody means a number of seconds.
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
    return { at: minute.toISOString(), zone }
  }
  return kind === 'date' ? localTime(now.toISOString(), zone).slice(0, 10) : start
}

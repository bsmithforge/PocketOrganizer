// Where entries are on the boards of their type. One order for each type, shared by every board of it and by
// everyone. Putting an entry somewhere writes only that entry: its place is text that sorts between its neighbors.
// An entry that was never put anywhere is where its ID puts it, newest first, so new ones come first.

import { Refused } from '../../shared/errors.ts'
import type { Person } from '../access.ts'
import { placeBelow, placeOf } from '../data/order.ts'
import type { Tools } from '../tools.ts'

type Db = Tools['db']

/**
 * The digits of a place, in the order their characters sort. IDs are written with them too, so that a place can
 * be between two entries that were never put anywhere.
 */
const digits = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/**
 * Text that sorts after one and before another, or after it with nothing above. Neither may end with the lowest
 * digit, and nor does what comes back, so that there is always room between two.
 */
export function between(below: string, above: string | null): string {
  let start = ''
  let limit = above
  for (let i = 0; ; i++) {
    const low = digits.indexOf(below[i] ?? digits[0]!)
    const high = limit === null ? digits.length : i < limit.length ? digits.indexOf(limit[i]!) : -1
    if (low < 0 || high < 0 || low > high) throw new Error(`No place between "${below}" and "${above}"`)
    if (low === high) {
      start += digits[low]
      continue
    }
    if (high - low > 1) return start + digits[Math.ceil((low + high) / 2)]
    // Nothing fits between them here, so it goes on from the lower one, with nothing above it any more.
    start += digits[low]
    limit = null
  }
}

const noNeighbor = () =>
  new Refused({ code: 'invalid_value', field: 'place.after', message: 'There is no such entry of this type here.' })

/** How long an ID is. A place after the start of one is above it, and below any ID that comes later. */
const idLength = 36

/** Where an entry goes when it is put right after another of its type, or first of all. */
export async function placeAfter(db: Db, person: Person, type: string, id: string, after: string | null) {
  if (after === id) throw noNeighbor()
  const above = after === null ? null : await placeOf(db, person.brand.id, type, after)
  if (above === undefined) throw noNeighbor()
  const below = await placeBelow(db, person.brand.id, type, above, id)
  if (above !== null) return between(below ?? '', above)
  // First of all is only just above the highest, so that entries added later still come first, as new ones do.
  const highest = below ?? id
  return highest.slice(0, idLength) + between(highest.slice(idLength), null)
}

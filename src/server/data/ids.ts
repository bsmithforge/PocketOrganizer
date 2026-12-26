import { createHash, randomUUIDv7 } from 'node:crypto'

let time = ''
let count = 0

/** A random ID that sorts by when it was made, also among those from the same millisecond. */
export function newId(): string {
  const id = randomUUIDv7()
  const now = id.slice(0, 13)
  count = now === time ? Math.min(count + 1, 0xfff) : 0
  time = now
  // 12 of the 74 random bits count upwards instead, as the standard for these IDs allows.
  return `${now}-7${count.toString(16).padStart(3, '0')}${id.slice(18)}`
}

/**
 * The ID something from elsewhere gets in a place, made from the place's ID and the one it had there. It is the same
 * each time the same thing is brought into the same place, and says nothing about which IDs are in use.
 */
export function idFrom(place: string, given: string): string {
  const hex = createHash('sha256').update(`${place}\n${given}`).digest('hex')
  const variant = ((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

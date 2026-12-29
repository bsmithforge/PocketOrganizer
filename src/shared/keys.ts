// Short names for files, addresses and the API, made from what people type.

// Letters that are more than a plain letter with an accent.
const letters: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }

/** Removes capitals and accents, so that "Élan" and "elan" count as the same. */
export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøłđðþı]/g, letter => letters[letter]!)

/** The longest that a short name can be. */
const longest = 60

/** "Arrival date" becomes "arrival_date". Empty if nothing in the name can be used. */
export function makeKey(name: string, between: '-' | '_') {
  const key = plain(name)
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, between)
    .slice(0, longest)
  return key.replace(/^[-_]+|[-_]+$/g, '')
}

/** Gives each key it is asked for once, adding a number if it is taken: "sam-lee" becomes "sam-lee-2". */
export function keyGiver(taken: Iterable<string>, between: '-' | '_') {
  const all = new Set(taken)
  // Where each key goes on counting, since thousands of notes can have the same name.
  const next = new Map<string, number>()
  return (key: string) => {
    let free = key
    let number = next.get(key) ?? 2
    while (all.has(free)) {
      const end = `${between}${number++}`
      free = key.slice(0, longest - end.length).replace(/[-_]+$/, '') + end
    }
    next.set(key, number)
    all.add(free)
    return free
  }
}

/** One key that isn't taken. To give many, ask one keyGiver for all of them. */
export const freeKey = (key: string, taken: Iterable<string>, between: '-' | '_') => keyGiver(taken, between)(key)

/** Starts with a letter, so that a key never looks like a number or an ID. */
export const isKey = (text: string) => isEntryKey(text) && /^[a-z]/.test(text)

/** Entries are named after their title, which can start with a digit. */
export const isEntryKey = (text: string) => /^[a-z0-9]+([-_][a-z0-9]+)*$/.test(text) && text.length <= longest

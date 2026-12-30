/** Whether two values that came from JSON are the same. One of the databases changes the order of names in them. */
export const same = (a: unknown, b: unknown) => inShort(a) === inShort(b)

/** A value as text that is the same for every value that is the same, to find it among many. */
export const inShort = (value: unknown) => JSON.stringify(sorted(value))

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, each]) => [name, sorted(each)]),
  )
}

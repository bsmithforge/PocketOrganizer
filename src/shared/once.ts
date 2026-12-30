/**
 * Works something out once for each list or type it is asked about, such as its fields by name, and keeps it for as
 * long as that is used. Only for what doesn't change once it is made.
 */
export function once<From extends object, Made>(work: (from: From) => Made) {
  const kept = new WeakMap<From, { made: Made }>()
  return (from: From): Made => {
    const had = kept.get(from) ?? { made: work(from) }
    kept.set(from, had)
    return had.made
  }
}

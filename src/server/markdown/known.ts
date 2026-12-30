// Which entry each name, path or ID in a file stands for. What many files share is looked in as it is, so that a
// folder of notes doesn't hold every name once for every note.

export interface Known {
  get(name: string): string | undefined
  /** Whether any of the names stands for this entry. */
  leadsTo(id: string): boolean
}

export function knownFrom(names: Map<string, string> = new Map()): Known {
  let ids: Set<string> | undefined
  return {
    get: name => names.get(name),
    leadsTo: id => {
      ids ??= new Set(names.values())
      return ids.has(id)
    },
  }
}

/** Looks in each of these, the first first. */
export const inTurn = (...all: Known[]): Known => ({
  get: name => {
    for (const each of all) {
      const id = each.get(name)
      if (id) return id
    }
    return undefined
  },
  leadsTo: id => all.some(each => each.leadsTo(id)),
})

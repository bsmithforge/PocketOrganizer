// Items of the story that belong together.

import type { StoryItem } from '../../shared/story.ts'
import { dayOf } from '../calendar/days.ts'

/** The day something happened on, by the clock here, or by the place's for where it went. */
export const dayAt = (at: string, zone?: string) => (at.includes('T') ? dayOf(at, zone) : at)

/** Changes by the same person on the same day, one after the other, are one item, such as "Changed Enclosure and Vet". */
export function together(items: StoryItem[], zone?: string) {
  const all: StoryItem[] = []
  for (const each of items) {
    const last = all.at(-1)
    const isSame =
      each.kind === 'edit' &&
      last?.kind === 'edit' &&
      !each.added &&
      !last.added &&
      last.by.id === each.by.id &&
      dayAt(last.at, zone) === dayAt(each.at, zone)
    // The newest is first, so what was changed before it comes first.
    if (isSame) all[all.length - 1] = { ...last, fields: [...new Set([...each.fields, ...last.fields])] }
    else all.push(each)
  }
  return all
}

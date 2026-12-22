// A search result and an entry on screen use the same fields for their line and picture.

import type { Carded } from './entries.ts'
import { isEmpty } from './fields/rules.ts'
import { type FileInfo, shownAs } from './files.ts'
import type { EntryType } from './types.ts'

type WithFields = Pick<EntryType, 'fields'>

export function summaryOf({ values }: Pick<Carded, 'values'>, type: WithFields) {
  return type.fields.filter(
    each => !each.hidden && each.inList && !each.title && each.kind !== 'file' && !isEmpty(values[each.key]),
  )
}

/** Only the picture, for where the rest of the card is already said, such as a table. */
export function pictureOf(entry: Pick<Carded, 'values' | 'files' | 'extra'>, type: WithFields): { picture?: FileInfo } {
  const ids = [
    ...type.fields.filter(each => each.kind === 'file' && !each.hidden).map(each => entry.values[each.key]),
    ...entry.extra.filter(each => each.kind === 'file').map(each => each.value),
  ].flatMap(value => (Array.isArray(value) ? (value as string[]) : []))
  for (const id of ids) {
    const file = entry.files.find(each => each.id === id)
    if (file && shownAs(file.type) === 'picture') return { picture: file }
  }
  return {}
}

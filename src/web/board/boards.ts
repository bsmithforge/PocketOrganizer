// Which boards someone can see. Light, because the menu asks on every screen.

import type { EntryType, Field } from '../../shared/types.ts'
import type { Shape, View } from '../../shared/views.ts'

/** The fields whose options can be the lanes of a board. */
export const choicesOf = (type: EntryType) => type.fields.filter(each => !each.hidden && each.kind === 'choice')

/**
 * The field a board's lanes are, as the server chooses it: the one the board asked for, or else the type's, or else
 * the one shown as steps, or else the first.
 */
export function laneFieldOf(type: EntryType, { lanes }: Shape): Field | undefined {
  const choices = choicesOf(type)
  const asked = lanes ?? type.lanes
  return (
    (asked === undefined ? undefined : choices.find(each => each.id === asked || each.key === asked)) ??
    choices.find(each => each.steps) ??
    choices[0]
  )
}

export interface SavedBoard {
  type: EntryType
  view: View
}

/** Every view shown as a board, of a type that still has a field for its lanes, in the order of the menu. */
export const boardsOf = (types: EntryType[], views: View[]): SavedBoard[] =>
  types.flatMap(type =>
    choicesOf(type).length
      ? views.filter(view => view.type === type.id && view.shape.display === 'board').map(view => ({ type, view }))
      : [],
  )

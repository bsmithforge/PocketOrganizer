// Which boards someone can see. Light, because the menu asks on every screen.

import type { EntryType, Field } from '../../shared/types.ts'
import type { Shape, View } from '../../shared/views.ts'

/** The fields whose options can be the lanes of a board. */
export const choicesOf = (type: EntryType) => type.fields.filter(each => !each.hidden && each.kind === 'choice')

/** The field a board's lanes are, as the server chooses it: the one asked for, or else steps, or else the first. */
export const laneFieldOf = (choices: Field[], { lanes }: Shape) =>
  (lanes === undefined ? undefined : choices.find(each => each.id === lanes || each.key === lanes)) ??
  choices.find(each => each.steps) ??
  choices[0]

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

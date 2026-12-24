// A card on the home screen's board can't move there. Trying to opens the full board, where it goes on.

export interface Pick {
  /** The view of the board. */
  view: string
  entry: string
  /** Picked up, or moved to the lane after or before it, or a spot up or down in its lane. */
  how: 'hold' | 'ahead' | 'back' | 'up' | 'down'
  /** A pointer can't go on with what it started, so it then chooses the lane. */
  by: 'keys' | 'pointer'
}

let waiting: Pick | undefined

export const pickOnArrival = (pick: Pick) => {
  waiting = pick
}

/** The card to go on with on this board, until the board has shown. */
export const pickFor = (view: string) => (waiting?.view === view ? waiting : undefined)

export const forgetPick = () => {
  waiting = undefined
}

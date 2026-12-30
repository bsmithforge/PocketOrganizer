// Long work lets everyone else have a turn, since the app does one thing at a time.

import { setImmediate as soon } from 'node:timers/promises'

/** The most milliseconds that work goes on before others get a turn. */
const mostAtOnce = 50

/** Twice, since the first can come before anything that arrived meanwhile is even looked at. */
export async function othersTurn() {
  await soon()
  await soon()
}

/** To call often during long work. `then` gets the time after each turn, to stop what takes too long. */
export function inTurns(then?: (now: number) => void) {
  let since = Date.now()
  return async () => {
    if (Date.now() - since < mostAtOnce) return
    await othersTurn()
    since = Date.now()
    then?.(since)
  }
}

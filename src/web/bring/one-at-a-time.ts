/**
 * Does something one at a time. Asked for again while it is busy, it is done once more afterwards, however often that
 * was, so that the last time always sees the newest. "onBusy" hears when it starts and when all of it is done.
 */
export function oneAtATime(work: () => Promise<void>, onBusy: (isBusy: boolean) => void) {
  let isBusy = false
  let isWanted = false
  return async () => {
    isWanted = true
    if (isBusy) return
    isBusy = true
    onBusy(true)
    try {
      while (isWanted) {
        isWanted = false
        await work()
      }
    } finally {
      isBusy = false
      onBusy(false)
    }
  }
}

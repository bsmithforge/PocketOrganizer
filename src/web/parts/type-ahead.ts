// A search that opens from a button. Its box has to take the very next key, or the first letters typed straight
// after pressing the button are lost.

import { type KeyboardEvent, useRef, useState } from 'react'
import { goTo } from './go-to.ts'

/**
 * Whether the search is open, and opening it with the focus in its box at once. That needs the box to be there
 * already, with its popup kept in the page while it is closed. Otherwise use focusOnArrival as well.
 */
export function useSearch(onClose: () => void, opened = false) {
  const [open, setOpen] = useState(opened)
  const box = useRef<HTMLInputElement>(null)
  const closed = useRef(0)
  /** Opens or closes it, and says whether it did. */
  const change = (next: boolean, why?: { event?: Event }) => {
    // A press opens it a frame later, and on a busy page what was typed meanwhile may have opened it, chosen and
    // closed it already. Opening again then would take the next keys from the line that was chosen.
    if (next && why?.event && why.event.timeStamp < closed.current) return false
    if (!next) {
      closed.current = performance.now()
      setOpen(false)
      onClose()
      return true
    }
    goTo(
      () => setOpen(true),
      () => {
        const length = box.current?.value.length ?? 0
        box.current?.setSelectionRange(length, length)
        return box.current
      },
    )
    return true
  }
  return { open, change, box }
}

/** Typing on the button opens the search with what was typed. */
export const typeAhead = (text: string, add: (text: string) => void) => (event: KeyboardEvent) => {
  const { key, ctrlKey, metaKey, altKey } = event
  // Space and Enter press the button, as long as nothing was typed.
  if (key.length !== 1 || ctrlKey || metaKey || altKey || (key === ' ' && !text)) return
  event.preventDefault()
  add(text + key)
}

/** Moves the focus into a box that comes a moment after it was asked for, after what was typed. */
export function focusOnArrival(box: HTMLInputElement | null) {
  if (!box || box === document.activeElement) return
  box.focus()
  box.setSelectionRange(box.value.length, box.value.length)
}

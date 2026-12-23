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
  const change = (next: boolean) => {
    if (!next) {
      setOpen(false)
      onClose()
      return
    }
    goTo(
      () => setOpen(true),
      () => {
        const length = box.current?.value.length ?? 0
        box.current?.setSelectionRange(length, length)
        return box.current
      },
    )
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

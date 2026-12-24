// Moving a card with a mouse, a pen or a finger. A mouse moves it once it has gone a few pixels. A finger first holds
// it a moment, because moving at once is how a phone scrolls. A copy of the card follows the pointer, and the lane
// under it is marked, with a line where it would go among the cards. Escape puts it back.

import { type RefObject, useEffect, useRef } from 'react'

interface Options {
  /** What holds the board and the names of its lanes. */
  area: RefObject<HTMLElement | null>
  enabled: boolean
  /** Whether it goes to a spot among the cards of a lane. A board with a sort of its own puts it there itself. */
  spots?: boolean
  onStart?: (id: string) => void
  /**
   * Where it was dropped: the key of a lane, or nothing when it was put back, and how many of the lane's other
   * cards come before it.
   */
  onDrop?: (id: string, lane: string | undefined, spot: number) => void
  /** Instead of carrying the card, where it can't move, such as on the home screen. */
  onLift?: (id: string) => void
}

interface Drag {
  id: string
  card: HTMLElement
  pointer: number
  touch: boolean
  x: number
  y: number
  timer?: ReturnType<typeof setTimeout>
  /** Once it moves. */
  copy?: HTMLElement
  dx: number
  dy: number
  lane?: string | undefined
  spot: number
}

/** A finger holds a card this long before it moves, and moving further before then is scrolling. */
const hold = 450
const slack = { mouse: 5, finger: 10 }
/** How near an edge the board scrolls by itself, and how fast. */
const edge = 48
const speed = 14

export const lessMovement = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** How many of the cards of a lane, apart from one, come before a point. Their middle is above it. */
export function spotIn(lane: HTMLElement, y: number, apart: string) {
  const cards = [...lane.querySelectorAll<HTMLElement>('[data-id]')].filter(each => each.dataset.id !== apart)
  const at = cards.findIndex(each => {
    const box = each.getBoundingClientRect()
    return y < box.top + box.height / 2
  })
  return { spot: at < 0 ? cards.length : at, before: cards[at] }
}

export function useDrag({ area, enabled, spots = false, onStart, onDrop, onLift }: Options) {
  const heard = useRef({ onStart, onDrop, onLift })
  heard.current = { onStart, onDrop, onLift }

  useEffect(() => {
    if (!enabled) return
    let drag: Drag | undefined
    let justDropped = false
    const board = () => area.current?.querySelector<HTMLElement>('[data-slot="board"]')
    const marked = () => area.current?.querySelectorAll<HTMLElement>('[data-over], [data-drop]') ?? []

    const start = () => {
      if (!drag) return
      const { card, id } = drag
      if (heard.current.onLift) {
        drag = undefined
        navigator.vibrate?.(10)
        heard.current.onLift(id)
        return
      }
      const box = card.getBoundingClientRect()
      drag.dx = drag.x - box.left
      drag.dy = drag.y - box.top
      const copy = card.cloneNode(true) as HTMLElement
      for (const each of copy.querySelectorAll('[id]')) each.removeAttribute('id')
      copy.setAttribute('aria-hidden', 'true')
      copy.dataset.copy = ''
      Object.assign(copy.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` })
      document.body.append(copy)
      drag.copy = copy
      card.dataset.lifted = ''
      area.current?.setAttribute('data-dragging', '')
      // Snapping would fight the board scrolling by itself.
      const scroller = board()
      if (scroller) scroller.style.scrollSnapType = 'none'
      navigator.vibrate?.(10)
      heard.current.onStart?.(drag.id)
      requestAnimationFrame(scroll)
    }

    const follow = (x: number, y: number) => {
      if (!drag?.copy) return
      drag.x = x
      drag.y = y
      const under = document.elementFromPoint(x, y)
      const lane = under?.closest<HTMLElement>('[data-lane]')
      const inArea = lane && area.current?.contains(lane) ? lane : undefined
      // Over the names of the lanes, the copy gets small and moves below the finger, so that the name shows.
      const small = inArea?.dataset.slot === 'lane-chip'
      const { copy } = drag
      copy.toggleAttribute('data-small', small)
      const width = copy.offsetWidth * 0.72
      copy.style.left = `${small ? Math.max(8, Math.min(x - 24, innerWidth - width - 8)) : x - drag.dx}px`
      copy.style.top = `${small ? y + 28 : y - drag.dy}px`
      // Within a lane, a line shows which cards it would go between.
      const among = inArea && !small && spots ? spotIn(inArea, y, drag.id) : undefined
      const line = among && (among.before ?? inArea)
      for (const each of marked()) {
        if (each !== inArea) delete each.dataset.over
        if (each !== line) delete each.dataset.drop
      }
      if (inArea) inArea.dataset.over = ''
      if (line) line.dataset.drop = among.before ? 'before' : 'end'
      drag.lane = inArea?.dataset.lane
      drag.spot = among?.spot ?? 0
    }

    const scroll = () => {
      if (!drag?.copy) return
      const scroller = board()
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        const across = drag.y >= box.top && drag.y <= box.bottom
        if (across && drag.x < box.left + edge) scroller.scrollLeft -= speed
        else if (across && drag.x > box.right - edge) scroller.scrollLeft += speed
        if (drag.y < 70) scrollBy(0, -12)
        else if (drag.y > innerHeight - 40) scrollBy(0, 12)
      }
      requestAnimationFrame(scroll)
    }

    const end = (drop: boolean) => {
      if (!drag) return
      const { id, card, copy, lane, spot, timer } = drag
      clearTimeout(timer)
      drag = undefined
      if (!copy) return
      copy.remove()
      delete card.dataset.lifted
      area.current?.removeAttribute('data-dragging')
      const scroller = board()
      if (scroller) scroller.style.scrollSnapType = ''
      for (const each of marked()) {
        delete each.dataset.over
        delete each.dataset.drop
      }
      justDropped = true
      setTimeout(() => {
        justDropped = false
      }, 60)
      heard.current.onDrop?.(id, drop ? lane : undefined, spot)
    }

    const onDown = (event: PointerEvent) => {
      const target = event.target as Element
      const card = target.closest?.<HTMLElement>('[data-movable]')
      if (!card || event.button !== 0 || !area.current?.contains(card) || target.closest('input, button')) return
      const id = card.closest<HTMLElement>('[data-id]')?.dataset.id
      if (!id) return
      const touch = event.pointerType === 'touch'
      drag = { id, card, pointer: event.pointerId, touch, x: event.clientX, y: event.clientY, dx: 0, dy: 0, spot: 0 }
      if (touch) drag.timer = setTimeout(start, hold)
    }
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return
      if (!drag.copy) {
        const far = Math.hypot(event.clientX - drag.x, event.clientY - drag.y)
        if (drag.touch) {
          // Moving before the hold is up is scrolling.
          if (far > slack.finger) {
            clearTimeout(drag.timer)
            drag = undefined
          }
          return
        }
        if (far < slack.mouse) return
        start()
      }
      event.preventDefault()
      follow(event.clientX, event.clientY)
    }
    const onUp = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.pointer) end(true)
    }
    const onCancel = () => end(false)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag?.copy) return
      event.preventDefault()
      event.stopPropagation()
      end(false)
    }
    // A card that was just dropped isn't opened, and the page doesn't scroll under a finger that drags.
    const onClick = (event: MouseEvent) => {
      if (!justDropped) return
      event.preventDefault()
      event.stopPropagation()
    }
    const onTouch = (event: TouchEvent) => {
      if (drag?.copy) event.preventDefault()
    }
    const onMenu = (event: Event) => {
      if (drag || (event.target as Element).closest?.('[data-movable]')) event.preventDefault()
    }
    const onNativeDrag = (event: DragEvent) => {
      if (area.current?.contains(event.target as Node)) event.preventDefault()
    }
    const listeners = [
      ['pointerdown', onDown],
      ['pointermove', onMove],
      ['pointerup', onUp],
      ['pointercancel', onCancel],
      ['keydown', onKey],
      ['click', onClick],
      ['contextmenu', onMenu],
      ['dragstart', onNativeDrag],
    ] as const
    for (const [name, listener] of listeners) document.addEventListener(name, listener as EventListener, true)
    document.addEventListener('touchmove', onTouch, { passive: false })
    return () => {
      end(false)
      for (const [name, listener] of listeners) document.removeEventListener(name, listener as EventListener, true)
      document.removeEventListener('touchmove', onTouch)
    }
  }, [enabled, spots, area])
}

// Moving cards between lanes. A move changes the lane's field of its entry the usual way: with its version marker,
// its history and the warning when someone else changed it meanwhile, then the one notice with Undo.

import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isLater, type ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { current } from '../entry/draft.ts'
import { isSaved, type Saver } from '../entry/saver.ts'
import { refreshLists } from '../entry/trash.tsx'
import { afterSave, saverFor, serverFor } from '../list/in-place.ts'
import { dismiss, isNoticed, notify } from '../parts/notice.tsx'
import { isCounted, type Moved } from './lanes.ts'

interface Board {
  type: EntryType
  field: Field
  language: string | undefined
  /** The lanes there are, by the IDs of their options. Any other value is in Unassigned. */
  lanes: string[]
  /** When the board last arrived from the server. */
  updated: number
  laneName: (lane: string | null) => string
  /** Says something to a screen reader. */
  say: (text: string) => void
  /** Puts the focus on a card once it shows. */
  focus: (id: string) => void
}

const idle = (saver: Saver) => isSaved(saver.state()) && saver.state().doing === 'nothing'

/** Whether the focus is on a card, or nowhere, as after a notice that had it went away. */
const hasFocus = (id: string) => {
  const now = document.activeElement
  return !now || now === document.body || now.closest(`[data-id="${CSS.escape(id)}"]`) !== null
}

export function useMoves(board: Board) {
  const { t } = useTranslation()
  const { type, field, language, lanes, laneName, say, focus } = board
  const [moves, setMoves] = useState<ReadonlyMap<string, Moved>>(new Map())
  // Undo can come after the board is gone, so what it needs doesn't wait for a new render.
  const latest = useRef(moves)
  const updated = useRef(board.updated)
  updated.current = board.updated
  const savers = useRef(new Map<string, Saver>())
  /** Where the moves of a card that join in one notice started. */
  const firsts = useRef(new Map<string, string | null>())

  const put = (id: string, change: (move: Moved | undefined) => Moved) => {
    latest.current = new Map(latest.current).set(id, change(latest.current.get(id)))
    setMoves(latest.current)
  }
  const laneOf = (entry: ListedEntry) => {
    const value = entry.values[field.key]
    return typeof value === 'string' && lanes.includes(value) ? value : null
  }
  const title = (entry: ListedEntry) => entry.title || t('entry.untitled')
  const withLane = (entry: ListedEntry, lane: string | null): ListedEntry => {
    const { [field.key]: _, ...values } = entry.values
    return { ...entry, values: lane === null ? values : { ...values, [field.key]: lane } }
  }

  /** What is known of an entry: what the board has, or what was moved here, whichever is later. */
  const known = (entry: ListedEntry) => {
    const move = latest.current.get(entry.id)
    return move && !isLater(entry.marker, move.entry.marker) ? move : undefined
  }

  /** The saver of an entry, which goes on from what it saved last, unless the board knows of something later. */
  const saverOf = (entry: ListedEntry) => {
    const kept = savers.current.get(entry.id)
    const saved = kept?.state().entry
    if (kept && (!idle(kept) || !saved || !isLater(entry.marker, saved.marker))) return kept
    kept?.stop()
    const made = saverFor(type, field, entry, serverFor(language), afterSave)
    savers.current.set(entry.id, made)
    return made
  }

  /** Saves what the saver has, then says what happened. Gives whether it arrived. */
  async function settle(id: string, saver: Saver) {
    if (!(await saver.finish())) {
      // Someone else changed it too, and the card asks which to keep; or it couldn't be saved, and the card says why.
      setMoves(new Map(latest.current))
      return false
    }
    const saved = saver.state().entry!
    put(id, move => ({ ...move!, entry: { ...move!.entry, ...saved }, saved: Date.now() }))
    void refreshLists()
    return true
  }

  /** Tells what was moved, with Undo. Moves of one card while its notice shows are one, back to where it started. */
  function tell(id: string) {
    const move = latest.current.get(id)
    const first = firsts.current.get(id)
    if (!move || first === undefined) return
    const key = `move:${id}`
    if (first === move.lane) {
      firsts.current.delete(id)
      dismiss(key)
      return
    }
    notify({
      key,
      keepFocus: true,
      text: t('board.moved', { title: title(move.entry), lane: laneName(move.lane) }),
      undo: () => moveTo(latest.current.get(id)?.entry ?? move.entry, first, { undo: true }),
      afterUndo: () => {
        if (hasFocus(id)) focus(id)
      },
    })
  }

  async function moveTo(entry: ListedEntry, to: string | null, { undo = false } = {}) {
    const id = entry.id
    const was = known(entry)
    const start = was?.entry ?? entry
    const from = was?.lane ?? laneOf(entry)
    if (from === to) return
    const saver = saverOf(start)
    if (saver.state().draft.clashes[field.id]) return say(t('board.decideFirst'))
    const key = `move:${id}`
    const joins = firsts.current.has(id) && (isNoticed(key) || !idle(saver))
    if (undo) firsts.current.delete(id)
    else if (!joins) firsts.current.set(id, from)
    if (hasFocus(id)) focus(id)
    saver.change(field.id, to)
    put(id, () => ({
      entry: withLane(start, to),
      lane: to,
      from: was ? (isCounted(was, updated.current) ? was.lane : was.from) : laneOf(entry),
    }))
    if (!(await settle(id, saver))) return
    if (undo) say(t('board.back', { title: title(entry), lane: laneName(to) }))
    else tell(id)
  }

  /** After someone else changed the same card: keeps this move, or theirs, which then shows. */
  async function decide(entry: ListedEntry, whose: 'mine' | 'theirs') {
    const id = entry.id
    const saver = savers.current.get(id)
    const clash = saver?.state().draft.clashes[field.id]
    if (!saver || !clash) return
    focus(id)
    const theirs = laneOf(withLane(entry, typeof clash.theirs === 'string' ? clash.theirs : null))
    if (whose === 'theirs') {
      saver.decide(field.id, 'theirs')
      firsts.current.delete(id)
      put(id, move => ({ ...move!, entry: withLane(move!.entry, theirs), lane: theirs }))
      if (await settle(id, saver))
        say(t('board.asTheyLeft', { title: title(entry), lane: laneName(theirs), name: clash.by }))
      return
    }
    saver.decide(field.id, 'mine')
    firsts.current.set(id, theirs)
    if (await settle(id, saver)) tell(id)
  }

  return {
    moves,
    moveTo,
    decide,
    /** The saver of a card being moved, which knows when someone else changed it too. */
    saverOf: (id: string) => savers.current.get(id),
    /** The lane of a card on the board, as it shows. */
    laneOf: (entry: ListedEntry) => known(entry)?.lane ?? laneOf(entry),
    /** What a card in a clash would keep, as the lane's value. */
    mine: (saver: Saver) => {
      const value = current(saver.state().draft, field.id)
      return typeof value === 'string' && lanes.includes(value) ? value : null
    },
  }
}

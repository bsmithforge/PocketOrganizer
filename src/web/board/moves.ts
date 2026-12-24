// Moving cards. A move to another lane changes the lane's field of its entry the usual way: with its version marker,
// its history and the warning when someone else changed it meanwhile. It also puts the card at its spot, in the same
// change. A move within a lane only arranges the cards, for everyone, so it makes no version and the last one counts.
// Then the one notice says what moved, with Undo, which puts back the lane and the spot.

import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isLater, type ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { send } from '../api.ts'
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

/** Where a card goes: its lane, and the card it comes right after, or null for the first. Nothing where the sort says. */
export interface Spot {
  lane: string | null
  after?: string | null | undefined
}

/** The one notice of moves on boards, and the card it is about. A move of another card takes its place. */
const key = 'board-move'
let noticed: string | undefined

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
  const firsts = useRef(new Map<string, Spot>())
  /** Where a card that is moving to another lane goes in it, sent with the change. */
  const spots = useRef(new Map<string, string | null>())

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

  const placing = serverFor(language, id => {
    const after = spots.current.get(id)
    return after === undefined ? undefined : { place: { after } }
  })

  /** The saver of an entry, which goes on from what it saved last, unless the board knows of something later. */
  const saverOf = (entry: ListedEntry) => {
    const kept = savers.current.get(entry.id)
    const saved = kept?.state().entry
    if (kept && (!idle(kept) || !saved || !isLater(entry.marker, saved.marker))) return kept
    kept?.stop()
    const made = saverFor(type, field, entry, placing, afterSave)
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
    spots.current.delete(id)
    const saved = saver.state().entry!
    put(id, move => ({ ...move!, entry: { ...move!.entry, ...saved }, saved: Date.now() }))
    void refreshLists()
    return true
  }

  /**
   * Tells what was moved, with Undo. Moves of one card while its notice shows are one, back to where it started. A
   * move of another card takes the notice's place, so that Undo is always about the last one.
   */
  function tell(id: string) {
    const move = latest.current.get(id)
    const first = firsts.current.get(id)
    if (!move || first === undefined) return
    if (first.lane === move.lane && (move.after === undefined || first.after === move.after)) {
      firsts.current.delete(id)
      if (noticed === id) dismiss(key)
      return
    }
    if (noticed !== undefined && noticed !== id) firsts.current.delete(noticed)
    noticed = id
    const words = { title: title(move.entry), lane: laneName(move.lane) }
    notify({
      key,
      keepFocus: true,
      now: true,
      text: t(first.lane === move.lane ? 'board.movedIn' : 'board.moved', words),
      undo: () => moveTo(latest.current.get(id)?.entry ?? move.entry, first, undefined, { undo: true }),
      afterUndo: () => {
        if (hasFocus(id)) focus(id)
      },
    })
  }

  /**
   * Moves a card to a spot, from where it shows now, which is where Undo puts it back. Within a lane it only
   * arranges the cards. To another lane it changes the entry, and the card goes to its spot there too.
   */
  async function moveTo(entry: ListedEntry, to: Spot, was: Spot | undefined, { undo = false, follow = true } = {}) {
    const id = entry.id
    const kept = known(entry)
    const start = kept?.entry ?? entry
    const from = kept?.lane ?? laneOf(entry)
    if (from === to.lane && (to.after === undefined || to.after === was?.after)) return
    const saver = savers.current.get(id)
    if (saver?.state().draft.clashes[field.id]) return say(t('board.decideFirst'))
    const joins =
      firsts.current.has(id) && ((noticed === id && isNoticed(key)) || (saver !== undefined && !idle(saver)))
    if (undo) firsts.current.delete(id)
    else if (!joins) firsts.current.set(id, was ?? { lane: from })
    if (follow && hasFocus(id)) focus(id)
    const counted = kept ? (isCounted(kept, updated.current) ? kept.lane : kept.from) : laneOf(entry)
    put(id, () => ({ entry: withLane(start, to.lane), lane: to.lane, after: to.after, from: counted }))
    if (from === to.lane) {
      if (!(await arrange(start, to.after ?? null))) return
    } else {
      const saving = saverOf(start)
      if (to.after === undefined) spots.current.delete(id)
      else spots.current.set(id, to.after)
      saving.change(field.id, to.lane)
      if (!(await settle(id, saving))) return
    }
    if (undo) say(t('board.back', { title: title(entry), lane: laneName(to.lane) }))
    else tell(id)
  }

  /** Puts a card at another spot of its lane, which changes nothing in it. Gives whether it arrived. */
  async function arrange(entry: ListedEntry, after: string | null) {
    const id = entry.id
    try {
      await send('PUT', `/entries/${id}/place`, { after })
    } catch {
      // The card above went meanwhile, or this one did. The board shows where it is, as the server has it.
      const rest = new Map(latest.current)
      rest.delete(id)
      latest.current = rest
      setMoves(rest)
      firsts.current.delete(id)
      noticed = id
      notify({ key, keepFocus: true, now: true, text: t('board.notMoved', { title: title(entry) }) })
      void refreshLists()
      return false
    }
    put(id, move => ({ ...move!, saved: Date.now() }))
    void refreshLists()
    return true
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
      spots.current.delete(id)
      firsts.current.delete(id)
      put(id, move => ({ ...move!, entry: withLane(move!.entry, theirs), lane: theirs, after: undefined }))
      if (await settle(id, saver))
        say(t('board.asTheyLeft', { title: title(entry), lane: laneName(theirs), name: clash.by }))
      return
    }
    saver.decide(field.id, 'mine')
    firsts.current.set(id, { lane: theirs })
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

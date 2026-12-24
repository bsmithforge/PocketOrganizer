// A board: the entries of a list in lanes, one for each option of a single choice field. Each entry is the same card
// as everywhere, and moving it changes that field. On a phone the board scrolls a lane at a time, and the names of
// the lanes above it go to each.

import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import type { Board as Answer, Lane, Shape } from '../../shared/views.ts'
import { peek } from '../card/peek.tsx'
import { findPart, type Named } from '../list/parts.ts'
import type { Choice } from '../list/several.tsx'
import { Choose, ChooseAll } from '../list/table.tsx'
import { Button } from '../parts/button.tsx'
import { BoardCard, KeysHint } from './card.tsx'
import { useDrag } from './drag.ts'
import { Clash, LaneBox, LaneChips, smoothly } from './lane.tsx'
import { laneKey, lay } from './lanes.ts'
import { useMoves } from './moves.ts'
import type { Pick } from './pick.ts'

interface Props {
  type: EntryType
  parts: Named[]
  shape: Shape
  board: Answer
  /** When the board last arrived from the server. */
  updated: number
  /** The lanes that are loading more cards, by their keys. */
  loading: ReadonlySet<string>
  onShowMore: (lane: Lane) => void
  /** Lets entries be chosen, to do the same to all of them. */
  choice: Choice | undefined
  language: string | undefined
  /** A card that the home screen's board picked up, and the name of the board. */
  arrival?: { pick: Pick; name: string } | undefined
  /** What stands above the lanes, beside the keys that move a card. */
  head?: ReactNode
}

export function Board(props: Props) {
  const field = props.type.fields.find(each => each.id === props.board.field && each.kind === 'choice')
  // A field that was just added comes with the type, a moment after the board.
  return field ? <Lanes key={field.id} {...props} field={field} /> : null
}

/**
 * Where a card is while it is picked up: the lane it came from, and the one it would drop into. The keyboard chooses
 * the lane with the arrows. A pointer chooses it by clicking or tapping, when the home screen's board picked it up.
 */
interface Held {
  id: string
  from: number
  at: number
  by: 'keys' | 'pointer'
}

function Lanes({
  type,
  parts,
  shape,
  board,
  updated,
  loading,
  onShowMore,
  choice,
  language,
  arrival,
  head,
  field,
}: Props & { field: Field }) {
  const { t } = useTranslation()
  const id = useId()
  const area = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const canMove = type.level === 'edit' && !field.running
  const options = (field.options ?? []).filter(each => !each.hidden)
  const values = options.map(each => each.id)
  const laneName = (value: string | null) =>
    value === null ? t('board.unassigned') : (field.options?.find(each => each.id === value)?.name ?? '')

  const say = (text: string) => {
    const here = live.current
    if (!here) return
    here.textContent = ''
    requestAnimationFrame(() => {
      here.textContent = text
    })
  }
  // A card that moved shows somewhere else, so the focus follows it there once it shows.
  const wanted = useRef<string>(undefined)
  const findCard = (entry: string) =>
    area.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(entry)}"] [data-slot="card-title"]`)
  const refocus = () => {
    const link = wanted.current && findCard(wanted.current)
    if (!link) return
    wanted.current = undefined
    link.focus({ preventScroll: true })
    link.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smoothly() })
  }
  useLayoutEffect(refocus)
  const focus = (entry: string) => {
    wanted.current = entry
    requestAnimationFrame(refocus)
  }

  const moves = useMoves({ type, field, language, lanes: values, updated, laneName, say, focus })
  const sorted = shape.sort.length > 0
  const laid = lay(board.lanes, moves.moves.values(), { sorted, updated })
  // Unassigned shows once it has a card, and stays until someone leaves, so that the lanes don't jump.
  const [keepNone, setKeepNone] = useState(false)
  const hasNone = laid.some(lane => lane.value === null && lane.entries > 0)
  useEffect(() => {
    if (hasNone) setKeepNone(true)
  }, [hasNone])
  const shown = laid.filter(lane => lane.value !== null || hasNone || keepNone)

  const [held, setHeld] = useState<Held>()
  const lanes = held ? holdIn(shown, held, sorted) : shown
  const [arrived, setArrived] = useState<string>()
  useEffect(() => {
    if (!arrived) return
    const timer = setTimeout(() => setArrived(undefined), 1600)
    return () => clearTimeout(timer)
  }, [arrived])

  const entryOf = (entry: string) => shown.flatMap(lane => lane.items).find(each => each.id === entry)
  const titleOf = (entry: ListedEntry) => entry.title || t('entry.untitled')
  const laneAt = (entry: string) => shown.findIndex(lane => lane.items.some(each => each.id === entry))
  const move = (entry: ListedEntry, to: string | null) => {
    setArrived(entry.id)
    void moves.moveTo(entry, to)
  }
  /** Puts down the card that is picked up, in the lane at this place, or with this key. */
  const drop = (now: Held, at: number | string) => {
    const to = typeof at === 'number' ? at : shown.findIndex(lane => laneKey(lane.value) === at)
    const found = entryOf(now.id)
    setHeld(undefined)
    focus(now.id)
    if (!found || to < 0) return
    if (to === now.from) return say(t('board.droppedThere'))
    move(found, shown[to]!.value)
  }
  const dropping = useRef(drop)
  dropping.current = drop
  const putBack = (now: Held) => {
    const found = entryOf(now.id)
    setHeld(undefined)
    focus(now.id)
    if (found) say(t('board.back', { title: titleOf(found), lane: laneName(shown[now.from]!.value) }))
  }
  /** Picks a card up, to choose its lane with the arrows, or with a click or a tap. */
  const pickUp = (entry: ListedEntry, by: Held['by'], before = '') => {
    if (moves.saverOf(entry.id)?.state().draft.clashes[field.id]) return say(t('board.decideFirst'))
    peek.close()
    const at = laneAt(entry.id)
    if (at < 0) return
    setHeld({ id: entry.id, from: at, at, by })
    // A pointer goes on with a click or a tap, and the card's link would show its whole card on focus.
    if (by === 'keys') focus(entry.id)
    const title = titleOf(entry)
    const where = { title, lane: laneName(shown[at]!.value), at: at + 1, count: shown.length }
    say(before + t(by === 'keys' ? 'board.pickedUp' : 'board.pickedUpToTap', where))
  }

  // Going on with what was started on the home screen, once the card shows.
  const going = useRef(arrival)
  useEffect(() => {
    const pick = going.current?.pick
    const found = pick && entryOf(pick.entry)
    if (!pick || !found || !canMove) return
    going.current = undefined
    const opened = `${t('board.opened', { name: arrival!.name })} `
    if (pick.how === 'hold') return pickUp(found, pick.by, opened)
    const from = laneAt(found.id)
    const to = shown[from + (pick.how === 'ahead' ? 1 : -1)]
    if (to) move(found, to.value)
    // After the move, which shows the card in another lane.
    focus(found.id)
  })

  useDrag({
    area,
    enabled: canMove,
    onStart: entry => {
      peek.close()
      setHeld(undefined)
      const found = entryOf(entry)
      if (found) say(t('board.dragged', { title: found.title || t('entry.untitled') }))
    },
    onDrop: (entry, key) => {
      const found = entryOf(entry)
      const to = shown.find(lane => laneKey(lane.value) === key)
      if (!found || !to || moves.laneOf(found) === to.value) return say(t('board.droppedThere'))
      move(found, to.value)
    },
  })

  // While a card is picked up, a click or a tap on a lane, or on its name, drops it there. One elsewhere puts it back.
  const holding = useRef(held)
  holding.current = held
  const isHolding = held !== undefined
  useEffect(() => {
    if (!isHolding) return
    // The press that picked it up on the home screen ends here. It chose nothing yet.
    let pressed = false
    const onDown = () => {
      pressed = true
    }
    const onClick = (event: MouseEvent) => {
      const now = holding.current
      const target = event.target as Element
      if (!now || area.current?.querySelector('[data-held]')?.contains(target)) return
      if (!pressed && event.detail > 0) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const lane = target.closest<HTMLElement>('[data-lane]')
      setHeld(undefined)
      if (!lane?.dataset.lane || !area.current?.contains(lane)) return
      event.preventDefault()
      event.stopPropagation()
      dropping.current(now, lane.dataset.lane)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [isHolding])

  const [keys, setKeys] = useState(false)
  const lanePlace = (at: number) =>
    t('board.laneAt', { lane: laneName(shown[at]!.value), at: at + 1, count: shown.length })

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const item = target.closest<HTMLElement>('[data-id]')
    const entry = item?.dataset.id
    const link = item?.querySelector<HTMLElement>('[data-slot="card-title"]')
    if (!item || !entry || !link) return
    const onLink = target === link
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey
    const backwards = getComputedStyle(event.currentTarget).direction === 'rtl'
    const ahead = event.key === 'ArrowRight' ? !backwards : event.key === 'ArrowLeft' ? backwards : undefined
    const found = entryOf(entry)
    if (!found) return

    if (held) {
      if (ahead !== undefined && plain) {
        event.preventDefault()
        const at = held.at + (ahead ? 1 : -1)
        if (at < 0 || at >= shown.length)
          return say(t(ahead ? 'board.lastLane' : 'board.firstLane', { lane: laneName(shown[held.at]!.value) }))
        setHeld({ ...held, at })
        focus(entry)
        return say(lanePlace(at))
      }
      if ((event.key === ' ' || event.key === 'Enter') && plain) {
        event.preventDefault()
        return drop(held, held.at)
      }
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        return putBack(held)
      }
      if (event.key.startsWith('Arrow')) event.preventDefault()
      return
    }
    if (!onLink && !(event.shiftKey && target.matches('input[type="checkbox"]'))) return

    if (event.key === ' ' && plain && !event.shiftKey) {
      event.preventDefault()
      if (!canMove) {
        if (link.hasAttribute('data-popup-open')) peek.close()
        else peek.open(link.id)
        return
      }
      return pickUp(found, 'keys')
    }
    if (ahead !== undefined && event.shiftKey && plain) {
      event.preventDefault()
      if (!canMove) return
      const from = laneAt(entry)
      const to = shown[from + (ahead ? 1 : -1)]
      if (!to) return say(t(ahead ? 'board.lastLane' : 'board.firstLane', { lane: laneName(shown[from]!.value) }))
      return move(found, to.value)
    }
    if (!onLink || !plain || event.shiftKey) return
    const lanesHere = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-slot="lane"]') ?? [])]
    const cardsOf = (lane: HTMLElement | undefined) => [
      ...(lane?.querySelectorAll<HTMLElement>('[data-id] [data-slot="card-title"]') ?? []),
    ]
    const lane = item.closest<HTMLElement>('[data-slot="lane"]') ?? undefined
    const mine = cardsOf(lane)
    const at = mine.indexOf(link)
    let next: HTMLElement | undefined
    if (ahead !== undefined) {
      // To the card beside it in the next lane that has any.
      for (let i = lanesHere.indexOf(lane!) + (ahead ? 1 : -1); i >= 0 && i < lanesHere.length; i += ahead ? 1 : -1) {
        const theirs = cardsOf(lanesHere[i])
        next = theirs[Math.min(at, theirs.length - 1)]
        if (next) break
      }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      next = mine[at + (event.key === 'ArrowDown' ? 1 : -1)]
    } else return
    event.preventDefault()
    if (!next) return
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smoothly() })
  }

  const columns = shape.columns?.flatMap(ref => findPart(parts, ref) ?? [])
  const keysId = `${id}-keys`
  const items = shown.flatMap(lane => lane.items)
  const heldEntry = held && entryOf(held.id)
  return (
    <div ref={area} className="flex flex-col gap-3">
      <p ref={live} aria-live="polite" className="sr-only" />
      {canMove && (
        <p id={keysId} hidden>
          {t('board.keys')}
        </p>
      )}
      {(choice || canMove || head) && (
        <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-2">
          {head}
          {choice && !held && (
            <label htmlFor="choose-shown" className="flex items-center gap-2 text-sm">
              <ChooseAll choice={choice} items={items} />
              {t('several.chooseAll')}
            </label>
          )}
          {held?.by === 'pointer' && heldEntry ? (
            <p data-slot="board-hint" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              <span className="font-medium">{t('board.chooseLane', { title: titleOf(heldEntry) })}</span>
              <Button size="sm" variant="outline" onClick={() => putBack(held)}>
                {t('board.putBack')}
              </Button>
            </p>
          ) : (
            canMove && (keys || held) && <KeysHint held={Boolean(held)} />
          )}
        </div>
      )}
      <LaneChips lanes={lanes} scroller={scroller} laneName={laneName} />
      <section
        ref={scroller}
        data-slot="board"
        aria-label={t('board.label', { plural: type.plural, field: field.name })}
        data-holding={held ? '' : undefined}
        className="flex snap-x snap-mandatory items-stretch gap-2.5 overflow-x-auto overscroll-x-contain scroll-smooth pb-2 motion-reduce:scroll-auto max-sm:-mx-4 max-sm:gap-2 max-sm:scroll-px-4 max-sm:px-4"
        onKeyDown={onKeyDown}
        onFocus={event => setKeys(event.target.matches('[data-slot="card-title"]:focus-visible'))}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setKeys(false)
        }}
      >
        {lanes.map((lane, i) => (
          <LaneBox
            key={laneKey(lane.value)}
            lane={lane}
            name={laneName(lane.value)}
            over={held?.at === i}
            loading={loading.has(laneKey(lane.value))}
            onShowMore={() => onShowMore(lane)}
          >
            {lane.items.map(entry => {
              const saver = moves.saverOf(entry.id)
              return (
                <li
                  key={entry.id}
                  data-id={entry.id}
                  data-held={held?.id === entry.id ? '' : undefined}
                  data-arrived={arrived === entry.id ? '' : undefined}
                  data-chosen={choice?.chosen.has(entry.id) || undefined}
                >
                  <BoardCard
                    type={type}
                    entry={entry}
                    field={field}
                    lanes={values}
                    columns={columns}
                    language={language}
                    chooser={choice && <Choose choice={choice} entry={entry} />}
                    choosing={Boolean(choice?.chosen.size)}
                    canMove={canMove}
                    describedBy={canMove ? keysId : undefined}
                    saver={saver}
                  />
                  {saver && (
                    <Clash
                      saver={saver}
                      field={field}
                      mine={moves.mine(saver)}
                      laneName={laneName}
                      lanes={values}
                      onDecide={whose => {
                        setArrived(entry.id)
                        void moves.decide(entry, whose)
                      }}
                    />
                  )}
                </li>
              )
            })}
          </LaneBox>
        ))}
      </section>
    </div>
  )
}

/** The card picked up, in the lane it would drop into, where the board's order would put it. */
function holdIn(lanes: Lane[], { id, at }: Held, sorted: boolean): Lane[] {
  const entry = lanes.flatMap(lane => lane.items).find(each => each.id === id)
  if (!entry) return lanes
  return lanes.map((lane, i) => {
    const items = lane.items.filter(each => each.id !== id)
    if (i === at) {
      const place = sorted ? 0 : items.findIndex(each => each.id < id)
      items.splice(place < 0 ? items.length : place, 0, entry)
    }
    return { ...lane, items }
  })
}

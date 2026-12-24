// A board: the entries of a list in lanes, one for each option of a single choice field. Each entry is the same card
// as everywhere. Moving it to another lane changes that field, and moving it within a lane arranges the cards, for
// everyone, unless the board has a sort of its own. On a phone the board scrolls a lane at a time, and the names of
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
import { spotIn, useDrag } from './drag.ts'
import { Clash, LaneBox, LaneChips, smoothly } from './lane.tsx'
import { afterAt, laneKey, lay } from './lanes.ts'
import { type Spot, useMoves } from './moves.ts'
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
 * Where a card is while it is picked up: the lane it came from, and the one and the spot it would drop into, as how
 * many of the other cards there come before it. The keyboard chooses them with the arrows. A pointer chooses them by
 * clicking or tapping, when the home screen's board picked it up.
 */
interface Held {
  id: string
  from: number
  at: number
  spot: number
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
  /** The cards of a lane, apart from one. */
  const othersIn = (at: number, apart: string) => shown[at]?.items.filter(each => each.id !== apart) ?? []
  /** How many cards come before one in its lane. */
  const spotOf = (entry: string) => shown[laneAt(entry)]?.items.findIndex(each => each.id === entry) ?? -1
  /** How many cards a lane holds with this one in it. */
  const cardsIn = (at: number, entry: string) => (shown[at]?.entries ?? 0) + (laneAt(entry) === at ? 0 : 1)
  /**
   * Moves a card to a lane, among its other cards. Undo puts it back where it shows now. The keyboard follows the card,
   * and a pointer stays where it is, so that on a phone the next card of the same lane is still in sight.
   */
  const moveTo = (entry: ListedEntry, to: number, spot: number, follow = true) => {
    const from = laneAt(entry.id)
    const others = othersIn(to, entry.id)
    const was: Spot = { lane: shown[from]!.value, after: afterAt(shown[from]!.items, spotOf(entry.id)) }
    const after = sorted ? undefined : afterAt(others, Math.min(spot, others.length))
    if (to === from && (sorted || after === was.after)) return say(t('board.droppedThere'))
    setArrived(entry.id)
    void moves.moveTo(entry, { lane: shown[to]!.value, after }, was, { follow })
  }
  /** Puts down the card that is picked up, in the lane at this place, or with this key, and at this spot. */
  const drop = (now: Held, at: number | string = now.at, spot = now.spot) => {
    const to = typeof at === 'number' ? at : shown.findIndex(lane => laneKey(lane.value) === at)
    const found = entryOf(now.id)
    setHeld(undefined)
    const follow = now.by === 'keys'
    if (follow) focus(now.id)
    if (found && to >= 0) moveTo(found, to, spot, follow)
  }
  const dropping = useRef(drop)
  dropping.current = drop
  const putBack = (now: Held) => {
    const found = entryOf(now.id)
    setHeld(undefined)
    focus(now.id)
    if (found) say(t('board.back', { title: titleOf(found), lane: laneName(shown[now.from]!.value) }))
  }
  /** Where a card picked up is, said in full. */
  const where = (entry: string, at: number, spot: number) => ({
    lane: laneName(shown[at]!.value),
    at: at + 1,
    count: shown.length,
    spot: spot + 1,
    cards: cardsIn(at, entry),
  })
  /** Picks a card up, to choose its lane and spot with the arrows, or with a click or a tap. */
  const pickUp = (entry: ListedEntry, by: Held['by'], before = '') => {
    if (moves.saverOf(entry.id)?.state().draft.clashes[field.id]) return say(t('board.decideFirst'))
    peek.close()
    const at = laneAt(entry.id)
    if (at < 0) return
    const spot = spotOf(entry.id)
    setHeld({ id: entry.id, from: at, at, spot, by })
    // A pointer goes on with a click or a tap, and the card's link would show its whole card on focus.
    if (by === 'keys') focus(entry.id)
    const title = titleOf(entry)
    const words = by === 'pointer' ? 'board.pickedUpToTap' : sorted ? 'board.pickedUpSorted' : 'board.pickedUp'
    say(before + t(words, { title, ...where(entry.id, at, spot) }))
  }
  /** Moves a card a spot up or down its lane at once, or says why it can't. */
  const step = (entry: ListedEntry, down: boolean) => {
    if (sorted) return say(t('board.followsSort'))
    const at = laneAt(entry.id)
    const spot = spotOf(entry.id) + (down ? 1 : -1)
    const words = { title: titleOf(entry), lane: laneName(shown[at]!.value) }
    if (spot < 0) return say(t('board.firstSpot', words))
    if (spot >= shown[at]!.items.length) return say(t('board.lastSpot', words))
    moveTo(entry, at, spot)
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
    if (pick.how === 'up' || pick.how === 'down') step(found, pick.how === 'down')
    else {
      const from = laneAt(found.id)
      const to = from + (pick.how === 'ahead' ? 1 : -1)
      if (shown[to]) moveTo(found, to, spotOf(found.id))
    }
    // After the move, which shows the card somewhere else.
    focus(found.id)
  })

  useDrag({
    area,
    enabled: canMove,
    spots: !sorted,
    onStart: entry => {
      peek.close()
      setHeld(undefined)
      const found = entryOf(entry)
      if (found) say(t('board.dragged', { title: found.title || t('entry.untitled') }))
    },
    onDrop: (entry, key, spot) => {
      const found = entryOf(entry)
      const to = shown.findIndex(lane => laneKey(lane.value) === key)
      if (!found || to < 0) return say(t('board.droppedThere'))
      moveTo(found, to, spot, false)
    },
  })

  // While a card is picked up, a click or a tap on a lane drops it there, at that spot, or first on the name of a
  // lane. One elsewhere puts it back.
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
      const spot = lane.dataset.slot === 'lane' ? spotIn(lane, event.clientY, now.id).spot : 0
      dropping.current(now, lane.dataset.lane, spot)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [isHolding])

  const [keys, setKeys] = useState(false)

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
    const down = event.key === 'ArrowDown' ? true : event.key === 'ArrowUp' ? false : undefined
    const found = entryOf(entry)
    if (!found) return

    if (held) {
      if (ahead !== undefined && plain) {
        event.preventDefault()
        const at = held.at + (ahead ? 1 : -1)
        if (at < 0 || at >= shown.length)
          return say(t(ahead ? 'board.lastLane' : 'board.firstLane', { lane: laneName(shown[held.at]!.value) }))
        const spot = Math.min(held.spot, othersIn(at, entry).length)
        setHeld({ ...held, at, spot })
        focus(entry)
        return say(t(sorted ? 'board.laneAt' : 'board.laneSpot', where(entry, at, spot)))
      }
      if (down !== undefined && plain) {
        event.preventDefault()
        if (sorted) return say(t('board.followsSort'))
        const spot = held.spot + (down ? 1 : -1)
        const words = { title: titleOf(found), lane: laneName(shown[held.at]!.value) }
        if (spot < 0) return say(t('board.firstSpot', words))
        if (spot > othersIn(held.at, entry).length) return say(t('board.lastSpot', words))
        setHeld({ ...held, spot })
        focus(entry)
        return say(t('board.spotIn', where(entry, held.at, spot)))
      }
      if ((event.key === ' ' || event.key === 'Enter') && plain) {
        event.preventDefault()
        return drop(held)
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
    if ((ahead !== undefined || down !== undefined) && event.shiftKey && plain) {
      event.preventDefault()
      if (!canMove) return
      if (down !== undefined) return step(found, down)
      const from = laneAt(entry)
      const to = from + (ahead ? 1 : -1)
      if (!shown[to])
        return say(t(ahead ? 'board.lastLane' : 'board.firstLane', { lane: laneName(shown[from]!.value) }))
      return moveTo(found, to, spotOf(entry))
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
    } else if (down !== undefined) {
      next = mine[at + (down ? 1 : -1)]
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
            canMove && (keys || held) && <KeysHint held={Boolean(held)} spots={!sorted} />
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
                  // Where a card being dragged would go: before this one, or after the last.
                  className="relative before:absolute before:inset-x-1 before:-top-[5px] before:hidden before:h-0.5 before:rounded-full before:bg-primary after:absolute after:inset-x-1 after:-bottom-[5px] after:hidden after:h-0.5 after:rounded-full after:bg-primary data-[drop=before]:before:block in-data-[drop=end]:last:after:block"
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

/** The card picked up, in the lane and at the spot it would drop into. With a sort, the sort says where it goes. */
function holdIn(lanes: Lane[], { id, from, at, spot }: Held, sorted: boolean): Lane[] {
  const entry = lanes.flatMap(lane => lane.items).find(each => each.id === id)
  if (!entry || (sorted && at === from)) return lanes
  return lanes.map((lane, i) => {
    const items = lane.items.filter(each => each.id !== id)
    if (i === at) items.splice(sorted ? 0 : Math.min(spot, items.length), 0, entry)
    return { ...lane, items }
  })
}

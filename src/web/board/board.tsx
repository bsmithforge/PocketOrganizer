// A board: the entries of a list in lanes, one for each option of a single choice field. Each entry is the same card
// as everywhere, and moving it changes that field. On a phone the board scrolls a lane at a time, and the names of
// the lanes above it go to each.

import { cn } from 'cn'
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import type { Board as Answer, Lane, Shape } from '../../shared/views.ts'
import { CardRow } from '../card/card.tsx'
import { useLine } from '../card/line.ts'
import { peek } from '../card/peek.tsx'
import { useCard } from '../card/words.ts'
import type { Saver } from '../entry/saver.ts'
import { findPart, type Named, useColumnsLine } from '../list/parts.ts'
import type { Choice } from '../list/several.tsx'
import { Choose, ChooseAll } from '../list/table.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { lessMovement, useDrag } from './drag.ts'
import { laneKey, lay } from './lanes.ts'
import { useMoves } from './moves.ts'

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
}

export function Board(props: Props) {
  const field = props.type.fields.find(each => each.id === props.board.field && each.kind === 'choice')
  // A field that was just added comes with the type, a moment after the board.
  return field ? <Lanes key={field.id} {...props} field={field} /> : null
}

/** Where a card is while it is picked up by keyboard: the lane it came from, and the one it would drop into. */
interface Held {
  id: string
  from: number
  at: number
}

const smoothly = (): ScrollBehavior => (lessMovement() ? 'auto' : 'smooth')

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
  const laneAt = (entry: string) => shown.findIndex(lane => lane.items.some(each => each.id === entry))
  const move = (entry: ListedEntry, to: string | null) => {
    setArrived(entry.id)
    void moves.moveTo(entry, to)
  }

  useDrag({
    area,
    enabled: canMove,
    onStart: entry => {
      peek.close()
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

  // Picked up by keyboard: a click elsewhere puts it back.
  useEffect(() => {
    if (!held) return
    const putBack = (event: PointerEvent) => {
      if (!area.current?.querySelector('[data-held]')?.contains(event.target as Node)) setHeld(undefined)
    }
    document.addEventListener('pointerdown', putBack)
    return () => document.removeEventListener('pointerdown', putBack)
  }, [held])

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
    const title = found.title || t('entry.untitled')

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
        setHeld(undefined)
        focus(entry)
        if (held.at === held.from) return say(t('board.droppedThere'))
        return move(found, shown[held.at]!.value)
      }
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        setHeld(undefined)
        focus(entry)
        return say(t('board.back', { title, lane: laneName(shown[held.from]!.value) }))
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
      const saver = moves.saverOf(entry)
      if (saver?.state().draft.clashes[field.id]) return say(t('board.decideFirst'))
      peek.close()
      const at = laneAt(entry)
      setHeld({ id: entry, from: at, at })
      return say(t('board.pickedUp', { title, lane: laneName(shown[at]!.value), at: at + 1, count: shown.length }))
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
  return (
    <div ref={area} className="flex flex-col gap-3">
      <p ref={live} aria-live="polite" className="sr-only" />
      {canMove && (
        <p id={keysId} hidden>
          {t('board.keys')}
        </p>
      )}
      {(choice || canMove) && (
        <div className="flex min-h-7 items-center gap-3">
          {choice && !held && (
            <label htmlFor="choose-shown" className="flex items-center gap-2 text-sm">
              <ChooseAll choice={choice} items={items} />
              {t('several.chooseAll')}
            </label>
          )}
          {canMove && (keys || held) && <KeysHint held={Boolean(held)} />}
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
                    choice={choice}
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

function KeysHint({ held }: { held: boolean }) {
  const { t } = useTranslation()
  const key = 'rounded border bg-background px-1 font-sans text-[11.5px] leading-4 text-foreground'
  return (
    <span
      aria-hidden
      data-slot="board-keys"
      className={cn(
        'pointer-events-none flex shrink-0 items-center gap-1 rounded-full border bg-popover px-2 text-xs leading-[18px] whitespace-nowrap text-muted-foreground',
        !held && 'ms-auto',
      )}
    >
      {held ? (
        <>
          <kbd className={key}>←</kbd>
          <kbd className={key}>→</kbd> {t('board.choosesLane')} · <kbd className={key}>{t('board.space')}</kbd>{' '}
          {t('board.dropsIt')}
        </>
      ) : (
        <>
          <kbd className={key}>{t('board.space')}</kbd> {t('board.picksUp')}
        </>
      )}
    </span>
  )
}

function LaneBox({
  lane,
  name,
  over,
  loading,
  onShowMore,
  children,
}: {
  lane: Lane
  name: string
  over: boolean
  loading: boolean
  onShowMore: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <section
      data-slot="lane"
      data-lane={laneKey(lane.value)}
      data-over={over ? '' : undefined}
      aria-labelledby={id}
      className="relative flex shrink-0 grow basis-56 snap-start flex-col gap-2 rounded-xl bg-lane p-2 transition-[background-color,box-shadow] in-data-dragging:shadow-[inset_0_0_0_1px_var(--input)] data-over:bg-[color-mix(in_oklab,var(--primary)_12%,var(--lane))] data-over:shadow-[inset_0_0_0_2px_var(--ring)] max-sm:basis-[86%] max-sm:grow-0 max-sm:snap-always"
    >
      <h2 id={id} data-slot="lane-name" className="flex items-baseline gap-2 px-1.5 pt-0.5 text-sm max-sm:sr-only">
        <span className="font-medium break-words">
          {name}
          {lane.entries === 0 && <span className="sr-only">{t('board.none')}</span>}
        </span>
        {lane.entries > 0 && <span className="text-muted-foreground tabular-nums">{lane.entries}</span>}
      </h2>
      <ul aria-labelledby={id} className="flex min-h-10 flex-1 flex-col gap-2">
        {children}
      </ul>
      {lane.next && (
        <Button variant="ghost" size="sm" className="self-start" disabled={loading} onClick={onShowMore}>
          {t('showMore')}
        </Button>
      )}
    </section>
  )
}

/** On a phone, where one lane shows at a time: the names of the lanes, which go to each, and take a card dropped. */
function LaneChips({
  lanes,
  scroller,
  laneName,
}: {
  lanes: Lane[]
  scroller: RefObject<HTMLElement | null>
  laneName: (value: string | null) => string
}) {
  const { t } = useTranslation()
  const [inView, setInView] = useState(0)
  useEffect(() => {
    const board = scroller.current
    if (!board) return
    const onScroll = () => {
      const start = board.getBoundingClientRect()
      const backwards = getComputedStyle(board).direction === 'rtl'
      const all = [...board.querySelectorAll<HTMLElement>('[data-slot="lane"]')]
      const far = (lane: HTMLElement) => {
        const box = lane.getBoundingClientRect()
        return Math.abs(backwards ? start.right - box.right : box.left - start.left)
      }
      const nearest = all.reduce((best, lane, i) => (far(lane) < far(all[best]!) ? i : best), 0)
      setInView(nearest)
    }
    board.addEventListener('scroll', onScroll, { passive: true })
    return () => board.removeEventListener('scroll', onScroll)
  }, [scroller])
  return (
    <fieldset
      data-slot="lane-chips"
      className="sticky top-13 z-10 -mx-4 -mt-1 flex flex-wrap gap-1.5 bg-background/90 px-4 py-2 backdrop-blur-sm sm:hidden"
    >
      <legend className="sr-only">{t('board.lanes')}</legend>
      {lanes.map((lane, i) => (
        <button
          key={laneKey(lane.value)}
          type="button"
          data-slot="lane-chip"
          data-lane={laneKey(lane.value)}
          aria-current={i === inView || undefined}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-card px-3 text-sm whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-ring aria-current:border-input aria-current:bg-accent aria-current:font-medium in-data-dragging:border-dashed data-over:border-solid data-over:border-ring data-over:bg-[color-mix(in_oklab,var(--primary)_14%,var(--card))]"
          onClick={() => {
            const box = scroller.current?.querySelectorAll<HTMLElement>('[data-slot="lane"]')[i]
            box?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: smoothly() })
            // The keyboard goes on from the lane's first card, rather than from the lane shown before.
            box?.querySelector<HTMLElement>('[data-slot="card-title"]')?.focus({ preventScroll: true })
          }}
        >
          {laneName(lane.value)}
          {lane.entries > 0 && <span className="font-normal text-muted-foreground tabular-nums">{lane.entries}</span>}
        </button>
      ))}
    </fieldset>
  )
}

const unheard = () => () => {}
const nothing = () => undefined

function BoardCard({
  type,
  entry,
  field,
  lanes,
  columns,
  language,
  choice,
  choosing,
  canMove,
  describedBy,
  saver,
}: {
  type: EntryType
  entry: ListedEntry
  field: Field
  lanes: string[]
  columns: Named[] | undefined
  language: string | undefined
  choice: Choice | undefined
  choosing: boolean
  canMove: boolean
  describedBy: string | undefined
  saver: Saver | undefined
}) {
  // A list in another language shows each card in it, so its Next speaks for that language.
  const shown = language ? { ...entry, language } : entry
  const card = useCard(shown, type)
  const line = useLine()
  const columnsLine = useColumnsLine(type)
  const state = useSyncExternalStore(saver?.subscribe ?? unheard, saver?.state ?? nothing)
  // The lane says what the field is, unless its option was removed. Then the card still says what it was.
  const value = entry.values[field.key]
  const said = typeof value === 'string' && lanes.includes(value)
  const text = columns
    ? columnsLine(said ? columns.filter(each => each.ref !== field.id) : columns, entry)
    : line(said ? card.summary.filter(each => each.id !== field.id) : card.summary, shown, type)
  return (
    <div
      {...panel(
        'tile',
        cn(
          'group/card relative flex items-center gap-3 p-2.5 select-none [-webkit-touch-callout:none] has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring in-data-arrived:animate-[arrive_1.6s_ease-out] in-data-held:-rotate-[1.5deg] in-data-held:shadow-md in-data-held:ring-2 in-data-held:ring-ring data-lifted:border-dashed data-lifted:opacity-35 motion-reduce:in-data-held:rotate-0',
          // The name takes two lines, as in a table, and so does what comes next, because lanes are narrow.
          '*:data-[card=row]:static [&_[data-slot=next]]:items-start [&_[data-slot=next]>span]:line-clamp-2 [&_[data-slot=next]>span]:whitespace-normal [&_[data-slot=next]>svg]:mt-0.5',
          canMove && 'cursor-grab [&_[data-slot=card-title]]:cursor-[inherit]',
          state?.draft.clashes[field.id] && 'border-destructive/55',
        ),
      )}
      data-movable={canMove || undefined}
    >
      {choice && (
        <span
          className={cn(
            'absolute start-1 top-1 z-10 rounded-[3px] bg-background opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100',
            choosing && 'opacity-100',
          )}
        >
          <Choose choice={choice} entry={entry} />
        </span>
      )}
      <CardRow
        type={type}
        id={entry.id}
        title={entry.title}
        titleIn={entry.titleIn}
        language={language}
        line={text}
        picture={card.picture}
        next={card.said[0]}
        describedBy={describedBy}
      />
    </div>
  )
}

/** When someone else moved the same card meanwhile: which to keep. Or why it isn't saved yet. */
function Clash({
  saver,
  field,
  mine,
  lanes,
  laneName,
  onDecide,
}: {
  saver: Saver
  field: Field
  mine: string | null
  lanes: string[]
  laneName: (value: string | null) => string
  onDecide: (whose: 'mine' | 'theirs') => void
}) {
  const { t } = useTranslation()
  const { draft, doing, error } = useSyncExternalStore(saver.subscribe, saver.state)
  const clash = draft.clashes[field.id]
  if (!clash) {
    if (error) return <ProblemText error={error} />
    return doing === 'retrying' ? <p className="mt-1.5 text-sm text-muted-foreground">{t('entry.retrying')}</p> : null
  }
  const theirs = typeof clash.theirs === 'string' && lanes.includes(clash.theirs) ? clash.theirs : null
  return (
    <div
      role="alert"
      data-invalid
      {...panel('row', 'mt-1.5 flex flex-col items-start gap-2 border-destructive/40 p-2.5 text-sm')}
    >
      <p className="font-medium">{t('board.clash', { name: clash.by, field: field.name, lane: laneName(theirs) })}</p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={() => onDecide('mine')}>
          {t('board.leave', { lane: laneName(mine) })}
        </Button>
        <Button size="sm" variant="outline" onClick={() => onDecide('theirs')}>
          {t('board.moveIt', { lane: laneName(theirs) })}
        </Button>
      </div>
      <p className="text-muted-foreground">{t('entry.clashKept')}</p>
    </div>
  )
}

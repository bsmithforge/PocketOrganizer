// The parts of a board around its cards: a lane, the names of the lanes on a phone, and what a card says when someone
// else moved it too.

import { cn } from 'cn'
import { type ReactNode, type RefObject, useEffect, useId, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { Field } from '../../shared/types.ts'
import type { Lane } from '../../shared/views.ts'
import type { Saver } from '../entry/saver.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { lessMovement } from './drag.ts'
import { laneKey } from './lanes.ts'

export const smoothly = (): ScrollBehavior => (lessMovement() ? 'auto' : 'smooth')

export function LaneBox({
  lane,
  name,
  over,
  loading,
  onShowMore,
  more,
  small,
  children,
}: {
  lane: Lane
  name: string
  over: boolean
  loading: boolean
  /** Shows more of the lane. Without it, the lane says how many more cards it holds. */
  onShowMore: ((lane: Lane) => void) | undefined
  /** How many cards it holds that it doesn't show. */
  more: number
  /** On the home screen, where lanes are narrower and keep their names on a phone. */
  small: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const Name = small ? 'h3' : 'h2'
  return (
    <section
      data-slot="lane"
      data-lane={laneKey(lane.value)}
      data-over={over ? '' : undefined}
      aria-labelledby={id}
      className={cn(
        'relative flex snap-start flex-col bg-lane transition-[background-color,box-shadow] in-data-dragging:shadow-[inset_0_0_0_1px_var(--input)] data-over:bg-[color-mix(in_oklab,var(--primary)_12%,var(--lane))] data-over:shadow-[inset_0_0_0_2px_var(--ring)] max-sm:shrink-0 max-sm:grow-0',
        small
          ? 'min-w-40 flex-1 gap-1.5 rounded-[10px] p-1.5 max-sm:basis-[72%]'
          : 'min-w-44 shrink grow basis-56 gap-2 rounded-xl p-2 max-sm:basis-[86%] max-sm:snap-always',
      )}
    >
      <Name
        id={id}
        data-slot="lane-name"
        className={cn(
          'flex items-baseline px-1.5 pt-0.5',
          small ? 'gap-1.5 text-[13px]' : 'gap-2 text-sm max-sm:sr-only',
        )}
      >
        <span className="font-medium break-words">
          {name}
          {lane.entries === 0 && <span className="sr-only">{t('board.none')}</span>}
        </span>
        {lane.entries > 0 && <span className="text-muted-foreground tabular-nums">{lane.entries}</span>}
      </Name>
      <ul aria-labelledby={id} className={cn('flex min-h-10 flex-1 flex-col', small ? 'gap-1.5' : 'gap-2')}>
        {children}
      </ul>
      {onShowMore
        ? lane.next && (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              disabled={loading}
              onClick={() => onShowMore(lane)}
            >
              {t('showMore')}
            </Button>
          )
        : more > 0 && <p className="px-1.5 text-[12.5px] text-muted-foreground">{t('board.more', { count: more })}</p>}
    </section>
  )
}

/**
 * On a phone, where one lane shows at a time: the names of the lanes, which go to each, and take a card dropped. On
 * the home screen they show only while a card is dragged, over the name of the board.
 */
export function LaneChips({
  lanes,
  scroller,
  laneName,
  small,
}: {
  lanes: Lane[]
  scroller: RefObject<HTMLElement | null>
  laneName: (value: string | null) => string
  small: boolean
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
      className={
        small
          ? 'absolute inset-x-2 bottom-full z-10 mb-1 hidden flex-wrap gap-1.5 rounded-xl border bg-popover p-1.5 shadow-md max-sm:in-data-dragging:flex'
          : 'sticky top-13 z-10 -mx-4 -mt-1 flex flex-wrap gap-1.5 bg-background/90 px-4 py-2 backdrop-blur-sm sm:hidden'
      }
    >
      <legend className="sr-only">{t('board.lanes')}</legend>
      {lanes.map((lane, i) => (
        <button
          key={laneKey(lane.value)}
          type="button"
          data-slot="lane-chip"
          data-lane={laneKey(lane.value)}
          aria-current={i === inView || undefined}
          className={cn(
            'flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-card whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-ring aria-current:border-input aria-current:bg-accent aria-current:font-medium in-data-dragging:border-dashed data-over:border-solid data-over:border-ring data-over:bg-[color-mix(in_oklab,var(--primary)_14%,var(--card))]',
            small ? 'px-2.5 text-[13px]' : 'px-3 text-sm',
          )}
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

/** When someone else moved the same card meanwhile: which to keep. Or why it isn't saved yet. */
export function Clash({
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

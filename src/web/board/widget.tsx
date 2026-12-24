// A board on the home screen, small: its lanes and the first cards in each. Cards don't move here. Trying to, by
// keyboard, pointer or finger, opens the full board on the Boards page, with the card picked up.

import { Link, useNavigate } from '@tanstack/react-router'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import type { View } from '../../shared/views.ts'
import { useAllViews, useTypes } from '../api.ts'
import { peek } from '../card/peek.tsx'
import { Frame, Waiting } from '../home/frame.tsx'
import { icon, ListWidget, NoView } from '../home/list.tsx'
import type { Of } from '../home/widgets.ts'
import { findPart, useParts } from '../list/parts.ts'
import { ProblemText } from '../parts/form.tsx'
import { choicesOf } from './boards.ts'
import { BoardCard, KeysHint } from './card.tsx'
import { useDrag } from './drag.ts'
import { laneKey, useBoard } from './lanes.ts'
import { type Pick, pickOnArrival } from './pick.ts'

/** How many cards each lane shows. */
const most = 3

export default function BoardWidget({ widget }: { widget: Of<'board'> }) {
  const type = useTypes().data?.find(each => each.id === widget.type)
  const { data: views, error } = useAllViews()
  const view = views?.find(each => each.id === widget.view)
  if (!type) return null
  if (!view) return <NoView type={type} error={error} isLoading={!views} />
  // Without a field for its lanes any more, it is the list of its view.
  if (!choicesOf(type).length) return <ListWidget widget={{ ...widget, kind: 'list' }} />
  return <Small type={type} view={view} />
}

function Small({ type, view }: { type: EntryType; view: View }) {
  const { t } = useTranslation()
  const id = useId()
  const navigate = useNavigate()
  const area = useRef<HTMLElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const [keys, setKeys] = useState(false)
  const { board, error } = useBoard(type.id, view.shape, '', true, undefined, most)
  const parts = useParts(type)
  const field = type.fields.find(each => each.id === board?.field && each.kind === 'choice')
  const canMove = type.level === 'edit' && field !== undefined && !field.running
  const name = translated(view, 'name', undefined)
  const values = (field?.options ?? []).filter(each => !each.hidden).map(each => each.id)
  const laneName = (value: string | null) =>
    value === null ? t('board.unassigned') : (field?.options?.find(each => each.id === value)?.name ?? '')
  // Unassigned only while it holds something.
  const lanes = board?.lanes.filter(lane => lane.value !== null || lane.entries > 0) ?? []
  const columns = view.shape.columns?.flatMap(ref => findPart(parts, ref) ?? [])
  const keysId = `${id}-keys`

  const open = (entry: string, how: Pick['how'], by: Pick['by']) => {
    peek.close()
    pickOnArrival({ view: view.id, entry, how, by })
    void navigate({ to: '/boards', search: { board: view.id } })
  }
  useDrag({ area, enabled: canMove, onLift: entry => open(entry, 'hold', 'pointer') })

  const say = (text: string) => {
    if (live.current) live.current.textContent = text
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const link = event.target as HTMLElement
    const item = link.closest<HTMLElement>('[data-id]')
    const entry = item?.dataset.id
    if (!item || !entry || !link.matches('[data-slot="card-title"]')) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const backwards = getComputedStyle(event.currentTarget).direction === 'rtl'
    const ahead = event.key === 'ArrowRight' ? !backwards : event.key === 'ArrowLeft' ? backwards : undefined
    const down = event.key === 'ArrowDown' ? true : event.key === 'ArrowUp' ? false : undefined
    const lanesHere = [...(area.current?.querySelectorAll<HTMLElement>('[data-slot="lane"]') ?? [])]
    const lane = item.closest<HTMLElement>('[data-slot="lane"]')!
    const from = lanesHere.indexOf(lane)
    if (event.key === ' ' && !event.shiftKey) {
      event.preventDefault()
      if (canMove) return open(entry, 'hold', 'keys')
      if (link.hasAttribute('data-popup-open')) peek.close()
      else peek.open(link.id)
      return
    }
    if (ahead !== undefined && event.shiftKey) {
      event.preventDefault()
      if (!canMove) return
      if (lanesHere[from + (ahead ? 1 : -1)]) return open(entry, ahead ? 'ahead' : 'back', 'keys')
      return say(t(ahead ? 'board.lastLane' : 'board.firstLane', { lane: laneName(lanes[from]?.value ?? null) }))
    }
    if (down !== undefined && event.shiftKey) {
      event.preventDefault()
      if (!canMove) return
      if (view.shape.sort.length) return say(t('board.followsSort'))
      const here = lanes[from]
      const at = here?.items.findIndex(each => each.id === entry) ?? -1
      const spot = at + (down ? 1 : -1)
      const words = { title: here?.items[at]?.title || t('entry.untitled'), lane: laneName(here?.value ?? null) }
      if (spot < 0) return say(t('board.firstSpot', words))
      if (spot >= (here?.entries ?? 0)) return say(t('board.lastSpot', words))
      return open(entry, down ? 'down' : 'up', 'keys')
    }
    if (event.shiftKey) return
    const cardsOf = (each: HTMLElement | undefined) => [
      ...(each?.querySelectorAll<HTMLElement>('[data-id] [data-slot="card-title"]') ?? []),
    ]
    const mine = cardsOf(lane)
    const at = mine.indexOf(link)
    let next: HTMLElement | undefined
    if (ahead !== undefined) {
      for (let i = from + (ahead ? 1 : -1); i >= 0 && i < lanesHere.length && !next; i += ahead ? 1 : -1) {
        const theirs = cardsOf(lanesHere[i])
        next = theirs[Math.min(at, theirs.length - 1)]
      }
    } else if (down !== undefined) {
      next = mine[at + (down ? 1 : -1)]
    } else return
    event.preventDefault()
    next?.focus()
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  return (
    <Frame
      kind="board"
      icon={icon(type)}
      title={
        <Link to="/boards" search={{ board: view.id }} className="hover:underline">
          {name}
        </Link>
      }
      action={canMove && keys && <KeysHint held={false} spots={false} />}
    >
      <p ref={live} aria-live="polite" className="sr-only" />
      {canMove && (
        <p id={keysId} hidden>
          {t('board.keys')}
        </p>
      )}
      {error ? (
        <div className="px-4">
          <ProblemText error={error} />
        </div>
      ) : !board || !field ? (
        <Waiting lines={most} tall />
      ) : (
        <section
          ref={area}
          aria-label={t('board.label', { plural: type.plural, field: field.name })}
          data-slot="board"
          className="flex snap-x snap-mandatory items-start gap-2 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1"
          onKeyDown={onKeyDown}
          onFocus={event => setKeys(event.target.matches('[data-slot="card-title"]:focus-visible'))}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setKeys(false)
          }}
        >
          {lanes.map(lane => {
            const heading = `${id}-${laneKey(lane.value)}`
            return (
              <section
                key={laneKey(lane.value)}
                data-slot="lane"
                data-lane={laneKey(lane.value)}
                aria-labelledby={heading}
                className="flex min-w-40 flex-1 snap-start flex-col gap-1.5 rounded-[10px] bg-lane p-1.5 max-sm:shrink-0 max-sm:grow-0 max-sm:basis-[72%]"
              >
                <h3
                  id={heading}
                  data-slot="lane-name"
                  className="flex items-baseline gap-1.5 px-1.5 pt-0.5 text-[13px]"
                >
                  <span className="font-medium break-words">
                    {laneName(lane.value)}
                    {lane.entries === 0 && <span className="sr-only">{t('board.none')}</span>}
                  </span>
                  {lane.entries > 0 && <span className="text-muted-foreground tabular-nums">{lane.entries}</span>}
                </h3>
                {lane.items.length > 0 && (
                  <ul aria-labelledby={heading} className="flex flex-col gap-1.5">
                    {lane.items.map(entry => (
                      <li key={entry.id} data-id={entry.id}>
                        <BoardCard
                          type={type}
                          entry={entry}
                          field={field}
                          lanes={values}
                          columns={columns}
                          language={undefined}
                          choosing={false}
                          canMove={canMove}
                          describedBy={canMove ? keysId : undefined}
                          saver={undefined}
                          small
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {lane.entries > lane.items.length && (
                  <p className="px-1.5 text-[12.5px] text-muted-foreground">
                    {t('board.more', { count: lane.entries - lane.items.length })}
                  </p>
                )}
              </section>
            )
          })}
        </section>
      )}
    </Frame>
  )
}

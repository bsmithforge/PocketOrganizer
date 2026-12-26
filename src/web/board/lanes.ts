// A board's lanes: what the server has, and the moves made here that it hasn't caught up with yet.

import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { isLater, type ListedEntry } from '../../shared/entries.ts'
import type { Board, Lane, Shape } from '../../shared/views.ts'
import { ask } from '../api.ts'

/** How many more cards Show more brings. A lane shows as many at first, as the server gives them. */
const step = 20
/** The most the server gives at once. */
const mostAtOnce = 100

/** How a lane is named in addresses and on the page. Unassigned has no option. */
export const laneKey = (value: string | null) => value ?? 'none'

/** The first cards of each lane, or only so many, and more of a lane once someone asks for them. */
export function useBoard(
  type: string,
  shape: Shape,
  text: string,
  enabled: boolean,
  language: string | undefined,
  limit?: number,
) {
  const { match, conditions, sort, lanes } = shape
  const query = new URLSearchParams({
    type,
    ...(language ? { language } : {}),
    ...(text ? { text } : {}),
    shape: JSON.stringify({ match, conditions, sort, display: 'board', ...(lanes ? { lanes } : {}) }),
    ...(limit ? { limit: String(limit) } : {}),
  }).toString()
  const first = useQuery({
    queryKey: ['entries', 'board', type, query],
    queryFn: () => ask<Board>(`/board?${query}`),
    // The board before stays until the next one is there.
    placeholderData: (before, last) => (last?.queryKey[2] === type ? before : undefined),
    enabled,
  })
  // How many cards each lane that shows more asked for. They are asked for again from its start whenever the board
  // is, so that a card that moved is never in two lanes, nor in none.
  const [more, setMore] = useState({ query, lanes: {} as Record<string, number> })
  const wanted = Object.entries(more.query === query ? more.lanes : {})
  const extra = useQueries({
    queries: wanted.map(([lane, count]) => ({
      queryKey: ['entries', 'board', type, query, lane, count],
      queryFn: () => loadLane(query, lane, count),
      placeholderData: (before: Lane | undefined) => before,
      enabled,
    })),
  })
  const board = first.data && {
    ...first.data,
    lanes: first.data.lanes.map(lane => {
      const at = wanted.findIndex(([key]) => key === laneKey(lane.value))
      return extra[at]?.data ?? lane
    }),
  }
  return {
    board,
    query,
    error: first.error ?? extra.find(each => each.error)?.error,
    isPending: first.isPending,
    /** When the server last answered, which counts every move it took before then. */
    updated: first.dataUpdatedAt,
    loading: new Set(wanted.flatMap(([key], i) => (extra[i]?.isFetching ? [key] : []))),
    showMore: (lane: Lane) =>
      setMore({
        query,
        lanes: { ...(more.query === query ? more.lanes : {}), [laneKey(lane.value)]: lane.items.length + step },
      }),
  }
}

async function loadLane(query: string, lane: string, wanted: number): Promise<Lane> {
  let got: Lane | undefined
  while (!got || (got.next && got.items.length < wanted)) {
    const after = got?.next ? `&after=${encodeURIComponent(got.next)}` : ''
    const limit = Math.min(mostAtOnce, wanted - (got?.items.length ?? 0))
    const { lanes } = await ask<Board>(`/board?${query}&lane=${lane}&limit=${limit}${after}`)
    const page = lanes[0]!
    got = got ? { ...page, items: [...got.items, ...page.items] } : page
  }
  return got
}

/** A card moved here, until the board shows it there by itself. */
export interface Moved {
  entry: ListedEntry
  lane: string | null
  /** The card it was put right after, or null when it was put first. Nothing where the board's sort puts it. */
  after?: string | null | undefined
  /** The lane the board's counts had it in, for a card the board doesn't show, until they catch up. */
  from: string | null
  /** When the server took the move. */
  saved?: number | undefined
}

/** Whether the board's counts have a move in them by now. */
export const isCounted = (move: Moved, updated: number) => move.saved !== undefined && updated > move.saved

/** The card that a card at this spot of a lane comes right after, or null for the first. */
export const afterAt = (items: ListedEntry[], spot: number) => (spot > 0 ? (items[spot - 1]?.id ?? null) : null)

/**
 * The lanes with the moves made here. A moved card goes where it was put until the server says where it is, or
 * else where the order of the board puts it: first when the board has a sort of its own, or else by when it was
 * added. A card the server has but doesn't show yet, such as one put below the 3 cards of a lane on the home
 * screen, comes after the cards it shows, where the server has it. A card that someone else changed later goes where
 * they put it.
 */
export function lay(
  lanes: Lane[],
  moves: Iterable<Moved>,
  { sorted, updated }: { sorted: boolean; updated: number },
): Lane[] {
  const there = new Map<string, { entry: ListedEntry; lane: string | null }>()
  for (const lane of lanes) for (const entry of lane.items) there.set(entry.id, { entry, lane: lane.value })
  const moved = new Map<string, Moved & { counted: string | null }>()
  for (const move of moves) {
    const theirs = there.get(move.entry.id)
    if (theirs && isLater(theirs.entry.marker, move.entry.marker)) continue
    // The lane the counts have it in. A card the board shows is counted where it shows, also when the board was
    // loaded while the move was on its way.
    const counted = theirs ? theirs.lane : isCounted(move, updated) ? move.lane : move.from
    moved.set(move.entry.id, { ...move, counted })
  }
  return lanes.map(lane => {
    const items: ListedEntry[] = []
    const seen = new Set<string>()
    for (const each of lane.items) {
      const move = moved.get(each.id)
      if (seen.has(each.id) || (move && move.lane !== lane.value)) continue
      seen.add(each.id)
      items.push(move ? { ...each, ...move.entry } : each)
    }
    let entries = lane.entries
    for (const move of moved.values()) {
      if (move.lane === lane.value) {
        const put = !sorted && move.after !== undefined && !isCounted(move, updated)
        const at = items.findIndex(each => each.id === move.entry.id)
        if (put || at < 0) {
          const card = at < 0 ? move.entry : items.splice(at, 1)[0]!
          const above = put && move.after !== null ? items.findIndex(each => each.id === move.after) : -1
          const spot = put
            ? move.after === null
              ? 0
              : above < 0
                ? Math.max(at, 0)
                : above + 1
            : isCounted(move, updated)
              ? items.length
              : sorted
                ? 0
                : items.findIndex(each => each.id < move.entry.id)
          items.splice(spot < 0 ? items.length : spot, 0, card)
        }
      }
      if (move.counted === move.lane) continue
      if (move.counted === lane.value) entries--
      if (move.lane === lane.value) entries++
    }
    return { ...lane, items, entries: Math.max(entries, items.length) }
  })
}

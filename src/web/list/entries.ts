// Loads the entries of one type, shaped as someone asked.

import { useInfiniteQuery } from '@tanstack/react-query'
import type { EntryList, Shape } from '../../shared/views.ts'
import { ask } from '../api.ts'

/** The entries of a list, one page after another, with what else the server says about them. */
export function useEntries(
  type: string,
  shape: Shape,
  text: string,
  enabled: boolean,
  { limit = 50, language }: { limit?: number; language?: string | undefined } = {},
) {
  // The same pages and selection work in either display and with any columns.
  const { match, conditions, sort, group } = shape
  const query = new URLSearchParams({
    type,
    ...(language ? { language } : {}),
    ...(text ? { text } : {}),
    shape: JSON.stringify({ match, conditions, sort, group }),
    ...(limit === 50 ? {} : { limit: String(limit) }),
  }).toString()
  const { data, ...rest } = useInfiniteQuery({
    queryKey: ['entries', type, query],
    // The groups belong to what was asked then, also while the next answer is on its way.
    queryFn: async ({ pageParam }) => ({
      ...(await ask<EntryList>(`/entries?${query}&after=${pageParam}`)),
      group: shape.group,
    }),
    initialPageParam: '',
    getNextPageParam: page => page.next,
    // The list before stays until the next one is there.
    placeholderData: (before, query) => (query?.queryKey[1] === type ? before : undefined),
    enabled,
  })
  const pages = data?.pages ?? []
  return {
    ...rest,
    query,
    items: data && pages.flatMap(each => each.items),
    groups: pages.flatMap(each => each.groups),
    linked: pages.flatMap(each => each.linked),
    total: pages[0]?.total,
    group: pages[0]?.group ?? null,
  }
}

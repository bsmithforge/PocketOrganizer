// The same thing when it moves: a row or a card grows into the page of its entry, and the page shrinks back into
// it, with the browser's own view transitions. look.css names the face of the page, and only the chosen row gets
// the same name, since two with one name would stop the move. Nothing moves for those whose device asks for less
// movement, which look.css says too.

import type { Entry } from '../../shared/entries.ts'
import { ask, queries } from '../api.ts'

/** What the router says of a move. Its own types would lead back to the router, which uses these. */
interface Moved {
  fromLocation?: { pathname: string } | undefined
  toLocation: { pathname: string }
}

const entryAt = (path: string | undefined) => /^\/entries\/([^/]+)$/.exec(path ?? '')?.[1]
const rowOf = (link: Element) => link.closest<HTMLElement>('[data-slot=line], [data-card=tile]') ?? undefined

let named: HTMLElement | undefined

function name(element: HTMLElement | undefined) {
  if (named) named.style.viewTransitionName = ''
  named = element
  if (element) element.style.viewTransitionName = 'entry'
}

/** As a row or a card is chosen. On an entry's page, the face already has the name. */
export function grow(link: HTMLAnchorElement) {
  if (!document.querySelector('[data-slot=face]')) name(rowOf(link))
}

/**
 * Fetches an entry before its page shows, so that the face is there for its row to grow into. The page must never
 * open on an old copy, so this fetches each time, only when someone really goes there, and keeps it only until the
 * page has it.
 */
export function ready(id: string, language: string | undefined, preload: boolean) {
  if (id === 'new' || preload) return
  return queries.prefetchQuery({
    queryKey: ['entry', id, language],
    queryFn: () => ask<Entry>(`/entries/${id}${language ? `?language=${encodeURIComponent(language)}` : ''}`),
    staleTime: 0,
    gcTime: 2000,
  })
}

/** Back on a list, the row of the entry that was left takes its name before the browser looks at the new screen. */
export function shrink({ fromLocation, toLocation }: Moved) {
  const left = entryAt(fromLocation?.pathname)
  if (!left || entryAt(toLocation.pathname)) return
  const link = [...document.querySelectorAll<HTMLAnchorElement>('main a[href]')].find(
    each => entryAt(new URL(each.href).pathname) === left,
  )
  name(link && rowOf(link))
}

// The browser's own move, such as swiping back on a phone, isn't done twice.
let swiped = false
addEventListener('popstate', event => {
  swiped = (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true
})

/**
 * Only between an entry's page and somewhere else. Between two pages of entries, such as a new one that was just
 * saved, or when only the address changes, as when a list is filtered, nothing moves, and nor does the first screen.
 * Browsers that can't tell these apart only move where a link asks for it.
 */
export const moving =
  typeof CSS !== 'undefined' && CSS.supports('selector(:active-view-transition-type(a))')
    ? {
        types: ({ fromLocation, toLocation }: Moved) => {
          const ours = !swiped
          swiped = false
          return ours && fromLocation && !entryAt(fromLocation.pathname) !== !entryAt(toLocation.pathname)
            ? ['entry']
            : false
        },
      }
    : undefined

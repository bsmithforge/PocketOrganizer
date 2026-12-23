// Back should return to the same place, including when the same entry occurs twice.

import { useLocation, useRouter } from '@tanstack/react-router'
import { type MouseEvent, useEffect, useState } from 'react'
import { queries } from '../api.ts'
import { grow } from './grow.ts'

/** Keep the choice with this visit. It expires with the pages of entries and is cleared on sign-out. */
export function usePageState<T>(name: string, initial: T) {
  const key = useLocation({ select: location => location.state.__TSR_key })
  const [value, setValue] = useState(() => queries.getQueryData<T>(['visit', key, name]) ?? initial)
  useEffect(() => {
    queries.setQueryData(['visit', key, name], value)
  }, [key, name, value])
  return [value, setValue] as const
}

interface Place {
  href: string
  index: number
  top: number
}

const linksTo = (href: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('main a[href]')].filter(each => each.href === href)

export function rememberLink(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.currentTarget
  grow(link)
  const index = linksTo(link.href).indexOf(link)
  if (index < 0) return
  queries.setQueryData<Place>(['visit', history.state?.__TSR_key, 'focus'], {
    href: link.href,
    index,
    top: link.getBoundingClientRect().top,
  })
}

/**
 * Back on a list, the focus and the scroll go to the entry that was opened, also if the list moved meanwhile. This runs
 * once the screen is drawn, right after the router has put the scroll back or to the top, and before a move between
 * screens takes its picture of the new one, so the list never shows its top first.
 */
export function useReturnFocus() {
  const router = useRouter()
  useEffect(
    () =>
      router.subscribe('onRendered', ({ toLocation }) => {
        const place = queries.getQueryData<Place>(['visit', toLocation.state.__TSR_key, 'focus'])
        if (!place) return
        const links = linksTo(place.href)
        const back = links[place.index] ?? links[0]
        if (!back) return
        back.focus({ preventScroll: true })
        scrollBy(0, back.getBoundingClientRect().top - place.top)
      }),
    [router],
  )
}

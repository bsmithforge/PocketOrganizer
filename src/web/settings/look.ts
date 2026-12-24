// Puts the chosen color and logo in place, on every screen and in the browser tab.

import { useLayoutEffect } from 'react'
import { useSession } from '../api.ts'
import { useTheme } from '../theme/keep.ts'

/** Everything in look.css follows from this one value. */
export function showColor(color: string | null) {
  const { style } = document.documentElement
  if (color) style.setProperty('--chosen-brand', color)
  else style.removeProperty('--chosen-brand')
}

export function Look() {
  useTheme()
  const { data } = useSession()
  const { color, logo } = data && data.state !== 'setup' ? data.look : { color: null, logo: null }
  // Before anything is drawn, so that nobody sees it change.
  useLayoutEffect(() => showColor(color), [color])
  useLayoutEffect(() => {
    document.querySelector('link[rel=icon]')?.setAttribute('href', logo ?? '/icon.svg')
  }, [logo])
  return null
}

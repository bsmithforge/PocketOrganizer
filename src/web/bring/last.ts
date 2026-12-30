// What was last brought in, remembered for as long as it can be undone. The notice that offers Undo goes after a few
// seconds, and a reload takes it away at once. This tab remembers it longer, only for whoever brought it in.

import { useRouter } from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { EntryType } from '../../shared/types.ts'
import { isAbout, queries, send } from '../api.ts'
import { notify } from '../parts/notice.tsx'
import { useMe } from '../screens/shell.tsx'
import { pageOf } from './from.ts'
import { refresh } from './look.ts'

export interface Brought {
  /** What the server knows it by. */
  id: string
  name: string
  /** When it came in. */
  at: number
  /** Who brought it in. Everyone has one place, so this says which place too. */
  person: string
  /** The ID of the type whose list it went into. Missing when it was everything. */
  list?: string
  /** Whether it made that type, which goes with it. */
  isNew?: boolean
}

/** How long the server can undo it. */
const lasts = 10 * 60_000
const place = 'brought-in'

const listeners = new Set<() => void>()
const listen = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
/** A browser can refuse to keep anything. Then only the notice offers Undo. */
const read = () => {
  try {
    return sessionStorage.getItem(place)
  } catch {
    return null
  }
}
const write = (next: string | undefined) => {
  try {
    if (next === undefined) sessionStorage.removeItem(place)
    else sessionStorage.setItem(place, next)
  } catch {}
  for (const each of listeners) each()
}
const parsed = (kept: string | null): Brought | undefined => {
  try {
    return kept ? JSON.parse(kept) : undefined
  } catch {
    return undefined
  }
}

export const remember = (brought: Brought) => write(JSON.stringify(brought))
/** Something else may have been brought in since, which stays. */
const forget = (id: string) => {
  if (parsed(read())?.id === id) write(undefined)
}

/** What this person last brought into a list, or as everything without one, while it can still be undone. */
export function useBrought(list?: string): Brought | undefined {
  const { person } = useMe()
  const last = parsed(useSyncExternalStore(listen, read))
  const { id, at = 0 } = last ?? {}
  useEffect(() => {
    if (!id) return
    const timer = setTimeout(() => forget(id), at + lasts - Date.now())
    return () => clearTimeout(timer)
  }, [id, at])
  if (!last || last.person !== person.id || last.list !== list || at + lasts <= Date.now()) return undefined
  return last
}

/**
 * Takes it all back, and gives whether it did. When that can't be done any more, it says so and is offered no longer.
 * Anything else that goes wrong, such as a server that is away, is thrown, so that it can be tried again.
 */
export function useTakeBack() {
  const { t } = useTranslation()
  const router = useRouter()
  return async ({ id, name, list, isNew }: Omit<Brought, 'at' | 'person'>) => {
    try {
      await send('POST', `/imports/${id}/undo`)
    } catch (error) {
      const isChanged = isAbout(error, 'changed')
      if (!isChanged && !isAbout(error, 'not_found') && !isAbout(error, 'not_allowed')) throw error
      forget(id)
      notify({ text: t(isChanged ? 'bring.undoChanged' : 'bring.undoGone', { name }) })
      return false
    }
    forget(id)
    // The list someone looks at can be gone now. They go back to where they chose the folder it was made from.
    const made = isNew && queries.getQueryData<{ items: EntryType[] }>(['types'])?.items.find(each => each.id === list)
    if (made && router.state.location.pathname === `/t/${made.key}`)
      await router.navigate({ to: pageOf('new'), replace: true })
    await refresh()
    return true
  }
}

/** The same from a menu or a button, where nothing else says that it was done. */
export function useUndoBrought() {
  const { t } = useTranslation()
  const takeBack = useTakeBack()
  return async (last: Brought) => {
    if (await takeBack(last)) notify({ text: t('bring.undone', { name: last.name }) })
  }
}

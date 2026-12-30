// Asking the server what bringing something in would do, once at a time, its cards a page at a time, and what has to be
// read again once it is in.

import { skipToken, useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImportCards, ImportChoices, ImportPreview } from '../../shared/imports.ts'
import { ask, onRefused, queries, refreshAccess, refreshSession, send } from '../api.ts'
import { refreshLists } from '../entry/trash.tsx'
import { problemsIn } from '../parts/form.tsx'
import { oneAtATime } from './one-at-a-time.ts'
import type { Choices } from './said.ts'

type Looking = Omit<ImportChoices, 'marker'>

/**
 * Works out again what the server kept, such as after a reload or a change to a suggested type. It wants to hear what
 * to do with each name a type doesn't have before it will, so those it asks about are kept for now, as they are until
 * someone chooses.
 */
async function lookAt(id: string, body: Looking) {
  const look = (given: Looking) => send<ImportPreview>('POST', `/imports/${id}/choices`, given)
  try {
    return await look(body)
  } catch (error) {
    const unknown: NonNullable<Looking['unknown']> = {}
    for (const { code, field } of problemsIn(error)) {
      const [, type, name] = /^unknown\.([^.]+)\.(.+)$/s.exec(field ?? '') ?? []
      if (code !== 'required' || !type || !name) throw error
      unknown[type] = { ...unknown[type], [name]: 'keep' }
    }
    if (!Object.keys(unknown).length) throw error
    return look({ ...body, unknown })
  }
}

const none: Choices = { keep: {}, unknown: {}, trash: [], shape: {}, languages: true, past: {} }

/** What has to be worked out again on the server when it changes. */
const asked = ({ shape, languages }: Choices): Looking => ({
  ...(Object.keys(shape).length ? { shape } : {}),
  ...(languages ? {} : { languages: false }),
})
const isSame = (a: Choices, b: Choices) => JSON.stringify(asked(a)) === JSON.stringify(asked(b))

/** What it would do, and the choices that was worked out with, so that it is never taken for the answer to others. */
interface Looked {
  preview: ImportPreview
  chosen: Choices
}
const keyOf = (id: string) => ['import', id]
export const keepLook = (preview: ImportPreview, chosen = none) =>
  queries.setQueryData<Looked>(keyOf(preview.id), { preview, chosen })

/**
 * What bringing it in would do, with what someone has chosen so far. A choice that changes what would happen asks the
 * server again. It works out one thing at a time and refuses a second, so changes made meanwhile are asked about
 * together, once it is done.
 */
export function useLook(id: string) {
  const { data } = useQuery<Looked>({ queryKey: keyOf(id), queryFn: skipToken })
  const [choices, setChoices] = useState(() => queries.getQueryData<Looked>(keyOf(id))?.chosen ?? none)
  // Two changes can come before the page is drawn again, such as leaving a box by pressing a button. The second adds to
  // the first, so what was chosen last is kept here too.
  const newest = useRef(choices)
  const [isLooking, setLooking] = useState(false)
  const [error, setError] = useState<unknown>()
  const [look] = useState(() =>
    oneAtATime(async () => {
      const chosen = newest.current
      setError(undefined)
      try {
        keepLook(await lookAt(id, asked(chosen)).catch(onRefused), chosen)
      } catch (error) {
        setError(error)
      }
    }, setLooking),
  )
  useEffect(() => {
    if (!queries.getQueryData(keyOf(id))) look()
  }, [id, look])

  const choose = (next: (had: Choices) => Choices) => {
    const had = newest.current
    newest.current = next(had)
    setChoices(newest.current)
    if (!isSame(had, newest.current)) look()
  }
  /** Whether what is shown is what was last chosen, also before the page is drawn again. */
  const isCurrent = () => {
    const shown = queries.getQueryData<Looked>(keyOf(id))
    return !error && shown !== undefined && isSame(shown.chosen, newest.current)
  }
  return { preview: data?.preview, choices, choose, look, isLooking, isCurrent, error }
}

/** The first cards, and those asked for after them. They start again when what would happen is worked out again. */
export function useCards(preview: ImportPreview) {
  const first = () => ({ of: preview, cards: preview.cards, next: preview.next })
  const [kept, setPages] = useState(first)
  const pages = kept.of === preview ? kept : first()
  if (pages !== kept) setPages(pages)
  const busy = useRef<ImportPreview>(undefined)
  const [failed, setFailed] = useState<{ of: ImportPreview; error: unknown }>()
  const more = useCallback(async () => {
    if (busy.current === preview || pages.next === null) return
    busy.current = preview
    try {
      const found = await ask<ImportCards>(`/imports/${preview.id}/cards?after=${pages.next}`)
      setFailed(undefined)
      setPages(had =>
        had.of === preview ? { of: preview, cards: [...had.cards, ...found.cards], next: found.next } : had,
      )
    } catch (error) {
      setFailed({ of: preview, error })
    } finally {
      busy.current = undefined
    }
  }, [preview, pages.next])
  return { cards: pages.cards, next: pages.next, more, error: failed?.of === preview ? failed.error : undefined }
}

/** After bringing in, or taking it back, which can change entries, types, views and what someone may do with them. */
export async function refresh() {
  await Promise.all([
    refreshAccess(),
    refreshSession(),
    refreshLists(),
    ...['views', 'entry', 'log', 'sends', 'file', 'channels', 'brand'].map(key =>
      queries.invalidateQueries({ queryKey: [key] }),
    ),
  ])
}

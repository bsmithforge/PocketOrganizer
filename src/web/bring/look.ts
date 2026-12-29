// Asking the server what bringing something in would do, its cards a page at a time, and what has to be read again
// once it is in.

import { useCallback, useRef, useState } from 'react'
import type { ImportCards, ImportChoices, ImportPreview } from '../../shared/imports.ts'
import { ask, queries, refreshAccess, refreshSession, send } from '../api.ts'
import { refreshLists } from '../entry/trash.tsx'
import { problemsIn } from '../parts/form.tsx'

export type Looking = Omit<ImportChoices, 'marker'>

/**
 * Works out again what the server kept, such as after a reload or a change to a suggested type. It wants to hear what
 * to do with each name a type doesn't have before it will, so those it asks about are kept for now, as they are until
 * someone chooses.
 */
export async function lookAt(id: string, body: Looking = {}) {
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

// The "⋯" of a list: taking it out as files, bringing files in, which dropping them on the list does too, and taking
// that back.

import { useMutation } from '@tanstack/react-query'
import { DownloadIcon, EllipsisIcon, Undo2Icon, UploadIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { EntryType } from '../../shared/types.ts'
import type { Shape } from '../../shared/views.ts'
import { Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { downloadExport } from './download.ts'
import { droppedFiles, holdsFiles } from './gather.ts'
import { useBrought, useUndoBrought } from './last.ts'
import { useBringIn } from './start.tsx'

interface Props {
  type: EntryType
  /** How the list is shown now, so that the download holds the same entries. */
  shape: Shape
  text: string
  language: string | undefined
}

export function ListMenu({ type, shape, text, language }: Props) {
  const { t } = useTranslation()
  const canEdit = type.level === 'edit'
  const bring = useBringIn(type)
  const last = useBrought(type.id)
  const undo = useMutation({
    mutationFn: useUndoBrought(),
    // The menu is closed by then, so the notice says it.
    onError: error =>
      notify({
        text: problemsIn(error)
          .map(each => problemText(t, each))
          .join(' '),
      }),
  })
  const over = useDrop(canEdit, bring.isOpen, type.plural, found => void bring.take(() => found))
  const { match, conditions, sort, group } = shape
  const query = new URLSearchParams({
    type: type.id,
    ...(language ? { language } : {}),
    ...(text ? { text } : {}),
    shape: JSON.stringify({ match, conditions, sort, group }),
  })
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label={t('bring.more', { name: type.plural })} />}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto max-w-[min(24rem,calc(100vw-2rem))]">
          <DropdownMenuItem onClick={() => void downloadExport(t, `?${query}`)}>
            <DownloadIcon />
            {t('bring.download')}
          </DropdownMenuItem>
          {canEdit && (
            <DropdownMenuItem onClick={bring.choose}>
              <UploadIcon />
              {t('bring.menu')}
            </DropdownMenuItem>
          )}
          {last && (
            <DropdownMenuItem disabled={undo.isPending} onClick={() => undo.mutate(last)}>
              <Undo2Icon />
              <span className="min-w-0 break-words">{t('bring.undo', { name: last.name })}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {bring.dialog}
      {over !== undefined &&
        createPortal(
          <div
            data-slot="drop-area"
            className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-ring bg-background/60"
          >
            <p className="flex max-w-[calc(100%-2rem)] flex-col items-center gap-1 rounded-2xl bg-card px-5 py-3 text-center text-sm shadow-md">
              <span className="font-medium">{t('bring.drop', { count: over, type: type.plural })}</span>
              <span className="text-muted-foreground">{t('bring.dropHint')}</span>
            </p>
          </div>,
          document.body,
        )}
    </>
  )
}

/**
 * Takes files held over the page. Gives how many are held, while they are. Someone who may only look is told why
 * nothing happens, rather than having the browser open the file in place of the app.
 */
function useDrop(
  mayBring: boolean,
  busy: boolean,
  plural: string,
  take: (found: ReturnType<typeof droppedFiles>) => void,
) {
  const { t } = useTranslation()
  const [over, setOver] = useState<number>()
  const latest = useRef({ busy, take, plural, t })
  useLayoutEffect(() => {
    latest.current = { busy, take, plural, t }
  })
  useEffect(() => {
    // A picture dragged from this page isn't brought into it.
    let fromHere = false
    let left: number | undefined
    const carries = (event: DragEvent) =>
      !fromHere && !event.defaultPrevented && !latest.current.busy && holdsFiles(event.dataTransfer)
    const dragover = (event: DragEvent) => {
      if (!carries(event)) return
      event.preventDefault()
      if (!mayBring) return
      setOver(event.dataTransfer!.items.length)
      // Dragging over goes on all the time, so a moment without it means that it left.
      clearTimeout(left)
      left = window.setTimeout(() => setOver(undefined), 200)
    }
    const drop = (event: DragEvent) => {
      setOver(undefined)
      if (!carries(event)) return
      event.preventDefault()
      const { t, plural, take } = latest.current
      if (!mayBring) return notify({ text: t('bring.onlyLook', { type: plural }) })
      take(droppedFiles(event.dataTransfer!))
    }
    const start = () => {
      fromHere = true
    }
    const end = () => {
      fromHere = false
    }
    const listening = [
      ['dragstart', start],
      ['dragend', end],
      ['dragover', dragover],
      ['drop', drop],
    ] as const
    for (const [name, listener] of listening) document.addEventListener(name, listener as EventListener)
    return () => {
      clearTimeout(left)
      for (const [name, listener] of listening) document.removeEventListener(name, listener as EventListener)
    }
  }, [mayBring])
  return over
}

// One notice for the whole app, which says what was just done and can take it back. A dark pill near the bottom of
// the page. It stays in the signed-in shell, so that Undo survives a change of page. Ctrl or Cmd and Z also undo,
// unless the focus is in something being written, where they undo the typing.

import { useMutation } from '@tanstack/react-query'
import { XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ProblemText } from './form.tsx'

interface Notice {
  text: string
  undo?: () => Promise<void>
  afterUndo?: () => void
}

/** How long a notice stays, unless it has the focus or the pointer. */
const stays = 8000

let show: ((notice: Notice) => void) | undefined
export function notify(notice: Notice) {
  show?.(notice)
}

let count = 0

export function Notices() {
  const [waiting, setWaiting] = useState<(Notice & { id: number })[]>([])
  useEffect(() => {
    show = notice => setWaiting(all => [...all, { ...notice, id: ++count }])
    return () => {
      show = undefined
    }
  }, [])
  const first = waiting[0]
  return (
    first && (
      <Message key={first.id} notice={first} close={() => setWaiting(all => all.filter(each => each !== first))} />
    )
  )
}

/** Whether keys go to something being written, which has an Undo of its own. */
const isWriting = (element: Element | null) =>
  element instanceof HTMLElement &&
  (element.isContentEditable ||
    element.matches('input:not([type=checkbox],[type=radio],[type=button]), textarea, select'))

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)

function Message({ notice, close }: { notice: Notice; close: () => void }) {
  const { t } = useTranslation()
  const bar = useRef<HTMLElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: async () => notice.undo?.(),
    onSuccess: () => {
      leave()
      requestAnimationFrame(() => notice.afterUndo?.())
    },
  })
  // Where the keyboard was, to go back there once the notice goes.
  const from = useRef<Element | null>(null)
  const leave = () => {
    const wasHere = bar.current?.contains(document.activeElement)
    close()
    if (wasHere && from.current instanceof HTMLElement && from.current.isConnected) from.current.focus()
  }

  // Reached with the keyboard as easily as the button that did the work: the focus goes to Undo, unless it is in
  // something being written. There, Ctrl or Cmd and Z are as close.
  useEffect(() => {
    from.current = document.activeElement
    requestAnimationFrame(() => {
      if (!isWriting(document.activeElement)) (undoButton.current ?? bar.current)?.focus({ preventScroll: true })
    })
  }, [])
  useEffect(() => {
    if (!notice.undo) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
      if (isWriting(document.activeElement) || isPending) return
      event.preventDefault()
      mutate()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [notice.undo, isPending, mutate])
  useEffect(() => {
    if (hover || focus || isPending || error) return
    const timer = setTimeout(leave, stays)
    return () => clearTimeout(timer)
  })
  return (
    <section
      ref={bar}
      role="status"
      tabIndex={-1}
      data-slot="notice"
      className="fixed inset-x-3 bottom-4 z-40 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-3xl bg-foreground py-1.5 ps-4 pe-1.5 text-sm text-background shadow-lg outline-none"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={event => setFocus(event.currentTarget.contains(event.relatedTarget))}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        reset()
        leave()
      }}
    >
      <p className="min-w-0 flex-1 py-1 break-words">{notice.text}</p>
      {notice.undo && (
        <button
          ref={undoButton}
          type="button"
          disabled={isPending}
          className="flex h-8 items-center gap-2 rounded-full px-3 font-semibold outline-none hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background/60 disabled:opacity-60"
          onClick={() => mutate()}
        >
          {t('thing.undo')}
          <kbd className="font-sans text-xs font-normal opacity-70">
            {t(isMac() ? 'thing.undoMac' : 'thing.undoKeys')}
          </kbd>
        </button>
      )}
      <button
        type="button"
        disabled={isPending}
        aria-label={t('close')}
        className="grid size-8 place-items-center rounded-full outline-none hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background/60"
        onClick={() => {
          reset()
          leave()
        }}
      >
        <XIcon className="size-4" />
      </button>
      {error && (
        <div className="w-full rounded-xl bg-background px-3 py-1.5 text-foreground">
          <ProblemText error={error} />
        </div>
      )}
    </section>
  )
}

// Stays in the signed-in shell so that Undo survives a change of page.

import { useMutation } from '@tanstack/react-query'
import { XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './button.tsx'
import { ProblemText } from './form.tsx'
import { panel } from './panel.tsx'

interface Notice {
  text: string
  undo?: () => Promise<void>
  afterUndo?: () => void
}

let show: ((notice: Notice) => void) | undefined
export function notify(notice: Notice) {
  show?.(notice)
}

export function Notices() {
  const [waiting, setWaiting] = useState<Notice[]>([])
  useEffect(() => {
    show = notice => setWaiting(all => [...all, notice])
    return () => {
      show = undefined
    }
  }, [])
  const first = waiting[0]
  return first && <Message notice={first} close={() => setWaiting(all => all.filter(each => each !== first))} />
}

function Message({ notice, close }: { notice: Notice; close: () => void }) {
  const { t } = useTranslation()
  const bar = useRef<HTMLElement>(null)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: async () => notice.undo?.(),
    onSuccess: () => {
      close()
      requestAnimationFrame(() => notice.afterUndo?.())
    },
  })
  useEffect(() => {
    bar.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (hover || focus || isPending || error) return
    const timer = setTimeout(close, 15000)
    return () => clearTimeout(timer)
  }, [close, hover, focus, isPending, error])
  return (
    <section
      ref={bar}
      role="status"
      tabIndex={-1}
      {...panel('bar', 'fixed inset-x-3 mx-auto w-fit max-w-[calc(100%-1.5rem)] z-40')}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={event => setFocus(event.currentTarget.contains(event.relatedTarget))}
    >
      <p className="min-w-0 flex-1 break-words text-sm">{notice.text}</p>
      {notice.undo && (
        <Button size="sm" variant="outline" disabled={isPending} onClick={() => mutate()}>
          {t('thing.undo')}
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        disabled={isPending}
        aria-label={t('close')}
        onClick={() => {
          reset()
          close()
        }}
      >
        <XIcon />
      </Button>
      <ProblemText error={error} />
    </section>
  )
}

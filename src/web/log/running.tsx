// A running field in an entry: its newest value, since when, and a way to add the next one.

import { PlusIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Last } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { FormState } from '../entry/fields.tsx'
import type { InputField } from '../entry/input.tsx'
import { Value } from '../entry/value.tsx'
import { Button } from '../parts/button.tsx'
import { formatWhen } from '../text/format.ts'
import { Say } from './say.tsx'

/** The newest value that is in the log, and when it was added there. */
export interface Newest {
  value: unknown
  last?: Last | undefined
}

/** When it last got a value, with a way to the ones before. */
export function Since({ last, onShow, className = '' }: { last: Last; onShow?: () => void; className?: string }) {
  const { t } = useTranslation()
  const { at, by, count } = last
  return (
    <p className={`flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground ${className}`}>
      <span>{t('log.said', { time: formatWhen(at), name: by.name })}</span>
      {onShow && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onShow}>
          {t('log.values', { count })}
        </Button>
      )}
    </p>
  )
}

export function Running({
  id,
  fieldId,
  field,
  form,
  left,
  onLeft,
  className = '',
}: {
  /** Of the input, or of what opens it. Its label has the same ID with "-label" after it. */
  id: string
  fieldId: string
  field: InputField
  form: FormState
  /** A value that was typed before the field became a running one. */
  left?: unknown
  onLeft?: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const isLeft = !isEmpty(left)
  const [open, setOpen] = useState(false)
  const { value, last } = form.newest(fieldId)
  const close = () => {
    setOpen(false)
    onLeft?.()
  }
  // Goes on from the button again, unless someone went somewhere else in the meantime.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) document.getElementById(id)?.focus()
    wasOpen.current = open
  }, [open, id])
  const onShow = last && form.onShowLog && (() => form.onShowLog!(fieldId))
  const now: ReactNode = isEmpty(value) ? (
    <span className="text-muted-foreground">{t(last ? 'log.empty' : 'log.nothingYet')}</span>
  ) : (
    <Value field={field} value={value} linked={form.linked} />
  )
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div aria-live="polite" className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <div className="min-w-0">{now}</div>
          {last && <Since last={last} {...(onShow ? { onShow } : {})} />}
        </div>
        {!open && !isLeft && (
          <Button id={id} variant="ghost" size="sm" aria-labelledby={`${id}-label ${id}`} onClick={() => setOpen(true)}>
            <PlusIcon data-icon="inline-start" />
            {t('log.newValue')}
          </Button>
        )}
      </div>
      {(open || isLeft) && (
        <Say
          autoFocus={open}
          id={id}
          field={field}
          start={left}
          canEmpty={!isEmpty(value)}
          onSend={(said, once) => form.onAdd({ ...said, field: fieldId }, once)}
          onSent={close}
          onCancel={close}
          linked={form.linked}
          onPicked={form.onPicked}
          self={form.self}
        />
      )}
    </div>
  )
}

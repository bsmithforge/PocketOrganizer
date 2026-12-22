// Whether a cell of the grid goes, is on hold or doesn't go, changed where a list shows it.

import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import type { Release } from '../../shared/sending.ts'
import { send } from '../api.ts'
import { ProblemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { refresh } from '../sending/work.ts'
import { AtRest, Over, useRefocus } from './inline.tsx'

export function InlineCell({
  entry,
  release,
  label,
  text,
}: {
  entry: ListedEntry
  release: Release
  label: string
  text: string
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRefocus(editing, button)
  const close = (again: boolean) => {
    refocus(again)
    setEditing(false)
  }
  const state = release.going ? (release.hold ? 'hold' : 'going') : 'not_going'
  // Each cell has its own marker, as in the grid, so planning one never gets in the way of another.
  const change = useMutation({
    mutationFn: (next: string) =>
      send('PATCH', `/entries/${entry.id}/releases/${release.language}/${release.channel}`, {
        marker: release.marker,
        ...(next === 'not_going' ? { going: false } : { going: true, hold: next === 'hold' }),
      }),
    onSettled: () => refresh(entry.id),
  })
  return (
    <div className="flex min-w-28 flex-col items-start gap-1">
      {editing ? (
        <Over text={text}>
          <Select
            aria-label={label}
            value={state}
            disabled={change.isPending}
            autoFocus
            onChange={({ target }) => {
              change.mutate(target.value)
              close(true)
            }}
            onKeyDown={event => {
              if (event.key !== 'Escape' && event.key !== 'Enter') return
              event.preventDefault()
              close(true)
            }}
            onBlur={() => close(false)}
          >
            <option value="going">{t('sending.states.to_do')}</option>
            <option value="hold">{t('sending.hold')}</option>
            <option value="not_going">{t('sending.states.not_going')}</option>
          </Select>
        </Over>
      ) : (
        <AtRest ref={button} name={label} text={text} onOpen={() => setEditing(true)}>
          {/* On a phone, a state says nothing without its channel. */}
          <span className="sm:hidden">{t('list.nameOf', { name: label })} </span>
          {text}
        </AtRest>
      )}
      {change.isPending && (
        <span role="status" className="text-xs text-muted-foreground">
          {t('entry.saving')}
        </span>
      )}
      <ProblemText error={change.error} />
    </div>
  )
}

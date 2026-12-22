// A quick status change for a sending cell shown in a list.

import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import type { Release } from '../../shared/sending.ts'
import { send } from '../api.ts'
import { ProblemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { refresh } from '../sending/work.ts'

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
  const state = release.going ? (release.hold ? 'hold' : 'going') : 'not_going'
  const change = useMutation({
    mutationFn: (next: string) =>
      send('PATCH', `/entries/${entry.id}/releases/${release.language}/${release.channel}`, {
        marker: release.marker,
        ...(next === 'not_going' ? { going: false } : { going: true, hold: next === 'hold' }),
      }),
    onSettled: () => refresh(entry.id),
  })
  return (
    <div className="flex min-w-28 flex-col items-start gap-1" data-inline-cell>
      {editing ? (
        <Select
          aria-label={t('list.changeValue', { name: label })}
          value={state}
          disabled={change.isPending}
          autoFocus
          onChange={({ target }) => change.mutate(target.value)}
          onBlur={() => setEditing(false)}
        >
          <option value="going">{t('sending.states.to_do')}</option>
          <option value="hold">{t('sending.hold')}</option>
          <option value="not_going">{t('sending.states.not_going')}</option>
        </Select>
      ) : (
        <button
          type="button"
          className="max-w-full truncate text-start hover:underline focus-visible:underline"
          aria-label={t('list.changeValue', { name: label })}
          onClick={() => setEditing(true)}
        >
          <span className="sr-only sm:hidden">{label}: </span>
          {text}
        </button>
      )}
      <span role="status" className="text-xs text-muted-foreground">
        {change.isPending ? t('entry.saving') : change.isSuccess ? t('saved') : null}
      </span>
      <ProblemText error={change.error} />
    </div>
  )
}

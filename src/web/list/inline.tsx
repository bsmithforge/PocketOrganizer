// A small value editor for fields whose list value can be saved without opening the entry.

import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry, ListedEntry } from '../../shared/entries.ts'
import type { Field } from '../../shared/types.ts'
import { send } from '../api.ts'
import { ValueInput } from '../entry/input.tsx'
import { refreshLists } from '../entry/trash.tsx'
import { ProblemText } from '../parts/form.tsx'

export const inlineEditable = (field: Field) => ['choice', 'toggle', 'date', 'date_time'].includes(field.kind)

export function InlineValue({ field, entry, language }: { field: Field; entry: ListedEntry; language?: string }) {
  const { t } = useTranslation()
  const id = useId()
  const [pending, setPending] = useState<{ value: unknown; marker: string }>()
  const current = entry.values[field.key]
  const shown = pending?.marker === entry.marker ? pending.value : current
  useEffect(() => {
    if (pending && pending.marker !== entry.marker) setPending(undefined)
  }, [entry.marker, pending])
  const change = useMutation({
    mutationFn: (value: unknown) =>
      send<Entry>('PATCH', `/entries/${entry.id}${language ? `?language=${encodeURIComponent(language)}` : ''}`, {
        marker: entry.marker,
        values: { [field.key]: value },
      }),
    onMutate: value => setPending({ value, marker: entry.marker }),
    onSettled: () => refreshLists(),
  })
  if (!inlineEditable(field)) return null
  return (
    <div className="flex min-w-24 flex-col items-start gap-1" data-inline-value>
      <ValueInput
        field={field}
        value={shown}
        onChange={value => change.mutate(value)}
        linked={[]}
        onPicked={() => {}}
        self={undefined}
        attributes={{ id, 'aria-label': t('list.changeValue', { name: field.name }) }}
      />
      <span role="status" className="text-xs text-muted-foreground">
        {change.isPending ? t('entry.saving') : change.isSuccess ? t('saved') : null}
      </span>
      <ProblemText error={change.error} />
    </div>
  )
}

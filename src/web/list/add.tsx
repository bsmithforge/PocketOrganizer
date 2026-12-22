// Adds an entry without leaving the list. The same line is used by full lists and home widgets.

import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry } from '../../shared/entries.ts'
import type { EntryType } from '../../shared/types.ts'
import { queries, send } from '../api.ts'
import { newId } from '../entry/id.ts'
import { refreshLists } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'

export function AddEntryLine({ type }: { type: EntryType }) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const title = type.fields.find(each => each.title)!
  const add = useMutation({
    mutationFn: (name: string) =>
      send<Entry>('POST', '/entries', { type: type.id, values: { [title.key]: name }, extra: [], once: newId() }),
    onSuccess: async () => {
      setValue('')
      await refreshLists()
      queries.invalidateQueries({ queryKey: ['home'] })
      requestAnimationFrame(() => input.current?.focus())
    },
  })
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={event => {
        event.preventDefault()
        const name = value.trim()
        if (name && !add.isPending) add.mutate(name)
        else input.current?.focus()
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t('entry.addName', { name: type.name })}
      </label>
      <Input
        ref={input}
        id={id}
        value={value}
        placeholder={t('entry.addName', { name: type.name })}
        aria-busy={add.isPending || undefined}
        onChange={({ target }) => {
          setValue(target.value)
          if (add.error) add.reset()
        }}
      />
      <Button type="submit" variant="outline" disabled={add.isPending} focusableWhenDisabled>
        {t('entry.addLine')}
      </Button>
      <ProblemText error={add.error} />
    </form>
  )
}

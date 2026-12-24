// Adds an entry without leaving the list. The same line is used by full lists and home widgets.

import { PlusIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry } from '../../shared/entries.ts'
import type { EntryType } from '../../shared/types.ts'
import { queries, send } from '../api.ts'
import { newId } from '../entry/id.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { inSentence } from '../text/format.ts'

export function AddEntryLine({ type }: { type: EntryType }) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState<unknown>()
  const [added, setAdded] = useState<string>()
  const title = type.fields.find(each => each.title)!
  const label = t('entry.addNew', { name: inSentence(type.name, type.language) })

  // The line is ready for the next name at once, so that a list of names can be typed without waiting.
  const add = async (name: string) => {
    setBusy(count => count + 1)
    setError(undefined)
    try {
      await send<Entry>('POST', '/entries', { type: type.id, values: { [title.key]: name }, extra: [], once: newId() })
      setAdded(name)
      // As after any change to an entry, without loading what the trash needs onto the home screen.
      await Promise.all(
        ['entries', 'types', 'linked', 'search', 'home'].map(key => queries.invalidateQueries({ queryKey: [key] })),
      )
    } catch (error) {
      setError(error)
      // Nothing typed is lost. The name comes back, unless the next one is being typed.
      setValue(now => (now.trim() ? now : name))
    } finally {
      setBusy(count => count - 1)
    }
  }
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={event => {
        event.preventDefault()
        const name = value.trim()
        input.current?.focus()
        if (!name) return
        setValue('')
        void add(name)
      }}
    >
      <div className="relative flex items-center">
        <PlusIcon aria-hidden className="pointer-events-none absolute start-2.5 size-4 text-muted-foreground" />
        {/* No edge until it is reached, so that it reads as one more line of the list. */}
        <Input
          ref={input}
          id={id}
          value={value}
          aria-label={label}
          placeholder={label}
          aria-busy={busy > 0 || undefined}
          autoComplete="off"
          className="border-transparent bg-transparent ps-8 pe-16 shadow-none hover:border-input dark:bg-transparent"
          onChange={({ target }) => {
            setValue(target.value)
            if (error) setError(undefined)
          }}
        />
        {value.trim() && (
          <Button type="submit" size="sm" variant="ghost" className="absolute end-0.5">
            {t('entry.addLine')}
          </Button>
        )}
      </div>
      <span role="status" className="ps-8 text-xs text-muted-foreground empty:hidden">
        {added && !error ? t('entry.addedName', { name: added }) : null}
      </span>
      <ProblemText error={error} />
    </form>
  )
}

// Choosing what an entry links to.

import { Combobox } from '@base-ui/react/combobox'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { LinkIcon, SearchIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import type { List } from '../../shared/people.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { ask, useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import type { InputAttributes } from './input.tsx'
import { LinkedName } from './value.tsx'

interface Props {
  field: Pick<Field, 'to' | 'many' | 'name'>
  value: string[]
  onChange: (value: string[]) => void
  linked: Linked[]
  /** Keeps what something is called, until the server says it. */
  onPicked: (picked: Linked) => void
  /** Makes a new target when the person types a name that is not there yet. */
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
  /** This entry, which can't link to itself. */
  self: string | undefined
  /** Others that aren't offered, because they are linked to in another way. */
  without?: string[]
  attributes: InputAttributes
  /** For choosing without linking, such as in a filter. */
  words?: { button: string; search: string } | undefined
}

export function Links({
  field,
  value,
  onChange,
  linked,
  onPicked,
  onCreate,
  self,
  without = [],
  attributes,
  words,
}: Props) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul {...panel('list', 'rounded-lg')}>
          {value.map(id => {
            const name =
              id === 'other' ? t('entry.hidden') : linked.find(each => each.id === id)?.title || t('entry.untitled')
            return (
              <li key={id} className="flex items-center justify-between gap-2 py-1 ps-2.5 pe-1 text-sm">
                <LinkedName id={id} linked={linked} />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 text-muted-foreground"
                  aria-label={t('entry.unlink', { name })}
                  onClick={() => onChange(value.filter(each => each !== id))}
                >
                  <XIcon />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {(field.many || !value.length) && (
        <Picker
          to={field.to ?? []}
          without={[...value, ...without, ...(self ? [self] : [])]}
          attributes={attributes}
          words={words ?? { button: t('entry.link'), search: t('entry.linkSearch') }}
          onPick={picked => {
            onPicked(picked)
            onChange([...value, picked.id])
          }}
          onCreate={onCreate}
        />
      )}
    </div>
  )
}

/** Looks for entries by their name while someone types. */
export function useFound({
  text,
  to,
  without,
  enabled,
}: {
  text: string
  /** The types to look in, or none for all of them. */
  to: string[]
  without: string[]
  enabled: boolean
}) {
  const { data: types = [] } = useTypes()
  const allowed = to.length ? types.filter(each => to.includes(each.id)) : types
  const search = new URLSearchParams({
    text,
    title: 'true',
    ...(to.length ? { types: allowed.map(each => each.id).join(',') } : {}),
  })
  const { data, error, isPending, isPlaceholderData } = useQuery({
    queryKey: ['search', search.toString()],
    queryFn: () => ask<List<Linked>>(`/search?${search}`),
    enabled: enabled && allowed.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 5000,
  })
  const items = (data?.items ?? []).filter(each => !without.includes(each.id))
  return { items, error, nothing: !error && !isPending && !isPlaceholderData && !items.length, types: allowed }
}

export function EntryOption({ entry, types }: { entry: Linked; types: EntryType[] }) {
  const { t } = useTranslation()
  const type = types.find(each => each.id === entry.type)
  return (
    <Combobox.Item
      value={entry}
      data-slot="option"
      className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent"
    >
      {type && <TypeIcon {...type} className="size-5 rounded" />}
      <span className="min-w-0 flex-1 truncate">{entry.title || t('entry.untitled')}</span>
      {type && types.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{type.name}</span>}
    </Combobox.Item>
  )
}

function Picker({
  to,
  without,
  attributes,
  words,
  onPick,
  onCreate,
}: {
  to: string[]
  without: string[]
  attributes: Props['attributes']
  words: NonNullable<Props['words']>
  onPick: (picked: Linked) => void
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [createError, setCreateError] = useState<unknown>()
  const { items, error, nothing, types } = useFound({ text, to, without, enabled: open })
  const newType = onCreate && types.length === 1 && text.trim() && nothing ? types[0] : undefined
  const options: (Linked | NewLink)[] = newType
    ? [...items, { newLink: true, type: newType, title: text.trim() }]
    : items
  // "Nothing found" would be wrong when there may be something that this person just can't see.
  if (!types.length) return <p className="text-sm text-muted-foreground">{t('entry.linkNotAllowed')}</p>
  return (
    <Combobox.Root
      items={options}
      filter={null}
      autoHighlight
      value={null}
      open={open}
      onOpenChange={open => {
        setOpen(open)
        if (!open) {
          setText('')
          setCreateError(undefined)
        }
      }}
      inputValue={text}
      onInputValueChange={(text, { reason }) => setText(reason === 'item-press' ? '' : text)}
      itemToStringLabel={(each: Linked | NewLink) => each.title}
      onValueChange={async (picked: Linked | NewLink | null) => {
        if (!picked) return
        if ('newLink' in picked) {
          try {
            setCreateError(undefined)
            onPick(await onCreate!(picked.type, picked.title))
            setOpen(false)
            setText('')
          } catch (error) {
            setCreateError(error)
            setText(picked.title)
          }
          return
        }
        onPick(picked)
        setText('')
      }}
    >
      <Combobox.Trigger
        {...attributes}
        // Its own text says what it does, and the label which field it is for.
        aria-labelledby={`${attributes.id}-label ${attributes.id}`}
        render={<Button variant="outline" size="sm" className="self-start bg-card" />}
      >
        <LinkIcon data-icon="inline-start" />
        {words.button}
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50 outline-none">
          <Combobox.Popup
            data-slot="popover"
            aria-label={words.search}
            className="max-h-(--available-height) w-80 max-w-(--available-width) overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
          >
            <div className="relative mb-1">
              <SearchIcon
                aria-hidden
                className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground"
              />
              <Combobox.Input
                render={<Input className="ps-8" />}
                aria-label={words.search}
                placeholder={words.search}
              />
            </div>
            <Combobox.Status className="px-2 py-1.5 text-muted-foreground empty:hidden">
              {createError ? (
                <ProblemText error={createError} />
              ) : error ? (
                <ProblemText error={error} />
              ) : (
                nothing && t(text.trim() ? 'entry.linkNothing' : 'entry.linkEmpty')
              )}
            </Combobox.Status>
            <Combobox.List>
              {(each: Linked | NewLink) =>
                'newLink' in each ? (
                  <Combobox.Item
                    value={each}
                    data-slot="option"
                    className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent"
                  >
                    <LinkIcon aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {t('entry.newLink', { name: each.type.name, title: each.title })}
                    </span>
                  </Combobox.Item>
                ) : (
                  <EntryOption key={each.id} entry={each} types={types} />
                )
              }
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

interface NewLink {
  newLink: true
  type: EntryType
  title: string
}

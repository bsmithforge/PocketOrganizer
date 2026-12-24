// Choosing what an entry links to.

import { Combobox } from '@base-ui/react/combobox'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { LinkIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import type { List } from '../../shared/people.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { ask, useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { focusOnArrival, typeAhead, useSearch } from '../parts/type-ahead.ts'
import { TypeIcon } from '../parts/type-icon.tsx'
import { inSentence } from '../text/format.ts'
import type { InputAttributes } from './input.tsx'
import { LinkedName } from './value.tsx'

interface Props {
  field: Pick<Field, 'to' | 'many' | 'name'>
  value: string[]
  onChange: (value: string[]) => void
  linked: Linked[]
  /** Keeps what something is called, until the server says it. */
  onPicked: (picked: Linked) => void
  /** Adds an entry to link to, from the name that was typed. */
  onCreate?: ((type: EntryType, title: string) => Promise<Linked>) | undefined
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

/** Names that differ only in capitals or spaces are the same name. */
const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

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
      {type && <TypeIcon icon={type.icon} color={type.color} className="size-5 rounded" />}
      <span className="min-w-0 flex-1 truncate">{entry.title || t('entry.untitled')}</span>
      {type && types.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{type.name}</span>}
    </Combobox.Item>
  )
}

/** An entry that isn't there yet, to add with the name that was typed. */
interface ToAdd {
  add: EntryType
  title: string
}

/** Only for links to a few types, since offering a new one of every type would bury what was found. */
const mostToAdd = 3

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
  onCreate?: Props['onCreate']
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const adding = useMutation({
    mutationFn: ({ add, title }: ToAdd) => onCreate!(add, title),
    onSuccess: picked => {
      onPick(picked)
      search.change(false)
    },
  })
  // Reaching for a link is reaching for its search.
  const search = useSearch(() => {
    setText('')
    adding.reset()
  }, Boolean(attributes.autoFocus))
  const { open } = search
  // Its box comes a moment after it opens, so what is typed first goes to the button and then into the box.
  const toBox = useCallback(
    (input: HTMLInputElement | null) => {
      search.box.current = input
      focusOnArrival(input)
    },
    [search.box],
  )
  const { items, error, nothing, types } = useFound({ text, to, without, enabled: open })
  const title = text.trim()
  // Also when something else matches, because "Ada" may be someone else than the Ada that is there.
  const toAdd: ToAdd[] =
    onCreate && title && to.length && types.length <= mostToAdd
      ? types
          .filter(type => type.level === 'edit')
          .filter(type => !items.some(each => each.type === type.id && plain(each.title) === plain(title)))
          .map(add => ({ add, title }))
      : []
  // "Nothing found" would be wrong when there may be something that this person just can't see.
  if (!types.length) return <p className="text-sm text-muted-foreground">{t('entry.linkNotAllowed')}</p>
  return (
    <Combobox.Root
      items={[...items, ...toAdd]}
      filter={null}
      autoHighlight
      value={null}
      open={open}
      onOpenChange={search.change}
      inputValue={text}
      onInputValueChange={(text, { reason }) => {
        // Only what is typed. Opening it must not take away what was typed on the button.
        if (reason === 'item-press') setText('')
        else if (reason === 'input-change' || reason === 'input-clear') setText(text)
      }}
      itemToStringLabel={(each: Linked | ToAdd) => each.title}
      onValueChange={(picked: Linked | ToAdd | null) => {
        if (!picked) return
        if ('add' in picked) return adding.mutate(picked)
        onPick(picked)
        setText('')
      }}
    >
      <Combobox.Trigger
        {...attributes}
        // Its own text says what it does, and the label which field it is for.
        aria-labelledby={`${attributes.id}-label ${attributes.id}`}
        onKeyDown={typeAhead(text, typed => {
          setText(typed)
          search.change(true)
        })}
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
                ref={toBox}
                render={<Input className="ps-8" />}
                aria-label={words.search}
                placeholder={words.search}
              />
            </div>
            <Combobox.Status className="px-2 py-1.5 text-muted-foreground empty:hidden">
              {error || adding.error ? (
                <ProblemText error={error ?? adding.error} />
              ) : (
                nothing && !toAdd.length && t(text.trim() ? 'entry.linkNothing' : 'entry.linkEmpty')
              )}
            </Combobox.Status>
            <Combobox.List>
              {(each: Linked | ToAdd) =>
                'add' in each ? (
                  <Combobox.Item
                    key={`new ${each.add.id}`}
                    value={each}
                    disabled={adding.isPending}
                    data-slot="option"
                    className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-link outline-none data-highlighted:bg-accent"
                  >
                    <PlusIcon aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {t('entry.newLink', { name: inSentence(each.add.name, each.add.language), title: each.title })}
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

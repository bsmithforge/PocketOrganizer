// "+ Add…": finds an empty field of the type by its name, or adds one for this entry only.

import { Combobox } from '@base-ui/react/combobox'
import { PlusIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Field } from '../../shared/types.ts'
import { Input } from '../parts/input.tsx'
import { typeAhead, useSearch } from '../parts/type-ahead.ts'

type Choice = { field: Field } | { own: string }

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

export function AddField({
  fields,
  taken,
  canOwn,
  onField,
  onOwn,
}: {
  /** The type's fields that are empty. */
  fields: Field[]
  /** Names that a field of its own can't have, because a field has them already. */
  taken: string[]
  canOwn: boolean
  onField: (field: Field) => void
  onOwn: (name: string) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const search = useSearch(() => setText(''))
  // What was chosen opens a line that takes the focus. Only without a choice does it go back to the button.
  const chose = useRef(false)
  const name = text.trim().replace(/\s+/g, ' ')
  const found = fields.filter(each => plain(each.name).includes(plain(name)))
  const isTaken = taken.some(each => plain(each) === plain(name))
  const choices: Choice[] = [...found.map(field => ({ field })), ...(canOwn && name && !isTaken ? [{ own: name }] : [])]
  return (
    <Combobox.Root
      items={choices}
      filter={null}
      autoHighlight
      value={null}
      inputValue={text}
      onInputValueChange={(text, { reason }) => {
        // Only what is typed. Opening it must not take away what was typed on the button.
        if (reason === 'item-press') setText('')
        else if (reason === 'input-change' || reason === 'input-clear') setText(text)
      }}
      open={search.open}
      onOpenChange={(open, details) => {
        if (search.change(open, details) && open) chose.current = false
      }}
      itemToStringLabel={(each: Choice) => ('field' in each ? each.field.name : each.own)}
      onValueChange={(chosen: Choice | null) => {
        if (!chosen) return
        chose.current = true
        setText('')
        // At once, so that what is typed straight after it lands in the line it opens, and not in the search.
        flushSync(() => ('field' in chosen ? onField(chosen.field) : onOwn(chosen.own)))
      }}
    >
      <Combobox.Trigger
        data-slot="add-any"
        data-part="add-any"
        data-back
        // A combobox isn't named by its text.
        aria-label={t('thing.add')}
        onKeyDown={typeAhead(text, typed => {
          setText(typed)
          chose.current = false
          search.change(true)
        })}
        className="flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm text-link outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <PlusIcon aria-hidden className="size-3.5" />
        {t('thing.add')}
      </Combobox.Trigger>
      <Combobox.Portal keepMounted>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50 outline-none">
          <Combobox.Popup
            // Asked more than once while it closes, so what was chosen is only forgotten when it opens again.
            finalFocus={() => !chose.current}
            data-slot="popover"
            // It stays in the page while it is closed, hidden, and only has a name while it shows.
            aria-label={search.open ? t('page.addWhat') : undefined}
            className="max-h-(--available-height) w-72 max-w-(--available-width) overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
          >
            <Combobox.Input
              ref={search.box}
              render={<Input className="mb-1" />}
              aria-label={search.open ? t('page.addWhat') : undefined}
              placeholder={t('page.addWhat')}
              maxLength={100}
            />
            <Combobox.Status className="px-2 py-1.5 text-muted-foreground empty:hidden">
              {!choices.length && t(name ? (canOwn ? 'page.addTaken' : 'page.addMost') : 'page.addHint')}
            </Combobox.Status>
            <Combobox.List>
              {(each: Choice) => (
                <Combobox.Item
                  key={'field' in each ? each.field.id : 'own'}
                  value={each}
                  data-slot="option"
                  className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent"
                >
                  {'field' in each ? (
                    each.field.name
                  ) : (
                    <>
                      <PlusIcon aria-hidden className="size-4 shrink-0 text-link" />
                      <span className="min-w-0 flex-1 break-words">{t('page.addOwn', { name: each.own })}</span>
                    </>
                  )}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

// The right way to fill in each kind of field.

import { XIcon } from 'lucide-react'
import { lazy, Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { FileField } from '../files/field.tsx'
import { Button } from '../parts/button.tsx'
import { Input } from '../parts/input.tsx'
import { Select } from '../parts/select.tsx'
import { Switch } from '../parts/switch.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { useMe } from '../screens/shell.tsx'
import { DayInput, DayTimeInput } from './day-time.tsx'
import { same } from './draft.ts'
import { Links } from './links.tsx'

export type InputField = Pick<Field, 'kind' | 'options' | 'unit' | 'to' | 'many' | 'name'> & { title?: boolean }

export interface InputAttributes {
  id: string
  'aria-label'?: string
  'aria-invalid'?: true
  'aria-describedby'?: string
  autoFocus?: boolean
  lang?: string
}

export interface InputProps {
  field: InputField
  value: unknown
  onChange: (value: unknown) => void
  /** For formatted text: says that it changed, and how to read it when it is needed. */
  onHold?: ((read: () => unknown) => void) | undefined
  attributes: InputAttributes
  linked: Linked[]
  onPicked: (picked: Linked) => void
  /** Adds an entry to link to, from the name that was typed. */
  onCreate?: ((type: EntryType, title: string) => Promise<Linked>) | undefined
  /** The entry this is in, once it was saved. */
  self: string | undefined
  /** Says when a file is still on its way. */
  onBusy?: ((busy: boolean) => void) | undefined
  /** What to say when choosing an entry isn't about linking to it. */
  linkWords?: { button: string; search: string }
  /** Says that something was chosen from a list, such as a time zone, so that it can be saved at once. */
  onChosen?: (() => void) | undefined
  /** For where something ends: where it starts, which an empty one begins at. */
  startsFrom?: unknown
  /** For files: those chosen before it showed, to add at once. */
  chosen?: File[] | undefined
}

/** Only loaded when there is something to write, because it is large. Without it, the other fields still work. */
export const Editor = lazy(() => import('../write/editor.tsx').catch(() => ({ default: NoEditor })))

function NoEditor() {
  const { t } = useTranslation()
  return (
    <p role="alert" className="text-sm text-destructive">
      {t('write.notLoaded')}
    </p>
  )
}

export function ValueInput(props: InputProps) {
  const { t } = useTranslation()
  const { field, value, onChange, attributes } = props
  switch (field.kind) {
    case 'toggle':
      return (
        <div>
          <Switch {...attributes} checked={value === true} onCheckedChange={onChange} />
        </div>
      )
    case 'date':
      return <DayInput {...props} />
    case 'date_time':
      return <DayTimeInput {...props} />
    case 'choice':
      return (
        <Select
          {...attributes}
          className="max-w-xs"
          value={typeof value === 'string' ? value : ''}
          onChange={({ target }) => onChange(target.value || null)}
        >
          <option value="">{t('entry.noChoice')}</option>
          {field.options
            ?.filter(each => !each.hidden || each.id === value)
            .map(each => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
        </Select>
      )
    case 'choices':
      return <Ticks {...props} />
    case 'tags':
      return <Tags {...props} />
    case 'link':
      return (
        <Links
          field={field}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
          linked={props.linked}
          onPicked={props.onPicked}
          onCreate={props.onCreate}
          self={props.self}
          attributes={attributes}
          words={props.linkWords}
        />
      )
    case 'rich_text':
      return (
        <Suspense fallback={<div className="h-48 rounded-lg border border-input bg-card" />}>
          <Editor
            value={typeof value === 'string' ? value : ''}
            onChange={read => (props.onHold ? props.onHold(read) : onChange(read()))}
            attributes={attributes}
            linked={props.linked}
            onPicked={props.onPicked}
            self={props.self}
          />
        </Suspense>
      )
    case 'file':
      return (
        <FileField
          many={field.many ?? false}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
          onBusy={props.onBusy}
          chosen={props.chosen}
          attributes={attributes}
        />
      )
    default:
      return <Typed {...props} />
  }
}

/**
 * Selects all of a one-line value when it gets the focus, so that typing replaces it, as a phone has no quick way to
 * select it all. The click that brings the focus would put the cursor where it landed instead, so its end is held.
 */
export function useWhole(isOn = true) {
  const pressed = useRef(false)
  const selectAll = (box: HTMLInputElement | HTMLTextAreaElement) => box.setSelectionRange(0, box.value.length)
  return {
    onMouseDown: ({ currentTarget }: { currentTarget: HTMLElement }) => {
      pressed.current = isOn && document.activeElement !== currentTarget
    },
    onFocus: ({ currentTarget: box }: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
      if (!isOn) return
      selectAll(box)
      // A phone puts the cursor where it was tapped after this, so then it is selected again.
      const was = box.value
      setTimeout(() => {
        if (document.activeElement === box && box.value === was && box.selectionStart === box.selectionEnd)
          selectAll(box)
      })
    },
    onMouseUp: (event: { preventDefault: () => void }) => {
      if (pressed.current) event.preventDefault()
      pressed.current = false
    },
  }
}

/** Anything that is typed. What was typed stays as it is until leaving the field, even once it is tidied up. */
function Typed({ field, value, onChange, attributes }: InputProps) {
  const { timeZone } = useMe()
  const [typed, setTyped] = useState<string>()
  // A value that opens to be changed starts selected, but not once something was typed in it.
  const whole = useWhole(Boolean(attributes.autoFocus) && typed === undefined && field.kind !== 'long_text')
  const { kind } = field
  const meaning = (text: string) => {
    if (!text.trim()) return null
    const found =
      kind === 'number'
        ? rules.number.fromText!(text.trim(), field as Field, timeZone)
        : rules[kind].check(text, field as Field, timeZone)
    // What doesn't fit is sent as it is, so that the server says what is wrong.
    return isEmpty(found) ? text : found
  }
  // Someone else's change shows at once.
  const shown = typed !== undefined && same(meaning(typed), value) ? typed : isEmpty(value) ? '' : String(value)
  const common = {
    ...attributes,
    ...whole,
    value: shown,
    onChange: ({ target }: { target: { value: string } }) => {
      setTyped(target.value)
      onChange(meaning(target.value))
    },
    onBlur: () => setTyped(undefined),
  }
  if (kind === 'long_text') return <Textarea {...common} className="min-h-24" />
  if (kind === 'number')
    return (
      <div className="flex items-center gap-2">
        <Input {...common} inputMode="decimal" autoComplete="off" className="max-w-40" />
        {field.unit && <span className="text-sm text-muted-foreground">{field.unit}</span>}
      </div>
    )
  const modes = { url: 'url', email: 'email', phone: 'tel' } as const
  return (
    <Input
      {...common}
      // Not their own types, because browsers then change what is typed without saying so.
      inputMode={modes[kind as keyof typeof modes] ?? 'text'}
      autoComplete="off"
      {...(kind === 'url' || kind === 'email' ? { autoCapitalize: 'none', spellCheck: false } : {})}
      className={field.title ? 'h-11 text-lg font-medium md:text-lg' : ''}
    />
  )
}

function Ticks({ field, value, onChange, attributes }: InputProps) {
  const ticked = Array.isArray(value) ? (value as string[]) : []
  return (
    // biome-ignore lint/a11y/useSemanticElements: the label is outside, so a fieldset would have no legend
    <div
      role="group"
      {...attributes}
      aria-labelledby={`${attributes.id}-label`}
      className="flex flex-wrap gap-x-5 gap-y-2"
    >
      {field.options
        ?.filter(each => !each.hidden || ticked.includes(each.id))
        .map(({ id, name }) => (
          <label key={id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={ticked.includes(id)}
              onChange={({ target }) => {
                // In the order of the options, however they were ticked.
                const now = target.checked ? [...ticked, id] : ticked.filter(each => each !== id)
                onChange(field.options!.map(each => each.id).filter(each => now.includes(each)))
              }}
            />
            {name}
          </label>
        ))}
    </div>
  )
}

function Tags({ value, onChange, attributes }: InputProps) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState('')
  const tags = Array.isArray(value) ? (value as string[]) : []
  const add = (text: string) => {
    setTyped('')
    const words = text.split(',').map(each => each.replace(/\s+/g, ' ').trim())
    const now = [...new Set([...tags, ...words.filter(Boolean)])]
    if (now.length > tags.length) onChange(now)
  }
  return (
    <div
      data-slot="tags"
      className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card p-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive"
    >
      {tags.map(tag => (
        <span
          key={tag}
          data-slot="chip"
          className="flex max-w-full items-center gap-0.5 rounded-md bg-secondary ps-2 text-sm"
        >
          <span className="truncate">{tag}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={t('entry.removeTag', { name: tag })}
            onClick={() => onChange(tags.filter(each => each !== tag))}
          >
            <XIcon />
          </Button>
        </span>
      ))}
      <input
        {...attributes}
        className="h-6 min-w-24 flex-1 bg-transparent px-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
        placeholder={tags.length ? '' : t('entry.tagsHint')}
        autoComplete="off"
        value={typed}
        onChange={({ target }) => (target.value.includes(',') ? add(target.value) : setTyped(target.value))}
        onKeyDown={event => {
          // Choosing a suggestion for an Asian or accented letter also presses Enter.
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            add(typed)
          } else if (event.key === 'Backspace' && !typed && tags.length) onChange(tags.slice(0, -1))
        }}
        onBlur={() => add(typed)}
      />
    </div>
  )
}

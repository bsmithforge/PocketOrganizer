// Longer text below the lines. The main formatted text has no name above it and is always there to write in.
// Other long text has a small name above a box that grows and has no edge.

import { Suspense, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { isEmpty } from '../../shared/fields/index.ts'
import type { Field } from '../../shared/types.ts'
import { Textarea } from '../parts/textarea.tsx'
import { current } from './draft.ts'
import { Clash, type FormState, Refusal } from './fields.tsx'
import { Editor } from './input.tsx'
import type { LineField } from './line.tsx'
import { Value } from './value.tsx'

/** The formatted text that an entry is mostly about, such as the body of a post. */
export const mainText = (fields: Field[]) => fields.find(each => each.kind === 'rich_text' && !each.hidden)

export function Texts({
  fields,
  main,
  form,
  canWrite,
  shown,
}: {
  /** The long texts of the type, apart from the main one. */
  fields: Field[]
  main: Field | undefined
  form: FormState
  canWrite: boolean
  /** Those that were added here, so that they show while still empty. */
  shown: string[]
}) {
  const isShown = (field: Field) => !isEmpty(current(form.draft, field.id)) || shown.includes(field.id)
  const texts = fields.filter(isShown)
  const hasMain = main && (canWrite || !isEmpty(current(form.draft, main.id)))
  if (!texts.length && !hasMain) return null
  return (
    <div data-slot="texts" className="flex flex-col gap-6">
      {texts.map(field => (
        <Text key={field.id} field={field} form={form} canWrite={canWrite} autoFocus={shown.at(-1) === field.id} />
      ))}
      {hasMain && <Main field={main} form={form} canWrite={canWrite} />}
    </div>
  )
}

/** Long text, or text of another language beside its first one. */
export function Text({
  field,
  form,
  canWrite,
  autoFocus = false,
  value = current(form.draft, field.id),
  onValue = next => form.onChange(field.id, next),
  placeholder,
  lang,
}: {
  field: LineField
  form: FormState
  canWrite: boolean
  autoFocus?: boolean
  /** For a field of one entry, whose value is part of what it is. */
  value?: unknown
  onValue?: (value: unknown) => void
  placeholder?: string | undefined
  lang?: string | undefined
}) {
  const id = useId()
  const refused = form.draft.refused[field.id]
  // Short text is one line: Enter saves it.
  const isShort = field.kind === 'text'
  // At rest it is text, so its words sit where text would, also beside another language. Its box only shows when it is
  // pointed at or written in.
  return (
    <section data-slot="long-text" data-part={field.id} className="flex flex-col gap-2">
      <label htmlFor={id} id={`${id}-label`} className="text-sm text-muted-foreground">
        {field.name}
      </label>
      {!canWrite ? (
        <div lang={lang}>
          <Value field={field} value={value} linked={form.linked} />
        </div>
      ) : field.kind === 'rich_text' ? (
        <div className="-mt-2.25">
          <Suspense fallback={<div className="min-h-24" />}>
            <Editor
              quiet
              value={typeof value === 'string' ? value : ''}
              onChange={read => form.onHold?.(field.id, read)}
              attributes={{ id, autoFocus, ...(lang ? { lang } : {}), ...(refused ? { 'aria-invalid': true } : {}) }}
              {...(placeholder ? { placeholder } : {})}
              linked={form.linked}
              onPicked={form.onPicked}
              self={form.self}
            />
          </Suspense>
        </div>
      ) : (
        <Textarea
          id={id}
          data-back
          autoFocus={autoFocus}
          lang={lang}
          rows={1}
          placeholder={placeholder}
          className="-mx-2.5 -my-1.75 min-h-0 resize-none field-sizing-content border-transparent bg-transparent px-2.5 shadow-none hover:border-input focus-visible:bg-card md:text-base dark:bg-transparent"
          value={typeof value === 'string' ? value : ''}
          onChange={({ target }) => onValue((isShort ? target.value.replace(/\s*\n\s*/g, ' ') : target.value) || null)}
          onKeyDown={event => {
            if (!isShort || event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            form.onSave?.()
          }}
          onBlur={() => form.onSave?.()}
          {...(refused ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {})}
        />
      )}
      <Refusal id={id} refused={refused} as={`value_${field.kind}`} />
      <Clash part={field.id} form={form}>
        {theirs => (isEmpty(theirs) ? undefined : <Value field={field} value={theirs} linked={form.linked} />)}
      </Clash>
    </section>
  )
}

function Main({ field, form, canWrite }: { field: Field; form: FormState; canWrite: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const value = current(form.draft, field.id)
  const refused = form.draft.refused[field.id]
  return (
    <section data-slot="main-text" data-part={field.id} className="flex flex-col gap-1">
      {!canWrite ? (
        <Value field={field} value={value} linked={form.linked} />
      ) : (
        <Suspense fallback={<div className="min-h-24" />}>
          <Editor
            quiet
            value={typeof value === 'string' ? value : ''}
            onChange={read => form.onHold?.(field.id, read)}
            attributes={{
              id,
              'aria-label': field.name,
              ...(refused ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {}),
            }}
            placeholder={t('page.write')}
            linked={form.linked}
            onPicked={form.onPicked}
            self={form.self}
          />
        </Suspense>
      )}
      <Refusal id={id} refused={refused} as="value_rich_text" />
      <Clash part={field.id} form={form}>
        {theirs => (isEmpty(theirs) ? undefined : <Value field={field} value={theirs} linked={form.linked} />)}
      </Clash>
    </section>
  )
}

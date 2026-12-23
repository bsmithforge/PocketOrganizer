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

function Text({
  field,
  form,
  canWrite,
  autoFocus,
}: {
  field: Field
  form: FormState
  canWrite: boolean
  autoFocus: boolean
}) {
  const id = useId()
  const value = current(form.draft, field.id)
  const refused = form.draft.refused[field.id]
  return (
    <section data-slot="long-text" data-part={field.id} className="flex flex-col gap-1">
      <label htmlFor={id} id={`${id}-label`} className="text-sm text-muted-foreground">
        {field.name}
      </label>
      {!canWrite ? (
        <Value field={field} value={value} linked={form.linked} />
      ) : field.kind === 'rich_text' ? (
        <Suspense fallback={<div className="min-h-24" />}>
          <Editor
            quiet
            value={typeof value === 'string' ? value : ''}
            onChange={read => form.onHold?.(field.id, read)}
            attributes={{ id, autoFocus, ...(refused ? { 'aria-invalid': true } : {}) }}
            linked={form.linked}
            onPicked={form.onPicked}
            self={form.self}
          />
        </Suspense>
      ) : (
        <Textarea
          id={id}
          data-back
          autoFocus={autoFocus}
          className="-mx-2.5 min-h-0 resize-none field-sizing-content border-transparent bg-transparent px-2.5 shadow-none hover:border-input focus-visible:bg-card md:text-base dark:bg-transparent"
          value={typeof value === 'string' ? value : ''}
          onChange={({ target }) => form.onChange(field.id, target.value || null)}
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

// Writing another language than the first. On a wide screen each field that differs by language sits beside the
// first language, which is muted and only to read. On a phone each pair stacks, with the language being written
// first. What every language shares is one sentence. Only loaded by someone who reads more than one language.

import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CopyIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Entry, isTranslatable, type Values } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { formatList, languageName } from '../text/format.ts'
import { current, type ExtraPart, extrasOf } from './draft.ts'
import { beginsFrom } from './ends.ts'
import { Clash, type FormState, Refusal } from './fields.tsx'
import { useEntryIn } from './languages.tsx'
import { Line, type LineField } from './line.tsx'
import type { Saver } from './saver.ts'
import { Text } from './texts.tsx'
import { Value } from './value.tsx'

const addressOf = (id: string, type: EntryType, code: string) =>
  `/entries/${id}${code === type.language ? '' : `?language=${encodeURIComponent(code)}`}`

/** The entry in its first language, which the one being written comes from. */
export const useSource = (id: string, type: EntryType) => useEntryIn(id, type, type.language, true)

export default function Pairs({
  entry,
  type,
  shown,
  language,
  form,
  canWrite,
  saver,
}: {
  /** In the language being written. */
  entry: Entry
  /** In its first language. */
  type: EntryType
  /** With the names of the language being written. */
  shown: EntryType
  language: string
  form: FormState
  canWrite: boolean
  saver?: Saver | undefined
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<string>()
  const source = useSource(entry.id, type)
  const from = type.language
  const isStarted = entry.translated?.includes(language) ?? true
  const start = useMutation({ mutationFn: () => startFrom(saver!, type, source!, language) })
  const shownValue = (field: Field) => (field.running ? form.newest(field.id).value : current(form.draft, field.id))
  const varying = shown.fields.filter(each => each.perLanguage && !each.title && !each.hidden && !each.running)
  const extras = extrasOf(form.draft).filter(([, value]) => value) as [string, ExtraPart][]
  const own = extras.filter(([, value]) => isTranslatable(value))
  // Only what has something in it is named. The rest is added in the first language.
  const shared = [
    ...shown.fields.filter(each => !each.perLanguage && !each.title && !each.hidden && !isEmpty(shownValue(each))),
    ...extras.filter(([, value]) => !isTranslatable(value) && (!isEmpty(value.value) || value.running)),
  ].map(each => (Array.isArray(each) ? each[1].name : each.name))
  const writeIn = t('page.writeIn', { language: languageName(language) })

  const pair = (key: string, left: ReactNode, right: ReactNode) => (
    <div
      key={key}
      data-slot="pair"
      className="grid grid-cols-1 gap-x-8 gap-y-1.5 border-b border-border py-3.5 @3xl:grid-cols-2"
    >
      <div lang={from} className="order-2 min-w-0 text-sm text-muted-foreground @3xl:order-1 @3xl:text-base">
        {left}
      </div>
      <div className="order-1 min-w-0 @3xl:order-2">{right}</div>
    </div>
  )
  const first = (field: LineField, value: unknown) => (
    <>
      <span className="hidden pb-2 text-sm @3xl:block">{field.name}</span>
      {isEmpty(value) ? (
        <span>{t('page.emptyIn', { language: languageName(from) })}</span>
      ) : (
        <div className="flex flex-wrap gap-x-1">
          <span className="font-medium @3xl:hidden">{t('page.inLanguage', { language: languageName(from) })}</span>{' '}
          <Value field={field} value={value} linked={source?.linked ?? []} />
        </div>
      )}
    </>
  )

  return (
    <div data-slot="pairs" className="flex flex-col">
      {(varying.length > 0 || own.length > 0 || (!isStarted && canWrite)) && (
        <div className="grid grid-cols-1 items-center gap-x-8 border-b border-border pb-2 font-medium @3xl:grid-cols-2">
          <span className="hidden text-muted-foreground @3xl:block">{languageName(from)}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {languageName(language)}
            {!isStarted && canWrite && saver && source && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={start.isPending}
                onClick={() => start.mutate()}
              >
                <CopyIcon aria-hidden />
                {t('entry.startFrom', { name: languageName(from) })}
              </Button>
            )}
          </span>
          <ProblemText error={start.error} />
        </div>
      )}
      {varying.map(field => {
        const english = type.fields.find(each => each.id === field.id)!
        const right =
          field.kind === 'text' || field.kind === 'long_text' || field.kind === 'rich_text' ? (
            <Text field={field} form={form} canWrite={canWrite} placeholder={writeIn} lang={language} />
          ) : (
            <OtherLine
              field={field}
              form={form}
              canWrite={canWrite}
              open={open}
              onOpen={setOpen}
              startsFrom={beginsFrom(type, field.id, part => current(form.draft, part))}
            />
          )
        return pair(field.id, first(english, source?.values[field.key]), right)
      })}
      {own.map(([part, value]) => {
        const field = { id: part, name: value.name, kind: value.kind }
        const was = source?.extra.find(each => `extra.${each.id}` === part)?.value
        return pair(
          part,
          first(field, was),
          <Text
            field={field}
            form={form}
            canWrite={canWrite}
            value={value.value}
            onValue={next => form.onChange(part, { ...value, value: next })}
            placeholder={writeIn}
            lang={language}
          />,
        )
      })}
      {shared.length > 0 && (
        <p data-slot="shared" className="pt-3.5 text-sm text-muted-foreground">
          {t('page.shared', { count: shared.length, names: formatList(shared) })}
          {canWrite && (
            <>
              {' '}
              <Link
                to="/entries/$id"
                params={{ id: entry.id }}
                search={{}}
                className="text-link underline underline-offset-4"
              >
                {t('page.changeIn', { count: shared.length, language: languageName(from) })}
              </Link>
            </>
          )}
        </p>
      )}
    </div>
  )
}

/** A field that differs by language but isn't text, such as a choice, as the line it is in the first language. */
function OtherLine({
  field,
  form,
  canWrite,
  open,
  onOpen,
  startsFrom,
}: {
  field: Field
  form: FormState
  canWrite: boolean
  open: string | undefined
  onOpen: (part: string | undefined) => void
  /** Where a date ends begins from where it starts. */
  startsFrom: unknown
}) {
  const refused = form.draft.refused[field.id]
  return (
    <Line
      field={field}
      value={current(form.draft, field.id)}
      {...(canWrite ? { onValue: (value: unknown) => form.onChange(field.id, value), onSave: form.onSave } : {})}
      open={open === field.id}
      onOpen={is => onOpen(is ? field.id : undefined)}
      linked={form.linked}
      onPicked={form.onPicked}
      onCreate={form.onCreate}
      self={form.self}
      startsFrom={startsFrom}
      invalid={Boolean(refused)}
      below={
        <>
          <Refusal id={field.id} refused={refused} as={`value_${field.kind}`} />
          <Clash part={field.id} form={form}>
            {theirs => (isEmpty(theirs) ? undefined : <Value field={field} value={theirs} linked={form.linked} />)}
          </Clash>
        </>
      }
    />
  )
}

/** Copies what the first language says into every field that is still empty here, and saves it. */
async function startFrom(saver: Saver, type: EntryType, source: Entry, language: string) {
  await saver.finish()
  const entry = saver.state().entry
  if (!entry) return
  const values: Values = {}
  for (const field of type.fields)
    if (field.perLanguage && !field.hidden && !field.running && isEmpty(entry.values[field.key]))
      if (!isEmpty(source.values[field.key])) values[field.key] = source.values[field.key]
  const extra = entry.extra.flatMap(each => {
    const original = source.extra.find(one => one.id === each.id)?.value
    return isTranslatable(each) && isEmpty(each.value) && !isEmpty(original) ? [{ id: each.id, value: original }] : []
  })
  if (!Object.keys(values).length && !extra.length) return
  await send('PATCH', addressOf(entry.id, type, language), { marker: entry.marker, values, extra })
  await saver.refresh()
}

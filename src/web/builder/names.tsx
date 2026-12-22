// What a type, its fields and their options are called in other languages, beside the original.
// Only there once the place has a second language, also for types that are written in one.

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { Translations } from '../../shared/translations.ts'
import { type Field, most } from '../../shared/types.ts'
import { useOtherLanguages } from '../entry/languages.tsx'
import { Input } from '../parts/input.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { useMe } from '../screens/shell.tsx'
import { languageName } from '../text/format.ts'
import type { Draft } from './draft.ts'
import { BuilderSection } from './section.tsx'

/** One name to translate, with where it is kept. */
interface Line {
  id: string
  label: string
  original: string
  part: string
  translations: Translations | undefined
  long?: boolean
  onChange: (translations: Translations) => void
}

export function TypeNames({
  draft,
  onChange,
  onField,
}: {
  draft: Draft
  onChange: (change: Partial<Draft>) => void
  onField: (field: Field, change: Partial<Field>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { language } = useMe()
  const others = useOtherLanguages()
  if (!others.length) return null

  const ofType = (part: 'name' | 'plural' | 'guidance', label: string, long = false): Line => ({
    id: `type.${part}`,
    label,
    original: draft[part],
    part,
    translations: draft.translations,
    long,
    onChange: translations => onChange({ translations }),
  })
  const lines: Line[] = [ofType('name', t('names.one')), ofType('plural', t('names.several'))]
  if (draft.guidance.trim()) lines.push(ofType('guidance', t('type.guidance'), true))
  for (const field of draft.fields.filter(each => !each.hidden && each.name.trim())) {
    const ofField = (part: 'name' | 'help'): Line => ({
      id: `${field.id}.${part}`,
      label: part === 'name' ? field.name : t('names.help', { name: field.name }),
      original: field[part],
      part,
      translations: field.translations,
      onChange: translations => onField(field, { translations }),
    })
    lines.push(ofField('name'))
    if (field.help.trim()) lines.push(ofField('help'))
    for (const option of field.options?.filter(each => !each.hidden && each.name.trim()) ?? [])
      lines.push({
        id: `${field.id}.${option.id}`,
        label: t('names.option', { name: field.name, option: option.name }),
        original: option.name,
        part: 'name',
        translations: option.translations,
        onChange: translations =>
          onField(field, {
            options: field.options!.map(each => (each.id === option.id ? { ...each, translations } : each)),
          }),
      })
  }

  const summary = others
    .map(code => {
      const filled = lines.filter(each => Boolean(each.translations?.[code]?.[each.part]?.trim())).length
      return t('names.summary', { language: languageName(code), filled, total: lines.length })
    })
    .join(' · ')

  return (
    <BuilderSection label={t('names.title')} summary={summary}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-medium">
          {t('names.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('names.hint', { name: languageName(language) })}</p>
      </div>
      <ul className="flex flex-col divide-y">
        {lines.map(line => (
          <li key={line.id} className="grid gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex min-w-0 flex-col">
              <span className="text-xs text-muted-foreground">{line.label}</span>
              <span className="break-words text-sm whitespace-pre-wrap">{line.original}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {others.map(code => (
                <Translation key={code} line={line} code={code} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </BuilderSection>
  )
}

function Translation({ line, code }: { line: Line; code: string }) {
  const { t } = useTranslation()
  const value = line.translations?.[code]?.[line.part] ?? ''
  // An empty one is sent too, because that is how a translation is taken away.
  const change = (text: string) =>
    line.onChange({ ...line.translations, [code]: { ...line.translations?.[code], [line.part]: text } })
  const props = {
    lang: code,
    value,
    'aria-label': t('names.in', { name: line.label, language: languageName(code) }),
  }
  // Its language stays in sight once something is typed in it.
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span aria-hidden className="text-xs text-muted-foreground">
        {languageName(code)}
      </span>
      {line.long ? (
        <Textarea {...props} rows={2} maxLength={most.guidance} onChange={({ target }) => change(target.value)} />
      ) : (
        <Input
          {...props}
          maxLength={line.part === 'help' ? most.help : most.name}
          onChange={({ target }) => change(target.value)}
        />
      )}
    </div>
  )
}

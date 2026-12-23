// Which language of an entry is shown. Only for types with languages, once the place has more than one.

import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { Entry } from '../../shared/entries.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { ask } from '../api.ts'
import { useLanguages, useMe } from '../screens/shell.tsx'

export { useLanguages }

import { languageName } from '../text/format.ts'

/** A field with its name, help and options in a language, where someone translated them. */
export const fieldIn = (field: Field, code: string | undefined): Field =>
  code === undefined
    ? field
    : {
        ...field,
        name: translated(field, 'name', code),
        help: translated(field, 'help', code),
        ...(field.options
          ? { options: field.options.map(each => ({ ...each, name: translated(each, 'name', code) })) }
          : {}),
      }

/** A type with its names, and those of its fields and options, in a language. */
export const typeIn = (type: EntryType, code: string): EntryType => ({
  ...type,
  name: translated(type, 'name', code),
  plural: translated(type, 'plural', code),
  guidance: translated(type, 'guidance', code),
  fields: type.fields.map(each => fieldIn(each, code)),
})

/** How a tab of a language looks, above an entry or a list. */
export const languageTab =
  '-mb-px rounded-t-md border-transparent border-b-2 px-3 py-1.5 text-muted-foreground text-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground'

/** An entry in one of its languages, such as the one beside what is being translated. */
export function useEntryIn(id: string | undefined, type: Pick<EntryType, 'language'>, code: string, enabled: boolean) {
  const language = code === type.language ? undefined : code
  return useQuery({
    queryKey: ['entry', id, language],
    queryFn: () => ask<Entry>(`/entries/${id}${language ? `?language=${encodeURIComponent(language)}` : ''}`),
    enabled: enabled && id !== undefined,
    // It shares its key with the screen of the entry, which must never open on an old copy. The longest time wins.
    gcTime: 0,
  }).data
}

/** The languages that names, notes and files can be translated into. They are written in the default one. */
export function useOtherLanguages() {
  const { languages, language } = useMe()
  return languages.filter(each => each !== language)
}

export function LanguageTabs({
  id,
  type,
  to,
  translated,
}: {
  /** Of the entry. */
  id: string
  type: Pick<EntryType, 'languages' | 'language'>
  to: '/entries/$id' | '/entries/$id/history'
  /** The other languages it has text in. Those it hasn't are marked. */
  translated?: string[] | undefined
}) {
  const { t } = useTranslation()
  const languages = useLanguages(type)
  if (!languages.length) return null
  return (
    <nav aria-label={t('entry.languages')} data-slot="languages" className="flex flex-wrap gap-1 border-b">
      {languages.map(code => (
        <Link
          key={code}
          to={to}
          params={{ id }}
          // The first language has none in its address, and only counts as shown when there is none.
          search={{ language: code === type.language ? undefined : code }}
          activeOptions={{ explicitUndefined: true }}
          className={languageTab}
        >
          {languageName(code)}
          {/* A space, so that it is read as two words. */}
          {translated && code !== type.language && !translated.includes(code) && (
            <>
              {' '}
              <span className="ms-0.5 text-muted-foreground text-xs">{t('entry.notWritten')}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  )
}

/** Which language of an entry is shown, as one switch. A small ring marks a language that isn't written yet. */
export function LanguageSwitch({
  id,
  type,
  translated,
}: {
  /** Of the entry. */
  id: string
  type: Pick<EntryType, 'languages' | 'language'>
  /** The other languages it has text in. */
  translated?: string[] | undefined
}) {
  const { t } = useTranslation()
  const languages = useLanguages(type)
  if (!languages.length) return null
  return (
    <nav
      aria-label={t('entry.languages')}
      data-slot="languages"
      className="flex flex-wrap rounded-full border border-border bg-card p-0.5"
    >
      {languages.map(code => (
        <Link
          key={code}
          to="/entries/$id"
          params={{ id }}
          // The first language has none in its address, and only counts as shown when there is none.
          search={{ language: code === type.language ? undefined : code }}
          activeOptions={{ explicitUndefined: true }}
          className="flex h-7 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
        >
          {languageName(code)}
          {translated && code !== type.language && !translated.includes(code) && (
            <>
              <span aria-hidden className="size-1.5 rounded-full border border-current" />
              <span className="sr-only">{` ${t('entry.notWritten')}`}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  )
}

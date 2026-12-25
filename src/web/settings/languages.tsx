// The languages entries can be written in. The list only shows once there is a second one, or a type
// uses them. Before that, someone adds one where they switch languages on for a type.

import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Problem } from '../../shared/errors.ts'
import { codeOf, type Languages, mostLanguages } from '../../shared/languages.ts'
import { refreshAccess, send, useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { Select } from '../parts/select.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatList, languageName } from '../text/format.ts'

/** Offered by name. Any other can be added by its code. */
const offered = [
  ...['ar', 'bg', 'bn', 'ca', 'cs', 'cy', 'da', 'de', 'el', 'en', 'es', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'ga'],
  ...['gl', 'he', 'hi', 'hr', 'hu', 'id', 'is', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'mt', 'nb', 'nl', 'pl', 'pt'],
  ...['pt-BR', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'sw', 'ta', 'th', 'tr', 'uk', 'ur', 'vi', 'zh-Hans', 'zh-Hant'],
]

/** Whether the list is shown in the settings. */
export function useHasLanguages() {
  const { languages, access } = useMe()
  const { data: types = [] } = useTypes()
  return can(access, 'types') && (languages.length > 1 || types.some(each => each.languages))
}

async function setLanguages(change: Languages) {
  await send<Languages>('PUT', '/languages', change)
  // The session has them, and types may show them.
  await refreshAccess()
}

/** Refusals about one code, in words of their own. */
const wordsFor = (problems: Problem[]) =>
  problems.map(each => (each.field?.startsWith('languages.') ? { ...each, field: 'languages_code' } : each))

export function AddLanguage({ onAdded }: { onAdded?: (code: string) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const { languages, language } = useMe()
  const [picked, setPicked] = useState('')
  const [typed, setTyped] = useState('')
  const isOther = picked === 'other'
  const code = isOther ? typed.trim() : picked
  const known = isOther ? codeOf(code) : code
  const choices = offered
    .filter(each => !languages.includes(each))
    .map(code => ({ code, name: languageName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const add = useMutation({
    mutationFn: () => setLanguages({ languages: [...languages, code], language }),
    onSuccess: () => {
      setPicked('')
      setTyped('')
      onAdded?.(known ?? code)
    },
  })
  const problems = wordsFor(problemsIn(add.error))
  if (languages.length >= mostLanguages) return null
  return (
    <Row {...(problems.length ? { 'data-invalid': true } : {})} className="max-w-md">
      <FieldLabel htmlFor={id}>{t('languages.add')}</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          id={id}
          className="w-auto min-w-40 flex-1"
          value={picked}
          onChange={({ target }) => {
            add.reset()
            setPicked(target.value)
          }}
        >
          <option value="">{t('languages.choose')}</option>
          {choices.map(each => (
            <option key={each.code} value={each.code}>
              {each.name}
            </option>
          ))}
          <option value="other">{t('languages.other')}</option>
        </Select>
        {isOther && (
          <Input
            aria-label={t('languages.code')}
            aria-describedby={`${id}-code-hint${problems.length ? ` ${id}-problem` : ''}`}
            aria-invalid={problems.length > 0 || undefined}
            className="w-28 font-mono"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={40}
            value={typed}
            onChange={({ target }) => {
              add.reset()
              setTyped(target.value)
            }}
          />
        )}
        <Button variant="outline" disabled={!code || add.isPending} onClick={() => add.mutate()}>
          {t('languages.addButton')}
        </Button>
      </div>
      {isOther && (
        <FieldDescription id={`${id}-code-hint`}>
          {known && languageName(known) !== known ? languageName(known) : t('languages.codeHint')}
        </FieldDescription>
      )}
      <FieldError id={`${id}-problem`} errors={problems.map(each => ({ message: problemText(t, each) }))} />
    </Row>
  )
}

/** For the settings. The default comes first, and the others in the order they were added. */
export function LanguageList() {
  const { t } = useTranslation()
  const id = useId()
  const { languages, language } = useMe()
  const { data: types = [] } = useTypes()
  const change = useMutation({ mutationFn: setLanguages })
  const firstIn = (code: string) => types.filter(each => each.language === code).map(each => each.plural)
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t pt-8">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-lg font-medium">
          {t('languages.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('languages.hint')}</p>
      </div>
      <ul {...panel('list', 'max-w-xl')}>
        {languages.map(code => {
          const isDefault = code === language
          const written = firstIn(code)
          return (
            <li key={code} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm">
              <span className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{languageName(code)}</span>
                  <span className="font-mono text-muted-foreground">{code}</span>
                  {isDefault && (
                    <span data-slot="chip" className="rounded-md bg-secondary px-2 py-0.5">
                      {t('languages.default')}
                    </span>
                  )}
                </span>
                {written.length > 0 && (
                  <span className="text-muted-foreground">
                    {t('languages.firstOf', { names: formatList(written) })}
                  </span>
                )}
              </span>
              {!isDefault && (
                <span className="flex gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ languages: [code, ...languages.filter(each => each !== code)], language: code })
                    }
                  >
                    {t('languages.makeDefault')}
                  </Button>
                  {written.length === 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      data-remove
                      disabled={change.isPending}
                      aria-label={t('languages.remove', { name: languageName(code) })}
                      onClick={() => change.mutate({ languages: languages.filter(each => each !== code), language })}
                    >
                      {t('languages.removeButton')}
                    </Button>
                  )}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-sm text-muted-foreground">{t('languages.removeHint')}</p>
      <FieldError errors={wordsFor(problemsIn(change.error)).map(each => ({ message: problemText(t, each) }))} />
      <AddLanguage />
    </section>
  )
}

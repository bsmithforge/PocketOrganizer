// Whether the entries of a type are written in several languages, and which one comes first.

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { Problem } from '../../shared/errors.ts'
import type { EntryType } from '../../shared/types.ts'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { useMe } from '../screens/shell.tsx'
import { AddLanguage } from '../settings/languages.tsx'
import { formatList, languageName } from '../text/format.ts'
import type { Draft } from './draft.ts'
import { BuilderSection } from './section.tsx'

export function TypeLanguages({
  draft,
  saved,
  problems,
  onChange,
}: {
  draft: Draft
  /** The type as it was last saved, if it is there already. */
  saved: EntryType | undefined
  problems: Problem[]
  onChange: (change: Partial<Draft>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { languages, language } = useMe()
  // A new type starts in the default language.
  const first = draft.language || language
  const others = languages.filter(code => code !== first)
  const names = formatList([first, ...others].map(languageName))
  // Turning it off hides the other languages, and what was written in them waits for it to be turned on again.
  const isKept = !draft.languages && saved?.languages === true && others.length > 0
  const kept = { names: formatList(others.map(languageName)) }
  return (
    <BuilderSection
      label={t('type.languages')}
      summary={draft.languages ? names : isKept && t('type.languagesKept', kept)}
      toggle={{
        checked: draft.languages,
        onChange: languages => onChange({ languages }),
        hint: t('type.languagesHint'),
      }}
      needs={problems.length > 0}
      narrow
    >
      {isKept && <p className="text-sm text-muted-foreground">{t('type.languagesKeptHint', kept)}</p>}
      {draft.languages && languages.length > 1 && (
        <Row {...(problems.length ? { 'data-invalid': true } : {})} className="max-w-sm">
          <FieldLabel htmlFor={id}>{t('type.writtenIn')}</FieldLabel>
          <Select
            id={id}
            value={first}
            aria-invalid={problems.length > 0 || undefined}
            aria-describedby={`${id}-hint${problems.length ? ` ${id}-problem` : ''}`}
            onChange={({ target }) => onChange({ language: target.value })}
          >
            {languages.map(code => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </Select>
          <FieldError id={`${id}-problem`} errors={problems.map(each => ({ message: problemText(t, each) }))} />
          <FieldDescription id={`${id}-hint`}>{t('type.writtenInHint')}</FieldDescription>
        </Row>
      )}
      {draft.languages && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {languages.length < 2 ? t('type.onlyOne', { name: languageName(first) }) : t('type.several', { names })}
          </p>
          <AddLanguage />
        </div>
      )}
    </BuilderSection>
  )
}

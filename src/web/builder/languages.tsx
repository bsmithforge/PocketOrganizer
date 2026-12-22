// Whether the entries of a type are written in several languages, and which one comes first.

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { Problem } from '../../shared/errors.ts'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { useMe } from '../screens/shell.tsx'
import { AddLanguage } from '../settings/languages.tsx'
import { formatList, languageName } from '../text/format.ts'
import type { Draft } from './draft.ts'
import { BuilderSection } from './section.tsx'

export function TypeLanguages({
  draft,
  problems,
  onChange,
}: {
  draft: Draft
  problems: Problem[]
  onChange: (change: Partial<Draft>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { languages, language } = useMe()
  // A new type starts in the default language.
  const first = draft.language || language
  const shown = draft.languages
    ? formatList([first, ...languages.filter(code => code !== first)].map(languageName))
    : t('type.off')
  return (
    <BuilderSection label={t('type.languages')} summary={shown} className="max-w-xl">
      <SwitchRow
        label={t('type.languages')}
        hint={t('type.languagesHint')}
        checked={draft.languages}
        onChange={languages => onChange({ languages })}
      />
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
          {languages.length < 2 && (
            <p className="text-sm text-muted-foreground">{t('type.onlyOne', { name: languageName(first) })}</p>
          )}
          <AddLanguage />
        </div>
      )}
    </BuilderSection>
  )
}

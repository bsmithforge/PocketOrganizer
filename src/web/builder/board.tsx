// Which field gives the boards of a type their lanes, where there is more than one to choose from.

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Select } from '../parts/select.tsx'
import { type Draft, lanesOf } from './draft.ts'
import { BuilderSection } from './section.tsx'

export function TypeBoard({ draft, onChange }: { draft: Draft; onChange: (change: Partial<Draft>) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const choices = draft.fields.filter(each => !each.hidden && each.kind === 'choice')
  const lanes = lanesOf(draft)
  if (choices.length < 2 || !lanes) return null
  const nameOf = (field: (typeof choices)[number]) => field.name.trim() || t('field.unnamed')
  return (
    <BuilderSection label={t('type.boards')} summary={t('type.lanesBy', { name: nameOf(lanes) })} narrow>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-lanes`} className="text-sm font-medium">
          {t('board.lanesBy')}
        </label>
        <Select
          id={`${id}-lanes`}
          className="sm:w-60"
          aria-describedby={`${id}-hint`}
          value={lanes.id}
          onChange={({ target }) => onChange({ lanes: target.value })}
        >
          {choices.map(each => (
            <option key={each.id} value={each.id}>
              {nameOf(each)}
            </option>
          ))}
        </Select>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {t('type.lanesHint')}
        </p>
      </div>
    </BuilderSection>
  )
}

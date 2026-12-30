// Files never say where their entries were sent, so it is asked once for each channel.

import { useTranslation } from 'react-i18next'
import { type ImportPast, type ImportPreview, importPasts } from '../../shared/imports.ts'
import { panel } from '../parts/panel.tsx'
import { Choice } from './choice.tsx'
import type { Choices } from './said.ts'
import { Section } from './section.tsx'

export function Past({
  id,
  preview,
  choices,
  onChoose,
}: {
  id: string
  preview: ImportPreview
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
}) {
  const { t } = useTranslation()
  if (!preview.counts.added) return null
  return preview.types.map(type => {
    if (!type.past) return null
    return (
      <Section key={type.key} id={`${id}-past-${type.key}`} title={t('bring.past')}>
        <div {...panel('box', 'flex flex-col gap-5')}>
          {type.past.map(channel => (
            <Choice<ImportPast>
              key={channel.id}
              label={channel.name}
              className="sm:grid-cols-3"
              value={choices.past[type.key]?.[channel.id] ?? 'not_planned'}
              options={importPasts.map(value => ({
                value,
                label: t(`bring.pasts.${value}`),
                hint: t(`bring.pastHints.${value}`, { channel: channel.name }),
              }))}
              onChange={value =>
                onChoose(had => ({
                  ...had,
                  past: { ...had.past, [type.key]: { ...had.past[type.key], [channel.id]: value } },
                }))
              }
            />
          ))}
        </div>
      </Section>
    )
  })
}

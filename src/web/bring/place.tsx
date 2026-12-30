// What bringing something in adds to the place besides entries, and whether to add the languages a folder is in.

import { useTranslation } from 'react-i18next'
import type { ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { panel } from '../parts/panel.tsx'
import { formatList, languageName, zoneName } from '../text/format.ts'
import { Choice } from './choice.tsx'
import { type Choices, said } from './said.ts'
import { Section } from './section.tsx'

/** New types, languages, channels, fields and the time zone, each said before it happens. */
export function Adds({
  id,
  preview,
  types,
  choices,
  isChosen,
}: {
  id: string
  preview: ImportPreview
  types: EntryType[]
  choices: Choices
  /** Languages have their own choice, which says it. */
  isChosen: boolean
}) {
  const { t } = useTranslation()
  const { place } = preview
  // A type suggested from a folder is shown in full further up.
  const made = preview.types.filter(each => !each.id && !each.suggested && !each.refused)
  const lines = [
    ...(made.length
      ? [t('bring.newTypes', { count: made.length, names: formatList(made.map(each => each.plural)) })]
      : []),
    ...(place.languages.length && !isChosen
      ? [t('bring.addsLanguages', { names: formatList(place.languages.map(languageName)) })]
      : []),
    ...(place.channels.length
      ? [t('bring.addsChannels', { count: place.channels.length, names: formatList(place.channels) })]
      : []),
    ...preview.types.flatMap(each => {
      const fields = each.unknown.filter(one => said(choices, each.key, one.name) === 'type').map(one => one.name)
      const type = types.find(one => one.id === each.id)
      return fields.length && type
        ? [t('bring.addsFields', { count: fields.length, names: formatList(fields), type: type.plural })]
        : []
    }),
    ...(place.timeZone ? [t('bring.takesZone', { zone: zoneName(place.timeZone) })] : []),
  ]
  if (!lines.length) return null
  return (
    <Section id={`${id}-place`} title={t('bring.thisPlace')}>
      <ul {...panel('list')}>
        {lines.map(each => (
          <li key={each} className="px-3 py-2 break-words">
            {each}
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function Languages({
  id,
  lacking,
  add,
  onChange,
}: {
  id: string
  lacking: string[]
  add: boolean
  onChange: (add: boolean) => void
}) {
  const { t } = useTranslation()
  const names = formatList(lacking.map(languageName))
  return (
    <Section id={`${id}-languages`} title={t('bring.languages')}>
      <div {...panel('box')}>
        <Choice<'add' | 'leave'>
          label={t('bring.lacking', { count: lacking.length, names })}
          className="sm:grid-cols-2"
          value={add ? 'add' : 'leave'}
          options={[
            { value: 'add', label: t('bring.addThem', { count: lacking.length }), hint: t('bring.addThemHint') },
            {
              value: 'leave',
              label: t('bring.leaveThem', { count: lacking.length }),
              hint: t('bring.leaveThemHint', { names }),
            },
          ]}
          onChange={value => onChange(value === 'add')}
        />
      </div>
    </Section>
  )
}

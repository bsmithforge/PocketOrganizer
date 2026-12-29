// The names that files have and their type doesn't, with what to do about each.

import { useTranslation } from 'react-i18next'
import type { ImportCard, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { panel } from '../parts/panel.tsx'
import { Select } from '../parts/select.tsx'
import { formatList, inSentence } from '../text/format.ts'
import { type Choices, said } from './said.ts'
import { Section } from './section.tsx'

/** A value as a file holds it, in words. */
const valueSaid = (value: unknown): string => {
  if (Array.isArray(value)) return formatList(value.map(valueSaid))
  return value && typeof value === 'object' ? JSON.stringify(value) : String(value)
}

export function Unknown({
  id,
  preview,
  types,
  cards,
  choices,
  onChoose,
}: {
  id: string
  preview: ImportPreview
  types: EntryType[]
  cards: ImportCard[]
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
}) {
  const { t } = useTranslation()
  return preview.types
    .filter(each => each.unknown.length)
    .map(each => {
      const type = types.find(one => one.id === each.id)
      const plural = type?.plural ?? each.plural
      return (
        <Section
          key={each.key}
          id={`${id}-unknown-${each.key}`}
          title={t('bring.notIn', { type: plural })}
          count={each.unknown.length}
        >
          <ul {...panel('list')}>
            {each.unknown.map(one => {
              const having = cards.flatMap(card => {
                const found = card.type === each.key && card.unknown?.find(u => u.name === one.name)
                return found ? [{ title: card.title, value: found.value }] : []
              })
              const titles = having.slice(0, 3).map(u => u.title)
              if (one.count > titles.length) titles.push(t('bring.more_names', { count: one.count - titles.length }))
              const value = having[0]?.value
              return (
                <li key={one.name} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
                  <span className="min-w-0 flex-1 basis-56">
                    <code className="font-semibold break-words">{one.name}</code>
                    <span className="block text-muted-foreground break-words">
                      {value === undefined
                        ? t('bring.inFiles', { count: one.count, names: formatList(titles) })
                        : t('bring.suchIn', { count: one.count, names: formatList(titles), value: valueSaid(value) })}
                    </span>
                  </span>
                  <Select
                    aria-label={t('bring.whatToDo', { name: one.name })}
                    className="w-auto max-w-full max-sm:w-full"
                    value={said(choices, each.key, one.name)}
                    onChange={({ target }) =>
                      onChoose(had => ({
                        ...had,
                        unknown: {
                          ...had.unknown,
                          [each.key]: {
                            ...had.unknown[each.key],
                            [one.name]: target.value as 'type' | 'keep' | 'leave',
                          },
                        },
                      }))
                    }
                  >
                    {each.canAdd && each.id && (
                      <option value="type">
                        {t('bring.addField', { type: plural, kind: inSentence(t(`kinds.${one.kind}`)) })}
                      </option>
                    )}
                    <option value="keep">
                      {t('bring.keepOn', {
                        count: one.count,
                        one: inSentence(type?.name ?? each.name, type?.language),
                      })}
                    </option>
                    <option value="leave">{t('bring.leaveOut')}</option>
                  </Select>
                </li>
              )
            })}
          </ul>
          {!each.canAdd && <p className="text-muted-foreground">{t('bring.cantAdd', { type: plural })}</p>}
        </Section>
      )
    })
}

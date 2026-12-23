// What a list of one type can be shaped by, and how to read that from an entry.

import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { Linked, ListedEntry } from '../../shared/entries.ts'
import type { List } from '../../shared/people.ts'
import { labelOf, takes, untouched } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import {
  type Condition,
  cellOf,
  checkValue,
  type ExtraPart,
  extraKey,
  isFact,
  needsValue,
  type Part,
  partsOf,
  type Shape,
  writtenPart,
} from '../../shared/views.ts'
import { ask } from '../api.ts'
import { between, useDates } from '../card/line.ts'
import { useWords } from '../entry/words.ts'
import { useLanguages, useMe } from '../screens/shell.tsx'
import { labelText } from '../sending/label.ts'
import { channelName, useChannels } from '../sending/read.ts'
import { formatDate, formatWhen, languageName } from '../text/format.ts'

export type Named = Part & {
  name: string
  /** For a cell of the grid, the name of its channel alone. */
  channel?: string
}

/** Every field of a type, those that only some of its entries have, and what is known about any entry. */
export function useParts(type: EntryType, withExtras = true): Named[] {
  const { t } = useTranslation()
  const { data } = useQuery({
    queryKey: ['entries', 'extra-fields', type.id],
    queryFn: () => ask<List<ExtraPart>>(`/types/${type.id}/extra-fields`),
    enabled: withExtras,
  })
  const extras = data?.items ?? []
  const languages = useLanguages(type)
  const { data: channels = [] } = useChannels(type.sending)
  // The cells of the grid: each usual channel of the type, in each language it takes.
  const rows = languages.length ? languages : [type.language]
  const usual = type.sending
    ? type.channels.flatMap(({ id }) => channels.filter(each => each.id === id && !each.removed))
    : []
  const cells = usual.flatMap(channel =>
    rows.filter(code => takes(channel, code)).map(language => ({ channel, language })),
  )
  const all = partsOf(
    { ...type, languages: type.languages && languages.length > 0 },
    extras,
    cells.map(({ channel, language }) => ({ channel: channel.id, language })),
  )
  return all.map(part => {
    if (isFact(part.ref)) return { ...part, name: t(`list.${part.ref.replace('entry:', '') as 'added'}`) }
    const cell = cellOf(part.ref)
    if (cell) {
      const channel = channelName(usual.find(each => each.id === cell.channel)!)
      const name =
        rows.length > 1 ? t('sending.cellTitle', { channel, language: languageName(cell.language) }) : channel
      const options = part.options!.map(each => ({ ...each, name: t(`sending.states.${each.id as 'due'}`) as string }))
      return { ...part, name, channel, options }
    }
    if (part.ref === writtenPart) {
      const options = languages.map(code => ({ id: code, name: languageName(code), hidden: false }))
      return { ...part, name: t('list.written'), options }
    }
    // When a running field last got a value is named after that field.
    const of = part.ref.startsWith('log:') ? all.find(each => `log:${each.ref}` === part.ref) : part
    const name = part.name!
    // The same name can stand for two kinds of field.
    const twice = all.some(each => each !== of && each.kind !== 'last' && each.name === name)
    const shown = twice && of ? `${name} (${t(`kinds.${of.kind as 'text'}`)})` : name
    return { ...part, name: of === part ? shown : t('list.lastOf', { name: shown }) }
  })
}

export const findPart = (parts: Named[], ref: string) => parts.find(each => each.ref === ref)

/**
 * The columns a type starts with: those it says, where it goes in the language the list is shown in,
 * and when an entry last changed.
 */
export const startingColumns = ({ fields, language: first }: EntryType, parts: Named[], language?: string) => [
  ...fields
    .filter(each => each.inList && !each.title && !each.hidden && !['rich_text', 'file'].includes(each.kind))
    .map(each => each.id),
  ...parts.filter(each => cellOf(each.ref)?.language === (language ?? first)).map(each => each.ref),
  'entry:changed',
]

/** Whether a condition says enough to be used. */
export const isComplete = (parts: Named[], { field, is, value }: Condition) => {
  const part = findPart(parts, field)
  return Boolean(part) && (!needsValue(is) || checkValue(part!, is, value) !== undefined)
}

export const isShaped = ({ conditions }: Shape, text: string) => conditions.length > 0 || text !== ''

/** The text in one cell. */
export function useCell(type: EntryType) {
  const words = useWords()
  const { t } = useTranslation()
  const { timeZone } = useMe()
  return (part: Part, entry: ListedEntry): string => {
    const cell = cellOf(part.ref)
    if (cell) {
      const { grid, translated = [] } = entry
      if (!grid?.channels.includes(cell.channel)) return ''
      const release =
        grid.releases.find(each => each.channel === cell.channel && each.language === cell.language) ??
        untouched(cell.language, cell.channel)
      const written = cell.language === type.language || translated.includes(cell.language)
      return labelText(labelOf(release, { written, zone: timeZone }), timeZone, t)
    }
    switch (part.ref) {
      case 'entry:added':
      case 'entry:changed':
        return formatDate(entry[part.ref === 'entry:added' ? 'added' : 'changed'].at)
      case 'entry:added_by':
      case 'entry:changed_by':
        return entry[part.ref === 'entry:added_by' ? 'added' : 'changed'].by.name
    }
    const ref = part.ref.replace(/^log:/, '')
    const field = type.fields.find(each => each.id === ref)
    const extra = entry.extra.find(each => `extra:${extraKey(each.kind, each.name)}` === ref)
    if (part.kind === 'last') {
      const last = part.ref === 'entry:noted' ? entry.lastNote : field ? entry.last[field.key] : extra?.last
      return last ? formatWhen(last.at) : ''
    }
    const value = field ? entry.values[field.key] : extra?.value
    return words((field ?? extra ?? part) as never, value, entry.linked as Linked[])
  }
}

/** Columns as the line of a card, where each value has no heading above it. */
export function useColumnsLine(type: EntryType) {
  const { t } = useTranslation()
  const cell = useCell(type)
  const dates = useDates()
  return (columns: Named[], entry: ListedEntry) => {
    const said = dates(
      type,
      entry.values,
      columns.map(each => each.ref),
    )
    return columns
      .map(part => {
        const date = said.get(part.ref)
        if (date !== undefined) return date
        const text = cell(part, entry)
        // A state says nothing without where it is about.
        return text && part.kind === 'cell' ? `${t('list.nameOf', { name: part.name })} ${text}` : text
      })
      .filter(Boolean)
      .join(between)
  }
}

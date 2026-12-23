// The line under an entry's name: a few of its values in words.

import { useTranslation } from 'react-i18next'
import type { Field } from '../../shared/types.ts'
import { useWords } from '../entry/words.ts'
import { useMe } from '../screens/shell.tsx'
import type { CardEntry } from './content.ts'
import { datesSaid, type Typed } from './dates.ts'

/** Between the values of a summary. A line that wraps breaks after the dot, not before it. */
export const between = '\u00a0· '

/** `datesSaid`, by the place's clock and this year. */
export function useDates() {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  return (type: Typed, values: Record<string, unknown>, shown: string[], language?: string) =>
    datesSaid(type, values, shown, { t, zone: timeZone, year: String(new Date().getFullYear()), language })
}

/** The values of a summary, joined. */
export function useLine() {
  const words = useWords()
  const dates = useDates()
  return (fields: Field[], entry: CardEntry & { language?: string | undefined }, type: Typed) => {
    const said = dates(
      type,
      entry.values,
      fields.map(each => each.id),
      entry.language ?? type.language,
    )
    return fields
      .map(field => said.get(field.id) ?? words(field, entry.values[field.key], entry.linked))
      .filter(Boolean)
      .join(between)
  }
}

// Short values in words. Apart from the rest, because lists need this without everything that shows a whole text.

import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isDay, isMoment } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { Field } from '../../shared/types.ts'
import { useMe } from '../screens/shell.tsx'
import { formatDay, formatMoment, formatNumber } from '../text/format.ts'

export type Kindly = Pick<Field, 'kind' | 'options' | 'unit'>

/** A short value in words, for lists. Links are named by what they point at. */
export function useWords() {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  return ({ kind, options = [], unit }: Kindly, value: unknown, linked: Linked[] = []): string => {
    if (isEmpty(value)) return ''
    const option = (id: unknown) => options.find(each => each.id === id)?.name ?? ''
    const list = (Array.isArray(value) ? value : [value]) as string[]
    switch (kind) {
      case 'number':
        return typeof value === 'number' ? `${formatNumber(value)}${unit ? ` ${unit}` : ''}` : String(value)
      case 'toggle':
        return t(value ? 'entry.yes' : 'entry.no')
      case 'date':
      case 'date_time':
        // A date and time can be a day alone, which reads as a date does.
        if (isMoment(value)) return formatMoment(value, timeZone)
        return isDay(String(value)) ? formatDay(String(value)) : String(value)
      case 'choice':
      case 'choices':
        return list.map(option).join(', ')
      case 'tags':
        return list.join(', ')
      case 'link':
        // What someone can't see isn't among those linked, and says nothing.
        return list
          .flatMap(id => {
            const found = linked.find(each => each.id === id)
            return found ? [found.title || t('entry.untitled')] : []
          })
          .join(', ')
      default:
        return String(value)
    }
  }
}

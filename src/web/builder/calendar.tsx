// Whether the dates of a type show on the calendar, and which of them.

import { PlusIcon, XIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { type CalendarDate, mostDates } from '../../shared/calendar.ts'
import type { Problem } from '../../shared/errors.ts'
import type { Field } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { type Draft, datesOf } from './draft.ts'
import { BuilderSection } from './section.tsx'

export function TypeCalendar({
  draft,
  problems,
  onChange,
}: {
  draft: Draft
  problems: Problem[]
  onChange: (change: Partial<Draft>) => void
}) {
  const { t } = useTranslation()
  const shown = draft.fields.filter(each => !each.hidden)
  const dated = shown.filter(each => each.kind === 'date' || each.kind === 'date_time')
  const all = datesOf(draft)
  const dates = all.filter(each => dated.some(one => one.id === each.field))
  // Those of removed fields are kept, so that they come back with their field.
  const kept = all.filter(each => !dates.includes(each))
  const setDates = (next: CalendarDate[]) => onChange({ dates: [...next, ...kept] })
  const unused = dated.filter(each => !dates.some(one => one.field === each.id))
  // A field that is already where another date ends is less likely to be meant.
  const add = () => {
    const next = unused.find(each => !dates.some(one => one.end === each.id)) ?? unused[0]!
    setDates([...dates, { field: next.id, yearly: false }])
  }
  const nameOf = (field: Field) => field.name.trim() || t('field.unnamed')
  const summary = draft.calendar
    ? dates.map(date => nameOf(dated.find(each => each.id === date.field)!)).join(', ') || t('type.noDates')
    : t('type.off')
  return (
    <BuilderSection label={t('type.calendar')} summary={summary} className="max-w-xl">
      <SwitchRow
        label={t('type.calendar')}
        hint={t('type.calendarHint')}
        checked={draft.calendar}
        onChange={calendar =>
          onChange({
            calendar,
            ...(calendar && !dates.length && dated[0]
              ? { dates: [{ field: dated[0].id, yearly: false }, ...kept] }
              : {}),
          })
        }
      />
      {draft.calendar &&
        (dated.length ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">{t('type.datesHint')}</p>
            <ul className="flex w-full flex-col gap-4">
              {dates.map((date, i) => (
                <DateRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row is only its place in the list
                  key={i}
                  date={date}
                  fields={draft.fields}
                  free={[...unused, ...dated.filter(each => each.id === date.field)]}
                  problems={problems.filter(each => each.field?.startsWith(`dates.${all.indexOf(date)}.`))}
                  onChange={next => setDates(dates.map(each => (each === date ? next : each)))}
                  onRemove={() => setDates(dates.filter(each => each !== date))}
                />
              ))}
            </ul>
            {unused.length > 0 && dates.length < mostDates && (
              <Button variant="outline" onClick={add}>
                <PlusIcon data-icon="inline-start" />
                {t('type.addDate')}
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('type.noDates')}</p>
        ))}
    </BuilderSection>
  )
}

function DateRow({
  date,
  fields,
  free,
  problems,
  onChange,
  onRemove,
}: {
  date: CalendarDate
  /** All of them, also those that were removed. */
  fields: Field[]
  /** The fields with a date that no other row has. */
  free: Field[]
  problems: Problem[]
  onChange: (date: CalendarDate) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const nameOf = (field: Field) => field.name.trim() || t('field.unnamed')
  const start = fields.find(each => each.id === date.field)!
  const ends = fields.filter(each => !each.hidden && each.kind === start.kind && each !== start)
  const places = fields.filter(each => !each.hidden && each.kind === 'text')
  const about = (part: string) =>
    problems.filter(each => each.field?.endsWith(`.${part}`)).map(each => ({ ...each, field: `date_${part}` }))
  const wrong = ['field', 'end', 'place'].flatMap(about)
  const choose = (part: 'field' | 'end' | 'place', value: string) => {
    const { [part]: _, ...rest } = date
    const next = { ...rest, ...(value ? { [part]: value } : {}) } as CalendarDate
    // A date can't end where it starts, or at a date of another kind.
    const last = fields.find(each => each.id === next.end)
    const fits = last && last.id !== next.field && last.kind === fields.find(each => each.id === next.field)?.kind
    onChange(fits ? next : (({ end: _, ...others }) => others)(next))
  }
  const pick = (part: 'field' | 'end' | 'place', label: string, options: Field[], none?: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={`${id}-${part}`} className="text-sm font-medium">
        {label}
      </label>
      <Select
        id={`${id}-${part}`}
        // An end or a place that was removed stays, but isn't shown until it is back.
        value={options.some(each => each.id === date[part]) ? date[part] : ''}
        aria-invalid={about(part).length > 0 || undefined}
        {...(wrong.length ? { 'aria-describedby': `${id}-problem` } : {})}
        onChange={({ target }) => choose(part, target.value)}
      >
        {none && <option value="">{none}</option>}
        {options.map(each => (
          <option key={each.id} value={each.id}>
            {nameOf(each)}
          </option>
        ))}
      </Select>
    </div>
  )
  return (
    <li className="flex flex-col gap-2">
      <div className="grid items-end gap-x-3 gap-y-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        {pick('field', t('type.date'), free)}
        {pick('end', t('type.dateEnd'), ends, t('type.noEnd'))}
        {pick('place', t('type.datePlace'), places, t('type.noPlace'))}
        <Button
          variant="ghost"
          size="icon"
          className="justify-self-end"
          aria-label={t('type.removeDate', { name: nameOf(start) })}
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={date.yearly}
          onChange={({ target }) => onChange({ ...date, yearly: target.checked })}
        />
        {t('type.yearly')}
      </label>
      <FieldError id={`${id}-problem`} errors={wrong.map(each => ({ message: problemText(t, each) }))} />
    </li>
  )
}

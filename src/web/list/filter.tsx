// The conditions of a list.

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { PlusIcon, XIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { List } from '../../shared/people.ts'
import { canFill, type Kind } from '../../shared/types.ts'
import { type Condition, mostOf, needsValue, type Shape, type Test, testsOf } from '../../shared/views.ts'
import { ask } from '../api.ts'
import { newId, same } from '../entry/draft.ts'
import { type InputField, ValueInput } from '../entry/input.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { Select } from '../parts/select.tsx'
import { useLater } from './later.ts'
import { findPart, isComplete, type Named } from './parts.ts'

type Filter = Pick<Shape, 'match' | 'conditions'>
/** One line of the form, which may not say enough yet. */
type Row = Condition & { id: string }

interface Props {
  type: string
  parts: Named[]
  value: Filter
  onChange: (value: Filter) => void
  linked: Linked[]
  onPicked: (picked: Linked) => void
}

const rowsOf = (conditions: Condition[]): Row[] => conditions.map(each => ({ ...each, id: newId() }))
const blank = (): Row => ({ id: newId(), field: '', is: 'contains' })
/** Only the conditions, because the rest of the list's shape, such as how it shows, isn't this panel's to compare. */
const filterOf = ({ match, conditions }: Filter): Filter => ({ match, conditions })

export function FilterPanel({ type, parts, value, onChange, linked, onPicked }: Props) {
  const { t } = useTranslation()
  const [rows, setRows] = useState(() => (value.conditions.length ? rowsOf(value.conditions) : [blank()]))
  const [match, setMatch] = useState(value.match)
  const complete = (rows: Row[]) =>
    rows.filter(each => isComplete(parts, each)).map(({ id: _, ...condition }) => condition as Condition)
  const sent = useRef<Filter>(filterOf(value))
  const { later, forget } = useLater<Filter>(next => {
    if (same(next, sent.current)) return
    sent.current = next
    onChange(next)
  })
  // Going back, or to another view, brings other conditions than the ones that came from here.
  useEffect(() => {
    if (same(filterOf(value), sent.current)) return
    sent.current = filterOf(value)
    forget()
    setRows(value.conditions.length ? rowsOf(value.conditions) : [blank()])
    setMatch(value.match)
  }, [value, forget])
  const change = (now: Row[], how = match) => {
    setRows(now)
    setMatch(how)
    // Broken ones stay until someone takes them out, so that the list doesn't quietly show more.
    const broken = now.filter(each => each.field && !findPart(parts, each.field))
    later({ match: how, conditions: [...complete(now), ...broken.map(({ id: _, ...each }) => each)] })
  }
  // A row without a field yet is where the next condition goes, so adding another waits for it. Alone, it stays.
  const isWaiting = rows.some(each => !each.field)
  const remove = (row: Row) => {
    const left = rows.filter(each => each.id !== row.id)
    change(left.length ? left : [blank()])
  }
  return (
    <div className="flex flex-col gap-3">
      {rows.length > 1 && (
        <Select
          className="max-w-56"
          aria-label={t('list.match')}
          value={match}
          onChange={({ target }) => change(rows, target.value as Filter['match'])}
        >
          <option value="all">{t('list.all')}</option>
          <option value="any">{t('list.any')}</option>
        </Select>
      )}
      {rows.map((row, i) => (
        <Line
          key={row.id}
          type={type}
          row={row}
          number={i + 1}
          parts={parts}
          linked={linked}
          onPicked={onPicked}
          onChange={next => change(rows.map(each => (each.id === row.id ? next : each)))}
          onRemove={rows.length > 1 || row.field ? () => remove(row) : undefined}
        />
      ))}
      {rows.length < mostOf.conditions && !isWaiting && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setRows([...rows, blank()])}>
          <PlusIcon data-icon="inline-start" />
          {t('list.addCondition')}
        </Button>
      )}
    </div>
  )
}

/** Chooses a field, without showing which one is missing. */
export function PartSelect({
  parts,
  value,
  onChange,
  label,
  none,
}: {
  parts: Named[]
  value: string
  onChange: (ref: string) => void
  label: string
  /** What the empty choice says. */
  none: string
}) {
  const { t } = useTranslation()
  return (
    <Select className="sm:w-48" aria-label={label} value={value} onChange={({ target }) => onChange(target.value)}>
      <option value="">{none}</option>
      {value && !findPart(parts, value) && <option value={value}>{t('list.gone')}</option>}
      {parts.map(each => (
        <option key={each.ref} value={each.ref}>
          {each.name}
        </option>
      ))}
    </Select>
  )
}

function Line({
  type,
  row,
  number,
  parts,
  linked,
  onPicked,
  onChange,
  onRemove,
}: Pick<Props, 'type' | 'parts' | 'linked' | 'onPicked'> & {
  row: Row
  number: number
  onChange: (row: Row) => void
  onRemove: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const part = findPart(parts, row.field)
  const tests = part ? testsOf[part.kind] : []
  const choose = (field: string) => {
    const kind = findPart(parts, field)?.kind
    const { value: _, ...rest } = row
    // What was typed is kept only where it still means the same.
    onChange({
      ...(kind === part?.kind && !['choice', 'choices', 'tags', 'link', 'language'].includes(kind ?? '') ? row : rest),
      field,
      is: kind && kind !== part?.kind ? testsOf[kind][0]! : row.is,
    })
  }
  const test = (is: Test) => {
    const form = (each: Test) => formOf(each)
    const { value, ...rest } = row
    onChange(form(is) === form(row.is) ? { ...row, is } : { ...rest, is })
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset can't lay out its content in a row everywhere
    <div
      role="group"
      aria-label={t('list.condition', { number })}
      className="flex flex-wrap items-start gap-2 max-sm:border-b max-sm:pb-3 max-sm:last:border-0 max-sm:last:pb-0"
    >
      <PartSelect
        // A link to nothing they can see is empty everywhere for them, unless a saved view already asks about it.
        parts={parts.filter(each => testsOf[each.kind].length > 0 && (canFill(each) || each.ref === row.field))}
        value={row.field}
        onChange={choose}
        label={t('list.field')}
        none={t('list.chooseField')}
      />
      {part && (
        <Select
          className="sm:w-52"
          aria-label={t('list.how')}
          value={row.is}
          onChange={({ target }) => test(target.value as Test)}
        >
          {tests.map(each => (
            <option key={each} value={each}>
              {t(part.kind === 'cell' ? `cellTests.${each as 'on'}` : `tests.${each}`)}
            </option>
          ))}
        </Select>
      )}
      <div className="min-w-0 flex-1 basis-48">
        {part && needsValue(row.is) && (
          <Comparison
            // A field has an input of its own, so that nothing half typed moves along.
            key={`${row.field} ${formOf(row.is)}`}
            type={type}
            part={part}
            is={row.is}
            value={row.value}
            onChange={value => onChange({ ...row, value })}
            linked={linked}
            onPicked={onPicked}
          />
        )}
      </div>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          aria-label={t('list.removeCondition', { number })}
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      )}
    </div>
  )
}

/** Tests with the same form can share what was filled in. */
const formOf = (is: Test) =>
  is === 'between'
    ? 'two'
    : is === 'next_days' || is === 'last_days' || is === 'not_last_days'
      ? 'days'
      : is === 'any_of' || is === 'none_of'
        ? 'several'
        : needsValue(is)
          ? 'one'
          : 'none'

interface ComparisonProps extends Pick<Props, 'type' | 'linked' | 'onPicked'> {
  part: Named
  is: Test
  value: unknown
  onChange: (value: unknown) => void
}

function Comparison({ type, part, is, value, onChange, linked, onPicked }: ComparisonProps) {
  const { t } = useTranslation()
  const id = useId()
  const label = t('list.value', { name: part.name })
  const { kind } = part
  const input = (field: Partial<InputField>, value: unknown, onChange: (value: unknown) => void, label: string) => (
    <>
      <span id={`${id}-label`} hidden>
        {label}
      </span>
      <ValueInput
        field={{ name: part.name, kind: kind as Kind, ...field }}
        value={value}
        onChange={onChange}
        attributes={{ id, ...(field.kind === 'choices' || kind === 'link' ? {} : { 'aria-label': label }) }}
        linked={linked}
        onPicked={onPicked}
        self={undefined}
        linkWords={{ button: t('list.choose'), search: t('list.find') }}
      />
    </>
  )
  const simple = kind === 'number' ? { kind, ...(part.unit ? { unit: part.unit } : {}) } : { kind: 'date' as const }
  switch (formOf(is)) {
    case 'two': {
      const [from, to] = Array.isArray(value) ? value : []
      return (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {input(simple, from, each => onChange([each, to]), t('list.from', { name: part.name }))}
          <span>{t('list.and')}</span>
          {input(simple, to, each => onChange([from, each]), t('list.to', { name: part.name }))}
        </div>
      )
    }
    case 'days':
      return (
        <div className="flex items-center gap-2 text-sm">
          <Input
            type="number"
            min={0}
            max={36_500}
            className="w-24"
            aria-label={label}
            value={typeof value === 'number' ? value : ''}
            onChange={({ target }) => onChange(target.value ? Number(target.value) : undefined)}
          />
          {t('list.days', { count: typeof value === 'number' ? value : 0 })}
        </div>
      )
    case 'several':
      if (kind === 'link') return input({ to: part.to ?? [], many: true }, value, onChange, label)
      if (kind === 'tags' || kind === 'person')
        return <Known type={type} part={part} value={value} onChange={onChange} id={id} label={label} />
      return input({ kind: 'choices', options: part.options ?? [] }, value, onChange, label)
    default:
      if (['number', 'date', 'date_time', 'moment', 'last', 'cell'].includes(kind))
        return input(simple, value, onChange, label)
      return (
        <Input
          aria-label={label}
          autoComplete="off"
          maxLength={mostOf.words}
          value={isEmpty(value) ? '' : String(value)}
          onChange={({ target }) => onChange(target.value)}
        />
      )
  }
}

/** Chooses from the tags or the people that there are. */
function Known({
  type,
  part,
  value,
  onChange,
  id,
  label,
}: Pick<ComparisonProps, 'type' | 'part' | 'value' | 'onChange'> & { id: string; label: string }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const chosen = Array.isArray(value) ? (value as string[]) : []
  const query = new URLSearchParams({ field: part.ref, text })
  const { data, error } = useQuery({
    queryKey: ['entries', 'values', type, query.toString()],
    queryFn: () => ask<List<{ id: string; value: string; name: string }>>(`/types/${type}/values?${query}`),
    placeholderData: keepPreviousData,
  })
  const found = data?.items ?? []
  // What was chosen stays there, also when looking for something else.
  const options = [
    ...chosen
      .filter(each => !found.some(({ value }) => value === each))
      .map(each => ({ value: each, name: names[each] ?? (part.kind === 'tags' ? each : '') }))
      .filter(each => each.name),
    ...found,
  ]
  return (
    <div className="flex flex-col gap-2">
      {(text || found.length > 10) && (
        <Input
          className="max-w-56"
          aria-label={t('list.find')}
          placeholder={t('list.find')}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      )}
      <ProblemText error={error} />
      <span id={`${id}-label`} hidden>
        {label}
      </span>
      {options.length ? (
        <ValueInput
          field={{
            name: part.name,
            kind: 'choices',
            options: options.map(each => ({ id: each.value, name: each.name, hidden: false })),
          }}
          value={chosen}
          onChange={now => {
            setNames({ ...names, ...Object.fromEntries(options.map(each => [each.value, each.name])) })
            onChange(now)
          }}
          attributes={{ id }}
          linked={[]}
          onPicked={() => {}}
          self={undefined}
        />
      ) : (
        data && <p className="py-1.5 text-sm text-muted-foreground">{t(text ? 'list.noneFound' : 'list.noneYet')}</p>
      )}
    </div>
  )
}

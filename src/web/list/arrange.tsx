// The order, the groups and the columns of a list.

import { PlusIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { EntryType, Field } from '../../shared/types.ts'
import { canGroup, canShow, canSort, mostOf, type Order, type PartKind, type Shape } from '../../shared/views.ts'
import { Button } from '../parts/button.tsx'
import { Select } from '../parts/select.tsx'
import { PartSelect } from './filter.tsx'
import { findPart, type Named, startingColumns } from './parts.ts'

interface Props {
  parts: Named[]
  shape: Shape
  onChange: (change: Partial<Shape>) => void
}

/** How people call the two directions, which depends on what is sorted. A cell is grouped by what it says. */
const directionsOf = (kind: PartKind, grouping: boolean) => {
  switch (kind) {
    case 'cell':
      return grouping ? 'states' : 'plans'
    case 'number':
      return 'numbers'
    case 'date':
    case 'date_time':
    case 'moment':
    case 'last':
      return 'days'
    case 'choice':
    case 'choices':
      return 'options'
    case 'toggle':
      return 'toggle'
    default:
      return 'words'
  }
}

function Direction({
  parts,
  order,
  onChange,
  grouping = false,
}: {
  parts: Named[]
  order: Order
  onChange: (order: Order) => void
  grouping?: boolean
}) {
  const { t } = useTranslation()
  const part = findPart(parts, order.field)
  if (!part) return null
  const words = directionsOf(part.kind, grouping)
  return (
    <Select
      className="sm:w-48"
      aria-label={t('list.direction')}
      value={order.down ? 'down' : 'up'}
      onChange={({ target }) => onChange({ field: order.field, ...(target.value === 'down' ? { down: true } : {}) })}
    >
      <option value="up">{t(`directions.${words}_up`)}</option>
      <option value="down">{t(`directions.${words}_down`)}</option>
    </Select>
  )
}

export function SortPanel({ parts, shape: { sort, display }, onChange }: Props) {
  const { t } = useTranslation()
  const rows = sort.length ? sort : [{ field: '' }]
  const set = (i: number, order: Order) =>
    onChange({ sort: rows.map((each, at) => (at === i ? order : each)).filter(each => each.field) })
  const usable = parts.filter(canSort)
  const next = usable.find(part => !sort.some(each => each.field === part.ref))
  return (
    <div className="flex flex-col gap-3">
      {rows.map((order, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the place is what counts, and nothing is kept in a row
        <div key={i} className="flex flex-wrap items-center gap-2">
          <span className="w-16 text-sm text-muted-foreground">{t(i ? 'list.thenBy' : 'list.by')}</span>
          <PartSelect
            parts={usable}
            value={order.field}
            onChange={field => set(i, { field })}
            label={t(i ? 'list.thenSortBy' : 'list.sortBy')}
            // Without a sort, a board shows its cards where people put them.
            none={t(display === 'board' ? 'list.asArranged' : 'list.newestFirst')}
          />
          <Direction parts={parts} order={order} onChange={each => set(i, each)} />
          {sort.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label={t('list.removeOrder', { number: i + 1 })}
              onClick={() => set(i, { field: '' })}
            >
              <XIcon />
            </Button>
          )}
        </div>
      ))}
      {sort.length > 0 && sort.length < mostOf.sort && next && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => onChange({ sort: [...sort, { field: next.ref }] })}
        >
          <PlusIcon data-icon="inline-start" />
          {t('list.addOrder')}
        </Button>
      )}
    </div>
  )
}

export function GroupPanel({ parts, shape: { group }, onChange }: Props) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-16 text-sm text-muted-foreground">{t('list.by')}</span>
      <PartSelect
        parts={parts.filter(canGroup)}
        value={group?.field ?? ''}
        onChange={field => onChange({ group: field ? { field } : null })}
        label={t('list.groupBy')}
        none={t('list.noGroups')}
      />
      {group && <Direction parts={parts} order={group} onChange={group => onChange({ group })} grouping />}
    </div>
  )
}

export function ColumnPanel({
  parts,
  shape,
  onChange,
  type,
  language,
}: Props & { type: EntryType; language: string | undefined }) {
  const { t } = useTranslation()
  const shown = shape.columns ?? startingColumns(type, parts, language)
  const usable = parts.filter(canShow)
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">{t('list.columns')}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4 gap-y-2">
        {usable.map(({ ref, name }) => (
          <label key={ref} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={shown.includes(ref)}
              onChange={({ target }) => {
                const now = target.checked ? [...shown, ref] : shown.filter(each => each !== ref)
                // In the order of the fields, however they were ticked.
                onChange({ columns: usable.map(each => each.ref).filter(each => now.includes(each)) })
              }}
            />
            <span className="truncate">{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Which single choice field gives a board its lanes, for a type that has more than one. */
export function LanePanel({
  fields,
  value,
  onChange,
}: {
  fields: Field[]
  value: string
  onChange: (lanes: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{t('board.lanesBy')}</span>
      <Select
        className="sm:w-48"
        aria-label={t('board.lanesBy')}
        value={value}
        onChange={({ target }) => onChange(target.value)}
      >
        {fields.map(each => (
          <option key={each.id} value={each.id}>
            {each.name}
          </option>
        ))}
      </Select>
    </div>
  )
}

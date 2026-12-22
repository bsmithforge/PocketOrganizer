// The first few entries of a type or of one of its views.

import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { List } from '../../shared/people.ts'
import type { EntryType } from '../../shared/types.ts'
import { canShow, emptyShape, type Shape, type View } from '../../shared/views.ts'
import { ask, useTypes } from '../api.ts'
import { CardRow } from '../card/card.tsx'
import { pictureOf } from '../card/content.ts'
import { AddEntryLine } from '../list/add.tsx'
import { useEntries } from '../list/entries.ts'
import { findPart, startingColumns, useCell, useParts } from '../list/parts.ts'
import { asButton } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { Frame, line, Waiting } from './frame.tsx'
import type { Of } from './widgets.ts'

const most = 5

/** The views of every type at once, because a home screen often has several. */
export const useAllViews = () =>
  useQuery({ queryKey: ['views'], queryFn: () => ask<List<View>>('/views'), select: ({ items }) => items })

export function ListWidget({ widget }: { widget: Of<'list'> }) {
  const type = useTypes().data?.find(each => each.id === widget.type)
  const { data: views, error } = useAllViews()
  const view = views?.find(each => each.id === widget.view)
  if (!type) return null
  if (widget.view && !view) return <NoView type={type} error={error} isLoading={!views} />
  return <Entries type={type} view={view} />
}

const icon = (type: EntryType) => <TypeIcon {...type} className="size-6 shrink-0 rounded" />

function NoView({ type, error, isLoading }: { type: EntryType; error: Error | null; isLoading: boolean }) {
  const { t } = useTranslation()
  return (
    <Frame kind="list" icon={icon(type)} title={type.plural}>
      <div className="px-4 text-muted-foreground">
        {error ? <ProblemText error={error} /> : !isLoading && t('views.gone')}
      </div>
      {isLoading && <Waiting lines={most} />}
    </Frame>
  )
}

function Entries({ type, view }: { type: EntryType; view: View | undefined }) {
  const { t } = useTranslation()
  const shape: Shape = view?.shape ?? emptyShape
  const list = useEntries(type.id, { ...shape, group: null }, '', true, { limit: most })
  // Fields that only some entries have are never shown unless a view asks for them.
  const parts = useParts(type, view !== undefined)
  const cell = useCell(type)
  // What it is sorted by says most about why these are the first. Where entries go only shows when a view asks,
  // and when each one last changed only when it asks for that too, since it is the same day for most.
  const starting = startingColumns(type, []).filter(each => each !== 'entry:changed')
  const columns = [...new Set([...shape.sort.map(each => each.field), ...(shape.columns ?? starting)])]
    .flatMap(ref => findPart(parts, ref) ?? [])
    .filter(canShow)
    .slice(0, 3)
  const address = { params: { key: type.key }, search: view ? { view: view.id } : {} }
  const canEdit = type.level === 'edit'
  return (
    <Frame
      kind="list"
      icon={icon(type)}
      title={
        <Link to="/t/$key" {...address} className="hover:underline">
          {view ? view.name : type.plural}
        </Link>
      }
      action={
        canEdit && (
          <Link
            to="/entries/$id"
            params={{ id: 'new' }}
            search={{ type: type.key }}
            aria-label={t('entry.add', { name: type.name })}
            title={t('entry.add', { name: type.name })}
            {...asButton({ variant: 'ghost', size: 'icon-sm' })}
          >
            <PlusIcon />
          </Link>
        )
      }
    >
      {canEdit && (
        <div className="px-4 pb-2">
          <AddEntryLine type={type} />
        </div>
      )}
      {list.error ? (
        <div className="px-4">
          <ProblemText error={list.error} />
        </div>
      ) : !list.items ? (
        <Waiting lines={Math.min(type.entries || 1, most)} tall />
      ) : list.items.length ? (
        <ul>
          {list.items.map(entry => {
            const said = columns
              .map(part => {
                const text = cell(part, entry)
                // A state says nothing without where it is about.
                return text && part.kind === 'cell' ? `${t('list.nameOf', { name: part.name })} ${text}` : text
              })
              .filter(Boolean)
            return (
              <li key={entry.id} data-slot="line" className={line}>
                <CardRow
                  id={entry.id}
                  title={entry.title}
                  titleIn={entry.titleIn}
                  type={type}
                  {...pictureOf(entry, type)}
                  line={said.join(' · ')}
                />
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-4 text-muted-foreground">{t(view ? 'list.nothingFits' : 'entry.none')}</p>
      )}
      {list.total !== undefined && list.total > most && (
        <Link to="/t/$key" {...address} className="self-start px-4 text-link hover:underline">
          {t('home.seeAll', { count: list.total })}
        </Link>
      )}
    </Frame>
  )
}

// The entries of one type, and those in its trash.

import { hashKey } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowUpDownIcon,
  Columns3Icon,
  LayoutGridIcon,
  ListFilterIcon,
  LockIcon,
  PlusIcon,
  Rows3Icon,
  TableIcon,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Entry, Linked } from '../../shared/entries.ts'
import { canPlan } from '../../shared/sending.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import { emptyShape, type Shape } from '../../shared/views.ts'
import { isAbout, useTypes } from '../api.ts'
import { typeIn, useLanguages } from '../entry/languages.tsx'
import { DeleteForGood, daysLeft, Restore, refreshLists } from '../entry/trash.tsx'
import { AddEntryLine } from '../list/add.tsx'
import { ColumnPanel, GroupPanel, SortPanel } from '../list/arrange.tsx'
import { useEntries } from '../list/entries.ts'
import { FilterPanel } from '../list/filter.tsx'
import { ListLanguages } from '../list/languages.tsx'
import { isShaped, useParts } from '../list/parts.ts'
import { SearchBox } from '../list/search-box.tsx'
import { ChosenBar, useChoice } from '../list/several.tsx'
import { EntryList } from '../list/table.tsx'
import { useViews, ViewActions, ViewTabs } from '../list/views.tsx'
import { asButton, Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { Back, NotFound, Page, useMe } from './shell.tsx'

/** Finds the type an address is about. */
function WithType({ children }: { children: (type: EntryType) => ReactNode }) {
  const { key } = useParams({ strict: false })
  const { data: types, error } = useTypes()
  const type = types?.find(each => each.key === key)
  if (!types) return <ProblemText error={error} />
  return type ? children(type) : <NotFound />
}

export const TypeScreen = () => <WithType>{type => <Shown key={type.id} type={type} />}</WithType>
export const TrashScreen = () => (
  <WithType>{type => (type.level === 'edit' ? <Trash key={type.id} type={type} /> : <NotFound />)}</WithType>
)

type Panel = 'filter' | 'sort' | 'group' | 'columns'

/**
 * A list starts as cards when a picture or file is shown in it, and as a table otherwise. Then the browser keeps the
 * last choice for each type, because a type ID belongs to this install.
 */
function displayOf(type: EntryType, choice?: Shape['display']) {
  const key = `display:${type.id}`
  const start = type.fields.some(each => each.inList && !each.hidden && each.kind === 'file') ? 'cards' : 'table'
  try {
    if (choice) localStorage.setItem(key, choice)
    const kept = localStorage.getItem(key)
    return kept === 'cards' || kept === 'table' ? kept : start
  } catch {
    return start
  }
}

const sameShape = (a: Shape, b: Shape) =>
  hashKey([{ display: 'table', ...a }]) === hashKey([{ display: 'table', ...b }])

/** A list in another language than its type's first calls everything by its name there. */
function Shown({ type }: { type: EntryType }) {
  const { language, view, shape } = useSearch({ from: '/inside/t/$key' })
  const languages = useLanguages(type)
  // A language that was removed, a type that is written in one language now, or its first one.
  if (language && (language === type.language || !languages.includes(language)))
    return <Navigate to="/t/$key" params={{ key: type.key }} search={({ language: _, ...rest }) => rest} replace />
  if (!view && !shape && displayOf(type) === 'cards')
    return (
      <Navigate
        to="/t/$key"
        params={{ key: type.key }}
        search={previous => ({ ...previous, shape: { ...emptyShape, display: 'cards' } })}
        replace
      />
    )
  return <Entries type={language ? typeIn(type, language) : type} language={language} />
}

function Entries({ type, language }: { type: EntryType; language: string | undefined }) {
  const { t } = useTranslation()
  const { access } = useMe()
  const navigate = useNavigate()
  const { view: viewId, shape: changed, text = '' } = useSearch({ from: '/inside/t/$key' })
  const { views, error: viewsError } = useViews(type.id)
  const parts = useParts(type)
  const view = views?.find(each => each.id === viewId)
  // Without a view, Table or Cards is what this device keeps, so choosing one isn't a change to undo or save.
  const usual = view?.shape ?? { ...emptyShape, display: displayOf(type) }
  const shape = changed ?? usual
  const [open, setOpen] = useState<Panel>()
  // What was just picked has a name here before the server answers with it.
  const [picked, setPicked] = useState<Linked[]>([])

  // A view has to arrive before its list, or everything would show for a moment.
  const isReady = !viewId || views !== undefined
  const list = useEntries(type.id, shape, text, isReady && (!viewId || view !== undefined), { language })
  const linked = [...picked, ...list.linked]
  const canEdit = type.level === 'edit'
  const canChoose = canEdit || (type.sending && canPlan(access, type.level))
  const several = useChoice(list.items, JSON.stringify([viewId, list.query]))

  const go = (next: { shape?: Shape; text?: string }) => {
    const shape = 'shape' in next ? next.shape : changed
    const words = next.text ?? text
    return navigate({
      to: '/t/$key',
      params: { key: type.key },
      search: {
        ...(viewId ? { view: viewId } : {}),
        ...(shape && !sameShape(shape, usual) ? { shape } : {}),
        ...(words ? { text: words } : {}),
        ...(language ? { language } : {}),
      },
      // Otherwise the back button would go through every letter that was typed.
      replace: true,
      resetScroll: false,
    })
  }
  const reshape = (change: Partial<Shape>) => go({ shape: { ...shape, ...change } })
  const isChanged = changed !== undefined && !sameShape(changed, usual)
  const shaped = isShaped(shape, text)
  const { conditions, sort, group } = shape
  const buttons: [Panel, typeof ListFilterIcon, number][] = [
    ['filter', ListFilterIcon, conditions.length],
    ['sort', ArrowUpDownIcon, sort.length],
    ['group', Rows3Icon, group ? 1 : 0],
    ['columns', Columns3Icon, 0],
  ]
  const isEmptyType = list.items?.length === 0 && !shaped
  return (
    <Page
      wide
      title={type.plural}
      icon={<TypeIcon {...type} className="size-9 rounded-lg text-xl" />}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {can(access, 'types') && canEdit && (
            <Link to="/types/$id" params={{ id: type.id }} {...asButton({ variant: 'outline' })}>
              {t('type.changeThis')}
            </Link>
          )}
          {canEdit && (
            <Link to="/entries/$id" params={{ id: 'new' }} search={{ type: type.key }} {...asButton()}>
              <PlusIcon data-icon="inline-start" />
              {t('entry.add', { name: type.name })}
            </Link>
          )}
        </div>
      }
    >
      {type.private && (
        <p className="-mt-4 flex items-center gap-1.5 text-sm text-muted-foreground">
          <LockIcon aria-hidden className="size-4" />
          {t('type.privateHint')}
        </p>
      )}
      <ProblemText error={viewsError} />
      <ListLanguages type={type} />
      {views && (views.length > 0 || viewId) && <ViewTabs type={type} views={views} language={language} />}
      {canEdit && <AddEntryLine type={type} />}
      {viewId && views && !view ? (
        <p className="text-muted-foreground">{t('views.gone')}</p>
      ) : isEmptyType ? (
        <div {...panel('empty')}>
          <h2 className="font-medium">{t('entry.none')}</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t(canEdit ? 'entry.noneHint' : 'entry.noneHintOthers')}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox key={type.id} text={text} onChange={text => go({ text })} label={t('list.search')} />
            {buttons.map(([name, Icon, count]) => (
              <Button
                key={name}
                variant="outline"
                aria-expanded={open === name}
                aria-controls="list-panel"
                onClick={() => setOpen(open === name ? undefined : name)}
              >
                <Icon data-icon="inline-start" />
                {t(`list.${name}`)}
                {count > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                    {count}
                  </span>
                )}
              </Button>
            ))}
          </div>
          {open && (
            <section id="list-panel" aria-label={t(`list.${open}`)} {...panel('box', 'bg-muted/30 p-3 sm:p-4')}>
              {open === 'filter' && (
                <FilterPanel
                  type={type.id}
                  parts={parts}
                  value={shape}
                  onChange={reshape}
                  linked={linked}
                  onPicked={each => setPicked(all => [...all, each])}
                />
              )}
              {open === 'sort' && <SortPanel parts={parts} shape={shape} onChange={reshape} />}
              {open === 'group' && <GroupPanel parts={parts} shape={shape} onChange={reshape} />}
              {open === 'columns' && (
                <ColumnPanel parts={parts} shape={shape} onChange={reshape} type={type} language={language} />
              )}
            </section>
          )}
          <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
            <fieldset className="flex gap-0.5 rounded-lg bg-muted p-0.5">
              <legend className="sr-only">{t('cardViews.show')}</legend>
              {(['table', 'cards'] as const).map(display => {
                const active = (shape.display ?? 'table') === display
                const Icon = display === 'table' ? TableIcon : LayoutGridIcon
                return (
                  <Button
                    key={display}
                    size="sm"
                    variant={active ? 'outline' : 'ghost'}
                    aria-pressed={active}
                    onClick={() => {
                      if (!viewId) displayOf(type, display)
                      reshape({ display })
                    }}
                  >
                    <Icon data-icon="inline-start" />
                    {t(`cardViews.${display}`)}
                  </Button>
                )
              })}
            </fieldset>
            <p role="status" className="me-auto text-sm text-muted-foreground">
              {list.total !== undefined && !list.error && t('type.entries', { count: list.total })}
            </p>
            <ViewActions
              key={viewId}
              type={type}
              view={view}
              shape={shape}
              changed={isChanged}
              onReset={() => go({ shape: usual })}
              language={language}
            />
          </div>
          {list.error ? (
            <ListProblem error={list.error} />
          ) : list.items?.length === 0 ? (
            <div {...panel('empty')}>
              <p>{t('list.nothingFits')}</p>
              <Button variant="outline" onClick={() => go({ shape: { ...shape, conditions: [] }, text: '' })}>
                {t('list.showAll')}
              </Button>
            </div>
          ) : (
            list.items && (
              <EntryList
                choice={canChoose ? several.choice : undefined}
                type={type}
                parts={parts}
                shape={{ ...shape, group: list.group }}
                onSort={sort => reshape({ sort })}
                items={list.items}
                groups={list.groups}
                label={view ? translated(view, 'name', language) : type.plural}
                language={language}
              />
            )
          )}
          {!list.error && <ShowMore list={list} />}
          {canChoose && (
            <ChosenBar
              type={type}
              parts={parts}
              language={language}
              chosen={several.chosen}
              isAll={several.isAll}
              onAll={() => several.choice.onAll(true)}
              onKeep={several.keep}
            />
          )}
        </div>
      )}
      {canEdit && (
        <Link
          to="/t/$key/trash"
          params={{ key: type.key }}
          className="self-start text-sm text-muted-foreground hover:underline"
        >
          {t('trash.open')}
        </Link>
      )}
    </Page>
  )
}

/** Why there is no list, when what it is shaped by has changed since. An empty list would be misleading. */
function ListProblem({ error }: { error: unknown }) {
  const { t } = useTranslation()
  const reason = isAbout(error, 'unseen')
    ? t('list.unseen')
    : isAbout(error, 'unknown_name') || isAbout(error, 'invalid_value')
      ? t('list.broken')
      : undefined
  return reason ? (
    <p role="alert" {...panel('empty', 'block')}>
      {reason}
    </p>
  ) : (
    <ProblemText error={error} />
  )
}

function Trash({ type }: { type: EntryType }) {
  const { t } = useTranslation()
  const { access } = useMe()
  const list = useList<Entry>('entries', `/entries?type=${type.id}&trashed=true`)
  return (
    <Page
      title={t('trash.title', { name: type.plural })}
      before={
        <Back to="/t/$key" params={{ key: type.key }}>
          {type.plural}
        </Back>
      }
    >
      <p className="-mt-4 text-muted-foreground">{t('trash.hint')}</p>
      <ProblemText error={list.error} />
      {list.items?.length === 0 && <p>{t('trash.empty')}</p>}
      {list.items && list.items.length > 0 && (
        <ul {...panel('list')}>
          {list.items.map(entry => (
            <li key={entry.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex min-w-0 flex-1 basis-48 flex-col">
                <Link
                  to="/entries/$id"
                  params={{ id: entry.id }}
                  className="self-start truncate font-medium hover:underline"
                >
                  {entry.title || t('entry.untitled')}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {t('trash.left', { count: daysLeft(entry.trashed!) })}
                </span>
              </span>
              <Restore entry={entry} onDone={refreshLists} />
              {can(access, 'purge') && <DeleteForGood entry={entry} onDone={refreshLists} />}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </Page>
  )
}

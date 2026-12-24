// Every board someone can see, of every type, as the calendar gathers dates. One board shows at a time, at its full
// size, and can be put on the home screen.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import { CheckIcon, PlusIcon, UsersIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type Home, startingWidgets, type Widget } from '../../shared/home.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import { emptyShape } from '../../shared/views.ts'
import { ask, queries, send, useAllViews, useTypes } from '../api.ts'
import { useParts } from '../list/parts.ts'
import { tab } from '../list/views.tsx'
import { asButton, Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { ProblemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { Page, useMe } from '../screens/shell.tsx'
import { Board } from './board.tsx'
import { boardsOf, choicesOf, type SavedBoard } from './boards.ts'
import { useBoard } from './lanes.ts'
import { laneInput } from './make.tsx'
import { forgetPick, pickFor } from './pick.ts'

export function BoardsScreen() {
  const { t } = useTranslation()
  const { board: asked } = useSearch({ from: '/inside/boards' })
  const { data: types, error } = useTypes()
  const { data: views, error: viewsError } = useAllViews()
  const all = types && views ? boardsOf(types, views) : undefined
  const here = all?.find(each => each.view.id === asked) ?? all?.[0]
  // The address says which board shows, so that its tab is marked and a copied link opens the same one.
  if (here && asked !== here.view.id) return <Navigate to="/boards" search={{ board: here.view.id }} replace />
  return (
    <Page title={t('boards.title')} wide actions={types && <NewBoard types={types} />}>
      <ProblemText error={error ?? viewsError} />
      {all && !here && <p {...panel('empty', 'text-sm text-muted-foreground')}>{t('boards.none')}</p>}
      {all && here && (
        <div className="flex flex-col gap-4">
          {all.length > 1 ? (
            <nav aria-label={t('boards.title')} className="flex gap-5 overflow-x-auto border-b">
              {all.map(each => (
                <Link key={each.view.id} to="/boards" search={{ board: each.view.id }} {...tab}>
                  <Name board={each} />
                </Link>
              ))}
            </nav>
          ) : (
            <h2 className="flex items-center gap-2 font-medium">
              <Name board={here} />
            </h2>
          )}
          <Shown key={here.view.id} board={here} />
        </div>
      )}
    </Page>
  )
}

/** A board's name, with the icon of its type. A screen reader hears the type's name after it. */
function Name({ board: { type, view } }: { board: SavedBoard }) {
  const { t } = useTranslation()
  return (
    <>
      <TypeIcon icon={type.icon} color={type.color} className="size-5 rounded" />
      <span className="max-w-56 truncate">
        {translated(view, 'name', undefined)}
        <span className="sr-only">{t('boards.ofType', { plural: type.plural })}</span>
      </span>
      {view.shared && (
        <>
          <UsersIcon aria-hidden className="size-3.5" />
          <span className="sr-only">{t('views.shared')}</span>
        </>
      )}
    </>
  )
}

function Shown({ board: { type, view } }: { board: SavedBoard }) {
  const { t } = useTranslation()
  const name = translated(view, 'name', undefined)
  // What the home screen's board started, once.
  const [pick] = useState(() => pickFor(view.id))
  useEffect(forgetPick, [])
  const board = useBoard(type.id, view.shape, '', true, undefined)
  const parts = useParts(type)
  const total = board.board?.lanes.reduce((sum, lane) => sum + lane.entries, 0)
  return (
    <>
      <ProblemText error={board.error} />
      {board.board && (
        <Board
          type={type}
          parts={parts}
          shape={view.shape}
          board={board.board}
          updated={board.updated}
          loading={board.loading}
          onShowMore={board.showMore}
          choice={undefined}
          language={undefined}
          arrival={pick && { pick, name }}
          head={
            <>
              <p role="status" className="me-auto text-sm text-muted-foreground">
                {total !== undefined && t('type.entries', { count: total })}
              </p>
              <ToHome type={type} view={view.id} name={name} />
              <Link
                to="/t/$key"
                params={{ key: type.key }}
                search={{ view: view.id }}
                {...asButton({ variant: 'outline', size: 'sm' })}
              >
                {t('boards.open', { plural: type.plural })}
              </Link>
            </>
          }
        />
      )}
    </>
  )
}

/** Puts the board on the home screen, with Undo, or says that it is there. */
function ToHome({ type, view, name }: { type: EntryType; view: string; name: string }) {
  const { t } = useTranslation()
  const { data: types = [] } = useTypes()
  const home = useQuery({ queryKey: ['home'], queryFn: () => ask<Home>('/home') })
  const there = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const keep = useMutation({
    // One at a time, with the home screen's own changes.
    scope: { id: 'home' },
    mutationFn: (widgets: Widget[] | null) => (widgets ? send('PUT', '/home', { widgets }) : send('DELETE', '/home')),
    onMutate: async widgets => {
      await queries.cancelQueries({ queryKey: ['home'] })
      queries.setQueryData<Home>(['home'], { widgets })
    },
    onError: () => queries.invalidateQueries({ queryKey: ['home'] }),
  })
  if (!home.data) return null
  const before = home.data.widgets
  const widgets = before ?? startingWidgets(types)
  if (widgets.some(each => 'view' in each && each.view === view))
    return (
      <span
        ref={there}
        tabIndex={-1}
        className="flex h-7 items-center gap-1.5 rounded-md px-1 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <CheckIcon aria-hidden className="size-4" />
        {t('boards.onHome')}
      </span>
    )
  const add = () => {
    keep.mutate([...widgets, { id: view, kind: 'board', type: type.id, view, wide: true }], {
      onSuccess: () => {
        there.current?.focus()
        notify({
          text: t('boards.added', { name }),
          undo: () => keep.mutateAsync(before).then(() => {}),
          afterUndo: () => button.current?.focus(),
        })
      },
    })
  }
  return (
    <>
      <ProblemText error={keep.error} />
      <Button ref={button} size="sm" variant="outline" disabled={keep.isPending} onClick={add}>
        <PlusIcon data-icon="inline-start" />
        {t('boards.addHome')}
      </Button>
    </>
  )
}

/** Starts a board of a type, in its list, where it is made or saved as a view. */
function NewBoard({ types }: { types: EntryType[] }) {
  const { t } = useTranslation()
  const { access } = useMe()
  const navigate = useNavigate()
  // As in its list, for those who may change its entries.
  const offered = types.filter(type => type.level === 'edit' && (choicesOf(type).length > 0 || can(access, 'types')))
  if (!offered.length) return null
  const start = async (type: EntryType) => {
    await navigate({ to: '/t/$key', params: { key: type.key }, search: { shape: { ...emptyShape, display: 'board' } } })
    // Where the keyboard goes on: naming the lanes, or the switch that shows it is a board.
    requestAnimationFrame(() =>
      (
        document.getElementById(laneInput) ?? document.querySelector<HTMLElement>('#layouts [aria-pressed="true"]')
      )?.focus(),
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        {t('boards.new')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {offered.map(type => (
          <DropdownMenuItem key={type.id} onClick={() => start(type)}>
            <TypeIcon icon={type.icon} color={type.color} className="size-5 rounded" />
            {type.plural}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

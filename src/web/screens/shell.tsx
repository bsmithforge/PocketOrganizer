// What surrounds every screen for someone who is signed in.

import { Dialog as Drawer } from '@base-ui/react/dialog'
import { createLink, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { cn } from 'cn'
import {
  ArrowLeftIcon,
  CalendarIcon,
  HistoryIcon,
  HouseIcon,
  LogOutIcon,
  MenuIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquareKanbanIcon,
  UserIcon,
  UsersIcon,
} from 'lucide-react'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Session } from '../../shared/people.ts'
import type { EntryType } from '../../shared/types.ts'
import { refreshSession, send, useAllViews, useSession, useTypes } from '../api.ts'
import { boardsOf } from '../board/boards.ts'
import { Peek } from '../card/peek.tsx'
import { Questions } from '../parts/ask.tsx'
import { Button } from '../parts/button.tsx'
import { Entrance, Unreachable, useTitle } from '../parts/entrance.tsx'
import { Mark } from '../parts/mark.tsx'
import { Notices } from '../parts/notice.tsx'
import { ThemeMenu } from '../parts/theme-menu.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { hasUnsaved, letGo } from '../unsaved.ts'
import { Setup } from './setup.tsx'
import { SignIn } from './sign-in.tsx'

type SignedIn = Extract<Session, { state: 'signed_in' }>
const Me = createContext<SignedIn | undefined>(undefined)
/** Who is signed in, for any screen inside the shell. */
export const useMe = () => useContext(Me)!

/** The languages of a type, with the one it is written in first at the start. None while it has one. */
export function useLanguages(type: Pick<EntryType, 'languages' | 'language'> | undefined): string[] {
  const { languages } = useMe()
  if (!type?.languages || languages.length < 2) return []
  return [type.language, ...languages.filter(each => each !== type.language)]
}

/** Languages and channels belong to those who may change types, so they may be all someone sees in the settings. */
export function useHasSettings() {
  const { access, languages } = useMe()
  const { data: types = [] } = useTypes()
  return (
    can(access, 'settings') ||
    (can(access, 'types') && (languages.length > 1 || types.some(each => each.languages || each.sending)))
  )
}

/** For a new screen to say that it is there, to those who can't see it change. */
const Arrival = createContext<(title: string) => void>(() => {})

/** Opens with whichever screen fits: setting up, signing in, or the one asked for. */
export function Shell() {
  const { t } = useTranslation()
  const { data, error, refetch, isFetching } = useSession()
  const kept = useRef<SignedIn>(undefined)
  if (data?.state === 'signed_in') kept.current = data
  else if (data?.state !== 'signed_out' || !hasUnsaved()) kept.current = undefined
  if (data?.state === 'signed_in' || data?.state === 'signed_out')
    return (
      <>
        {data.state === 'signed_out' && <SignIn place={data.place} />}
        {/* Work that wasn't saved yet waits behind the sign-in screen, for the same person only. */}
        {kept.current && (
          <div key={kept.current.person.id} hidden={data.state === 'signed_out'}>
            <Me value={kept.current}>
              <Inside />
            </Me>
          </div>
        )}
      </>
    )
  if (data?.state === 'setup') return <Setup />
  if (error)
    return (
      <Unreachable>
        <Button className="self-start" onClick={() => refetch()} disabled={isFetching}>
          {t('tryAgain')}
        </Button>
      </Unreachable>
    )
  return null
}

function Inside() {
  const { t } = useTranslation()
  const { place } = useMe()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const main = useRef<HTMLElement>(null)
  const path = useRouterState({ select: state => state.location.pathname })
  // biome-ignore lint/correctness/useExhaustiveDependencies: going anywhere closes the menu
  useEffect(() => setOpen(false), [path])

  // The browser itself says the first screen, and starts at the top, where the button to skip the menu is. A screen
  // that is drawn again while it loads is still the first one.
  const first = useRef(path)
  const hasMoved = useRef(false)
  hasMoved.current ||= path !== first.current
  const arrive = useCallback((next: string) => {
    if (!hasMoved.current) return
    setTitle(next)
    // What was clicked may be gone. Otherwise the keyboard would start again at the very top.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true })
  }, [])

  return (
    <>
      {/* In a box of its own, so that a theme that gives buttons a place or a size can't make it take up room. */}
      <div className="fixed start-3 top-3 z-50">
        <Button className="sr-only focus-visible:not-sr-only focus-visible:px-3" onClick={() => main.current?.focus()}>
          {t('menu.skip')}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {title}
      </p>
      <div className="min-h-svh md:grid md:grid-cols-[15rem_1fr]">
        <aside data-slot="side-menu" className="sticky top-0 hidden h-svh border-e bg-card md:block">
          <Menu />
        </aside>
        <header
          data-slot="top-bar"
          className="sticky top-0 z-20 flex h-13 items-center gap-2 border-b bg-card px-3 md:hidden"
        >
          <Drawer.Root open={open} onOpenChange={setOpen}>
            <Drawer.Trigger render={<Button variant="ghost" size="icon" aria-label={t('menu.open')} />}>
              <MenuIcon />
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Backdrop
                data-slot="dialog-backdrop"
                className="fixed inset-0 z-50 bg-black/30 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
              />
              <Drawer.Popup
                data-slot="side-menu"
                className="fixed inset-y-0 start-0 z-50 w-64 max-w-[85vw] bg-card shadow-lg outline-none duration-150 data-open:animate-in data-open:slide-in-from-start data-closed:animate-out data-closed:slide-out-to-start"
              >
                <Drawer.Title className="sr-only">{t('menu.label')}</Drawer.Title>
                <Menu />
              </Drawer.Popup>
            </Drawer.Portal>
          </Drawer.Root>
          <span className="truncate font-heading font-medium">{place}</span>
        </header>
        <main ref={main} tabIndex={-1} className="min-w-0 px-4 py-6 outline-none sm:px-8 sm:py-10">
          <Arrival value={arrive}>
            <Outlet />
          </Arrival>
        </main>
      </div>
      <Peek />
      <Notices />
      <Questions />
    </>
  )
}

async function signOut() {
  if (!(await letGo())) return
  await send('DELETE', '/session')
  await refreshSession()
}

function Menu() {
  const { t } = useTranslation()
  const { place, person, access } = useMe()
  const { data: types = [] } = useTypes()
  const { data: views = [] } = useAllViews()
  const hasSettings = useHasSettings()
  const item = {
    'data-slot': 'menu-item',
    className:
      'flex h-8 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-medium [&_svg]:size-4 [&_svg]:text-muted-foreground',
  }
  return (
    <nav aria-label={t('menu.label')} className="flex h-full flex-col gap-1 overflow-y-auto p-3">
      <div className="mb-3 flex items-center gap-2.5 px-2 py-1.5">
        <Mark className="size-6 shrink-0" />
        <span className="truncate font-heading font-medium" title={place}>
          {place}
        </span>
      </div>
      <Link to="/" {...item} activeOptions={{ exact: true }}>
        <HouseIcon />
        {t('menu.home')}
      </Link>
      <Link to="/search" {...item}>
        <SearchIcon />
        {t('menu.search')}
      </Link>
      {types.some(each => each.calendar || each.sending) && (
        <Link to="/calendar" {...item}>
          <CalendarIcon />
          {t('menu.calendar')}
        </Link>
      )}
      {boardsOf(types, views).length > 0 && (
        <Link to="/boards" {...item}>
          <SquareKanbanIcon />
          {t('menu.boards')}
        </Link>
      )}
      {types.map(type => (
        <Link key={type.id} to="/t/$key" params={{ key: type.key }} {...item}>
          <TypeIcon icon={type.icon} color={type.color} className="-mx-0.5 size-5 rounded" />
          <span className="truncate">{type.plural}</span>
        </Link>
      ))}
      {can(access, 'types') && (
        <Link to="/types/new" {...item} className={`${item.className} text-muted-foreground`}>
          <PlusIcon />
          {t('menu.addType')}
        </Link>
      )}
      <hr className="my-2" />
      {can(access, 'people') && (
        <Link to="/members" {...item}>
          <UsersIcon />
          {t('menu.members')}
        </Link>
      )}
      {(can(access, 'people') || can(access, 'settings')) && (
        <Link to="/activity" {...item}>
          <HistoryIcon />
          {t('menu.activity')}
        </Link>
      )}
      {hasSettings && (
        <Link to="/settings" {...item}>
          <SettingsIcon />
          {t('menu.settings')}
        </Link>
      )}
      <div data-slot="menu-foot" className="mt-auto flex flex-col gap-1 border-t pt-3">
        <Link to="/account" {...item} aria-label={`${t('menu.account')}: ${person.name}`}>
          <UserIcon />
          <span className="truncate">{person.name}</span>
        </Link>
        <div className="flex items-center justify-between">
          <button type="button" {...item} onClick={signOut}>
            <LogOutIcon />
            {t('menu.signOut')}
          </button>
          <ThemeMenu />
        </div>
      </div>
    </nav>
  )
}

/** Leads to the screen this one belongs to. */
export const Back = createLink(({ children, className, ...props }: React.ComponentProps<'a'>) => (
  <a
    {...props}
    className={cn('flex max-w-full items-center gap-1.5 self-start text-sm text-link hover:underline', className)}
  >
    <ArrowLeftIcon className="size-4 shrink-0 rtl:rotate-180" />
    <span className="min-w-0 break-words">{children}</span>
  </a>
))

/** The top of a screen, which also names the browser tab. */
export function Page({
  title,
  quiet = false,
  wide = false,
  icon,
  before,
  actions,
  children,
}: {
  title: string
  /** For a screen with a heading of its own, such as the face of an entry. */
  quiet?: boolean
  /** For a screen with a table, which needs all the space there is. */
  wide?: boolean
  icon?: ReactNode
  before?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const { place } = useMe()
  useTitle(title, place)
  const arrive = useContext(Arrival)
  const path = useRouterState({ select: state => state.location.pathname })
  // biome-ignore lint/correctness/useExhaustiveDependencies: not while someone is changing the title
  useEffect(() => arrive(title), [path])
  return (
    <div className={`mx-auto flex w-full flex-col gap-8 ${wide ? 'max-w-7xl' : 'max-w-4xl'}`}>
      <div className="flex flex-col gap-3">
        {before}
        {!quiet && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {icon}
              <h1 data-slot="page-title" className="min-w-0 text-2xl font-semibold tracking-tight break-words">
                {title}
              </h1>
            </div>
            {actions}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

export function NotFound() {
  const { t } = useTranslation()
  return (
    <Page title={t('notFound.title')}>
      <p className="text-muted-foreground">{t('notFound.hint')}</p>
    </Page>
  )
}

/** Instead of a screen that couldn't be loaded, or that has a mistake in it. */
export function Failed() {
  const { t } = useTranslation()
  const body = (
    <div className="flex flex-col items-start gap-4">
      <p className="text-muted-foreground">{t('failed.hint')}</p>
      <Button onClick={() => location.reload()}>{t('failed.reload')}</Button>
    </div>
  )
  // It may be the frame around every screen that failed.
  if (!useMe()) return <Entrance title={t('failed.title')}>{body}</Entrance>
  return <Page title={t('failed.title')}>{body}</Page>
}

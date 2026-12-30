// Every address in the interface, and its screen.

import { createRootRoute, createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import { type Subject, subjects } from '../shared/activity.ts'
import { isShape, type Shape } from '../shared/shape.ts'
import { type From, froms } from './bring/from.ts'
import { isTemplate, type Template } from './builder/templates.ts'
import { moving, ready, shrink } from './list/grow.ts'
import { Account } from './screens/account.tsx'
import type { ActivityAddress } from './screens/activity.tsx'
import { OpenLink } from './screens/link.tsx'
import { Failed, NotFound, Shell } from './screens/shell.tsx'

interface ListAddress {
  /** A saved view, by its ID. */
  view?: string
  /** What was changed about it, or about the usual list. */
  shape?: Shape
  text?: string
  /** The code of a language other than the one its type is first written in. */
  language?: string
}

// The larger screens load when they are needed, so signing in doesn't wait for them.
const Home = lazyRouteComponent(() => import('./screens/home.tsx'), 'Home')
const EntryScreen = lazyRouteComponent(() => import('./screens/entry.tsx'), 'EntryScreen')
const HistoryScreen = lazyRouteComponent(() => import('./screens/history.tsx'), 'HistoryScreen')
const VersionScreen = lazyRouteComponent(() => import('./screens/history.tsx'), 'VersionScreen')
const TypeScreen = lazyRouteComponent(() => import('./screens/type.tsx'), 'TypeScreen')
const TrashScreen = lazyRouteComponent(() => import('./screens/type.tsx'), 'TrashScreen')
const BringScreen = lazyRouteComponent(() => import('./bring/review.tsx'), 'BringScreen')
const SearchScreen = lazyRouteComponent(() => import('./screens/search.tsx'), 'SearchScreen')
const ActivityScreen = lazyRouteComponent(() => import('./screens/activity.tsx'), 'ActivityScreen')
const SettingsScreen = lazyRouteComponent(() => import('./screens/settings.tsx'), 'SettingsScreen')
const NewType = lazyRouteComponent(() => import('./screens/new-type.tsx'), 'NewType')
const EditType = lazyRouteComponent(() => import('./screens/edit-type.tsx'), 'EditType')
const People = lazyRouteComponent(() => import('./screens/people.tsx'), 'People')
const PersonScreen = lazyRouteComponent(() => import('./screens/person.tsx'), 'PersonScreen')
const CalendarScreen = lazyRouteComponent(() => import('./calendar/screen.tsx'), 'CalendarScreen')
const BoardsScreen = lazyRouteComponent(() => import('./board/page.tsx'), 'BoardsScreen')

const root = createRootRoute()
const inside = createRoute({ getParentRoute: () => root, id: 'inside', component: Shell })

const join = createRoute({ getParentRoute: () => root, path: '/join', component: OpenLink })
const newPassword = createRoute({ getParentRoute: () => root, path: '/new-password', component: OpenLink })
const home = createRoute({ getParentRoute: () => inside, path: '/', component: Home })
const people = createRoute({ getParentRoute: () => inside, path: '/members', component: People })
const person = createRoute({ getParentRoute: () => inside, path: '/members/$id', component: PersonScreen })
const account = createRoute({ getParentRoute: () => inside, path: '/account', component: Account })
const activity = createRoute({
  getParentRoute: () => inside,
  path: '/activity',
  component: ActivityScreen,
  validateSearch: ({ about, by }: Record<string, unknown>): ActivityAddress => ({
    ...(subjects.includes(about as Subject) ? { about: about as Subject } : {}),
    ...(typeof by === 'string' ? { by } : {}),
  }),
})
const settings = createRoute({ getParentRoute: () => inside, path: '/settings', component: SettingsScreen })
const calendar = createRoute({
  getParentRoute: () => inside,
  path: '/calendar',
  component: CalendarScreen,
  validateSearch: ({ month }: { month?: unknown }): { month?: string } =>
    typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? { month } : {},
})
const boards = createRoute({
  getParentRoute: () => inside,
  path: '/boards',
  component: BoardsScreen,
  // The board that shows. The first one without it.
  validateSearch: ({ board }: { board?: unknown }): { board?: string } =>
    typeof board === 'string' && board ? { board } : {},
})
const newType = createRoute({
  getParentRoute: () => inside,
  path: '/types/new',
  component: NewType,
  // Choosing a starting point has its own address, so the back button returns to the choice.
  validateSearch: ({ from }: { from?: unknown }): { from?: Template } => (isTemplate(from) ? { from } : {}),
})
const editType = createRoute({ getParentRoute: () => inside, path: '/types/$id', component: EditType })
const type = createRoute({
  getParentRoute: () => inside,
  path: '/t/$key',
  component: TypeScreen,
  // In the address, so that the back button and a copied link bring back the same list.
  validateSearch: ({ view, shape, text, language }: Record<string, unknown>): ListAddress => ({
    ...(typeof view === 'string' ? { view } : {}),
    ...(isShape(shape) ? { shape } : {}),
    ...(text === undefined ? {} : { text: String(text) }),
    ...(typeof language === 'string' ? { language } : {}),
  }),
})
// What bringing files in would do. The server keeps them for an hour, so the address can be opened again.
const bring = createRoute({
  getParentRoute: () => inside,
  path: '/bring/$id',
  component: BringScreen,
  // The key of the type whose list they came to, or where they were chosen without one, and what they are called.
  validateSearch: ({ type, name, from }: Record<string, unknown>): { type?: string; name?: string; from?: From } => ({
    ...(typeof type === 'string' ? { type } : {}),
    ...(froms.includes(from as From) ? { from: from as From } : {}),
    ...(name === undefined ? {} : { name: String(name) }),
  }),
})
const search = createRoute({
  getParentRoute: () => inside,
  path: '/search',
  component: SearchScreen,
  validateSearch: ({ text }: { text?: unknown }): { text?: string } =>
    text === undefined ? {} : { text: String(text) },
})
const trash = createRoute({ getParentRoute: () => inside, path: '/t/$key/trash', component: TrashScreen })
function inLanguage({ language }: Record<string, unknown>): { language?: string } {
  return typeof language === 'string' && language ? { language } : {}
}
const entry = createRoute({
  getParentRoute: () => inside,
  path: '/entries/$id',
  component: EntryScreen,
  // The entry is there before its page shows, so that a row can grow into it. Pointing at a link fetches only the
  // screen, so the entry is fetched again when someone goes there.
  loaderDeps: ({ search: { language } }) => ({ language }),
  // A new entry that was just saved stays the page it was, with what is typed in it meanwhile, so it isn't fetched.
  loader: ({ params: { id }, deps: { language }, preload, location }) =>
    location.state.added === id ? undefined : ready(id, language, preload),
  preloadStaleTime: 0,
  // Nothing is kept of a page that was left, so that coming back, such as from another language, waits for the entry
  // as it is now rather than showing the copy that was there.
  gcTime: 0,
  // For a new one: the key of its type. For another language than the first: its code.
  validateSearch: ({ type, language }: Record<string, unknown>): { type?: string; language?: string } => ({
    ...(typeof type === 'string' ? { type } : {}),
    ...inLanguage({ language }),
  }),
})
const history = createRoute({
  getParentRoute: () => inside,
  path: '/entries/$id/history',
  component: HistoryScreen,
  validateSearch: inLanguage,
})
const version = createRoute({
  getParentRoute: () => inside,
  path: '/entries/$id/history/$version',
  component: VersionScreen,
  validateSearch: inLanguage,
})
const anythingElse = createRoute({ getParentRoute: () => inside, path: '$', component: NotFound })

const always = [
  join,
  newPassword,
  inside.addChildren([
    home,
    people,
    person,
    account,
    settings,
    calendar,
    boards,
    activity,
    newType,
    editType,
    type,
    trash,
    bring,
    search,
    entry,
    history,
    version,
    anythingElse,
  ]),
] as const

/** Every part of the interface on one page. Left out of the built app. */
const parts = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => root,
        path: '/parts',
        component: lazyRouteComponent(() => import('./screens/parts.tsx')),
      }),
    ]
  : []

export const router = createRouter({
  routeTree: root.addChildren([...always, ...parts]),
  scrollRestoration: true,
  // Pointing at a link already fetches the screen behind it.
  defaultPreload: 'intent',
  defaultErrorComponent: Failed,
  defaultViewTransition: moving,
})
router.subscribe('onResolved', shrink)

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
declare module '@tanstack/history' {
  interface HistoryState {
    /** The entry that a new one's page became when it was first saved. */
    added?: string
  }
}

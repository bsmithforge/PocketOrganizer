// Talks to the server. Every failure arrives in the same form, whatever caused it.

import { MutationCache, QueryCache, QueryClient, useQuery } from '@tanstack/react-query'
import { type Problem, Refused } from '../shared/errors.ts'
import type { FileInfo } from '../shared/files.ts'
import type { List, Session } from '../shared/people.ts'
import type { EntryType } from '../shared/types.ts'
import type { View } from '../shared/views.ts'
import { hasUnsaved } from './unsaved.ts'

export async function ask<T>(path: string, options?: RequestInit): Promise<T> {
  const answer = await fetch(`/api/v1${path}`, options)
  const body = (await answer.json().catch(() => undefined)) as { errors?: [Problem] } | undefined
  if (answer.ok) {
    // Entries and logs say what the files in them are, so that nobody has to ask for each one.
    const { files } = (body ?? {}) as { files?: FileInfo[] }
    if (files) rememberFiles(files)
    return body as T
  }
  throw new Refused(
    ...(body?.errors ?? [{ code: 'unexpected', message: `The server answered with ${answer.status}.` }]),
  )
}

export const send = <T = void>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: object,
  signal: AbortSignal | null = null,
) => ask<T>(path, { method, signal, ...(body ? { body: JSON.stringify(body) } : {}) })

export const isAbout = (error: unknown, code: Problem['code']) =>
  error instanceof Refused && error.problems.some(each => each.code === code)

/** Signed out somewhere else, or removed. Asking again who this is brings up the right screen. */
const checkSession = (error: unknown) => {
  if (isAbout(error, 'not_signed_in')) refreshSession().catch(() => {})
}

/** For requests that aren't a query or a mutation. Fails as before. */
export const onRefused = (error: unknown): never => {
  checkSession(error)
  throw error
}

export const queries = new QueryClient({
  queryCache: new QueryCache({ onError: checkSession }),
  mutationCache: new MutationCache({ onError: checkSession }),
  defaultOptions: {
    // Always tries, because the server can be on this computer or this network, without any internet.
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      // Trying again helps when the server is away, but not when it has said no.
      retry: (count, error) => count < 2 && (!(error instanceof Refused) || isAbout(error, 'unexpected')),
    },
  },
})

export function rememberFiles(files: FileInfo[]) {
  for (const each of files) queries.setQueryData(['file', each.id], each)
}

/** A file as it was last loaded, for code that runs outside a screen. */
export const findFile = (id: string) => queries.getQueryData<FileInfo>(['file', id])

/** Tells whatever shows a file that it was deleted. */
export const onFileDeleted = (heard: (id: string) => void) => {
  const listen = (event: Event) => heard((event as CustomEvent<string>).detail)
  window.addEventListener('file-deleted', listen)
  return () => window.removeEventListener('file-deleted', listen)
}
export const sayFileDeleted = (id: string) => window.dispatchEvent(new CustomEvent('file-deleted', { detail: id }))

/** Tells the page of an entry that a list or a board saved it, such as with Undo after that page was opened. */
export const onEntrySaved = (heard: (id: string) => void) => {
  const listen = (event: Event) => heard((event as CustomEvent<string>).detail)
  window.addEventListener('entry-saved', listen)
  return () => window.removeEventListener('entry-saved', listen)
}
export const sayEntrySaved = (id: string) => window.dispatchEvent(new CustomEvent('entry-saved', { detail: id }))

/** What is known about a file. It is gone when someone deleted it, or when this person can't open it. */
export function useFile(id: string) {
  const { data, error } = useQuery({
    queryKey: ['file', id],
    queryFn: () => ask<FileInfo>(`/files/${id}`),
    staleTime: 5 * 60_000,
  })
  const isGone = isAbout(error, 'not_found')
  return { file: isGone ? undefined : data, isGone }
}

export const useSession = () =>
  useQuery({
    queryKey: ['session'],
    queryFn: () => ask<Session>('/session'),
    // The screen that says the server is away shows the logo, which asks for this too. Trying again
    // then would take that screen away, and bring it back, for ever.
    retryOnMount: false,
  })

/** Every type this person can see, by name. */
export const useTypes = () =>
  useQuery({
    queryKey: ['types'],
    queryFn: () => ask<List<EntryType>>('/types'),
    select: ({ items }) => items.toSorted((a, b) => a.plural.localeCompare(b.plural, undefined, { numeric: true })),
  })

/** The views of every type at once, because a home screen often has several, and the menu needs to know of boards. */
export const useAllViews = () =>
  useQuery({ queryKey: ['views'], queryFn: () => ask<List<View>>('/views'), select: ({ items }) => items })

/** A type as it was last loaded, for code that runs outside a screen. */
export const findType = (id: string) =>
  queries.getQueryData<List<EntryType>>(['types'])?.items.find(each => each.id === id)

/** After someone changed types, which can also change what they may do with them. */
export async function refreshAccess() {
  const session = ask<Session>('/session').then(session => queries.setQueryData(['session'], session))
  await Promise.all([session, queries.invalidateQueries({ queryKey: ['types'] })])
}

const personIn = (session?: Session) => (session?.state === 'signed_in' ? session.person.id : undefined)
/** Whose data was loaded. */
let loadedFor: string | undefined

/**
 * Finds out again who is signed in, and forgets everything the person before could see. Someone
 * who still has unsaved work can sign in again and go on.
 */
export async function refreshSession() {
  loadedFor = personIn(queries.getQueryData<Session>(['session'])) ?? loadedFor
  const session = await ask<Session>('/session')
  const now = personIn(session)
  const others = { predicate: (each: { queryKey: readonly unknown[] }) => each.queryKey[0] !== 'session' }
  if (now ? now !== loadedFor : !hasUnsaved()) queries.removeQueries(others)
  else if (now) queries.invalidateQueries(others)
  queries.setQueryData(['session'], session)
  return session
}

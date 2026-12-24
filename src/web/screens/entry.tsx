// One entry: adding it, changing it, or only looking at it, on the same page.

import { useQuery } from '@tanstack/react-query'
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry, Linked } from '../../shared/entries.ts'
import { Refused } from '../../shared/errors.ts'
import { startValue } from '../../shared/fields/start.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, findType, isAbout, onEntrySaved, onFileDeleted, onRefused, queries, send, useTypes } from '../api.ts'
import { current, draftFrom, type ExtraPart, extrasOf, newId, type Parts, partsOf } from '../entry/draft.ts'
import { withEnd } from '../entry/ends.ts'
import type { FormState } from '../entry/fields.tsx'
import { focusBack } from '../entry/line.tsx'
import { EntryPage } from '../entry/page.tsx'
import { createSaver, isSaved, type Server } from '../entry/saver.ts'
import { refreshLists } from '../entry/trash.tsx'
import { refreshLog } from '../log/log.tsx'
import type { Saying } from '../log/say.tsx'
import { askFirst } from '../parts/ask.tsx'
import { ProblemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { inSentence } from '../text/format.ts'
import { useUnsaved } from '../unsaved.ts'
import { NotFound, useMe } from './shell.tsx'

/** "new" instead of an ID is for one that isn't saved yet. */
export function EntryScreen() {
  const { id } = useParams({ from: '/inside/entries/$id' })
  const { type: key, language } = useSearch({ from: '/inside/entries/$id' })
  const navigate = useNavigate()
  const { data: types, error: noTypes } = useTypes()

  // A new entry gets its own address once it is saved. Its page stays, so nobody loses their place in it.
  // Each language has a page of its own.
  const address = id === 'new' ? `new ${key}` : language ? `${id} ${language}` : id
  const form = useRef<{ address: string; number: number; made?: string; type?: EntryType; open?: true }>({
    address,
    number: 0,
  })
  if (form.current.address !== address) form.current = { address, number: form.current.number + 1 }
  const { number, made } = form.current
  const isHere = id === 'new' || made === id

  const { data, error } = useQuery({
    queryKey: ['entry', id, language],
    queryFn: () => ask<Entry>(entryAt(id, language)),
    enabled: !isHere,
    gcTime: 0,
    // Opening the page fetched it a moment ago already.
    staleTime: 1000,
    // While someone writes, only what they write in looks for changes, because it can merge them.
    refetchOnWindowFocus: () => !form.current.open,
    refetchOnReconnect: () => !form.current.open,
  })
  const entry = isHere ? undefined : data
  const typeId = form.current.type?.id ?? entry?.type
  const found = types?.find(each => (typeId ? each.id === typeId : isHere && each.key === key))
  const canWrite = found?.level === 'edit' && (isHere || (entry && !entry.trashed))
  // Someone who loses access while writing keeps the page, so that they can still copy their text.
  if (canWrite) form.current = { ...form.current, type: found, open: true }
  const { open, type = found } = form.current

  // A language that was removed, or a type that is written in one language now.
  if (language && isAbout(error, 'invalid_value'))
    return <Navigate to="/entries/$id" params={{ id }} search={{}} replace />
  if ((noTypes && !type) || (error && !entry && !open))
    return isAbout(error, 'not_found') ? <NotFound /> : <ProblemText error={noTypes ?? error} />
  if (!types || (!isHere && !entry)) return null
  if (!type || (isHere && !open)) return <NotFound />
  if (entry && !open) return <Looking key={number} type={type} entry={entry} />
  return (
    <Writing
      key={number}
      type={type}
      entry={entry}
      language={language}
      onAdded={({ id }) => {
        form.current = { ...form.current, address: id, made: id }
        navigate({
          to: '/entries/$id',
          params: { id },
          search: {},
          replace: true,
          ignoreBlocker: true,
          state: { added: id },
        })
      }}
    />
  )
}

const longestWait = 30_000

/** After a change to the fields of a type, the entry comes with names that aren't known here yet. */
async function withFields(entry: Entry) {
  const known = findType(entry.type)?.fields ?? []
  const isKnown = (key: string, running: boolean) => known.some(each => each.key === key && (!running || each.running))
  if (
    !Object.keys(entry.values).every(key => isKnown(key, false)) ||
    !Object.keys(entry.last).every(key => isKnown(key, true))
  )
    await queries.refetchQueries({ queryKey: ['types'] })
  return entry
}

/** Which part of the story is shown, and a way to go there for one field. */
function useLog() {
  const [only, setOnly] = useState('')
  const place = useRef<HTMLElement>(null)
  const show = (field: string) => {
    setOnly(field)
    requestAnimationFrame(() => {
      place.current?.scrollIntoView({ block: 'start' })
      place.current?.querySelector<HTMLElement>(`[data-only="${CSS.escape(field)}"]`)?.focus({ preventScroll: true })
    })
  }
  return { log: { only, onOnly: setOnly, place }, show }
}

/** Without a language, the one the type is written in first. */
const entryAt = (id: string, language: string | undefined) =>
  `/entries/${id}${language ? `?language=${encodeURIComponent(language)}` : ''}`

/** A new entry is always written in the first language. */
const serverFor = (type: string, language: string | undefined): Server => {
  const signal = () => AbortSignal.timeout(longestWait)
  const request = (work: Promise<Entry>) => work.then(withFields).catch(onRefused)
  return {
    add: body => request(send('POST', '/entries', { type, ...body }, signal())),
    change: (id, body) => request(send('PATCH', entryAt(id, language), body, signal())),
    read: id => request(ask(entryAt(id, language), { signal: signal() })),
  }
}

/** Adds an entry to link to, with only its name. */
async function addLinked(type: EntryType, name: string): Promise<Linked> {
  const title = type.fields.find(each => each.title)!
  const made = await send<Entry>('POST', '/entries', {
    type: type.id,
    values: { [title.key]: name },
    extra: [],
    once: newId(),
  })
  void refreshLists()
  return { id: made.id, type: made.type, title: made.title, trashed: false }
}

function Writing({
  type,
  entry,
  language,
  onAdded,
}: {
  type: EntryType
  entry: Entry | undefined
  language: string | undefined
  onAdded: (entry: Entry) => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  const fields = type.fields.filter(each => !each.hidden)
  const title = fields.find(each => each.title)!
  const [saver] = useState(() => {
    const start: Parts = Object.fromEntries(fields.map(each => [each.id, startValue(each, me.timeZone)]))
    let isNew = !entry
    return createSaver({
      entry,
      start,
      title: title.id,
      server: serverFor(type.id, language),
      partsOf: entry => partsOf(entry, findType(type.id)?.fields ?? fields),
      onSaved: saved => {
        void queries.invalidateQueries({ queryKey: ['log'] })
        void queries.invalidateQueries({ queryKey: ['releases', saved.id] })
        refreshLists()
        if (!isNew) return
        isNew = false
        onAdded(saved)
        refreshLists()
      },
    })
  })
  const state = useSyncExternalStore(saver.subscribe, saver.state)
  const { draft } = state
  const { log, show } = useLog()
  // Names of what was picked here, until the server sends them along.
  const [picked, setPicked] = useState<Linked[]>([])

  // A new entry without a name can't be saved. If nothing was written, it is simply gone.
  useUnsaved(!isSaved(state), async () => {
    if (await saver.finish()) return true
    const isNameless = !saver.state().entry
    const leave = await askFirst(
      isNameless
        ? { title: t('page.leaveNew'), text: t('page.leaveNewHint'), stay: t('page.nameIt'), leave: t('page.lose') }
        : { title: t('page.leaveUnsaved'), text: t('entry.leave'), stay: t('page.stay'), leave: t('page.lose') },
    )
    if (!leave && isNameless) focusBack('name')
    return leave
  })
  useEffect(() => {
    const refresh = () => saver.refresh()
    const save = () => saver.save()
    // On a phone, a page that was put aside may never come back.
    const hide = () => document.hidden && saver.save()
    window.addEventListener('focus', refresh)
    const stopListening = onFileDeleted(refresh)
    // The notice of a move on a board stays on this page, and its Undo changes this entry.
    const stopHearing = onEntrySaved(id => id === saver.state().entry?.id && refresh())
    window.addEventListener('online', save)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('focus', refresh)
      stopListening()
      stopHearing()
      window.removeEventListener('online', save)
      document.removeEventListener('visibilitychange', hide)
      saver.stop()
    }
  }, [saver])
  // biome-ignore lint/correctness/useExhaustiveDependencies: someone who had to sign in again can go on saving
  useEffect(() => {
    saver.save()
  }, [me, saver])

  // Someone changed the type, such as by turning one of its fields into a running one.
  const knownMarker = useRef(type.marker)
  useEffect(() => {
    if (knownMarker.current !== type.marker) saver.refresh()
    knownMarker.current = type.marker
  }, [type.marker, saver])

  async function add({ field, ...said }: Saying & { field?: string }, once: string) {
    // If a normal field became a running one while it was being filled, its remaining value
    // belongs in the story, not in the entry being saved.
    if (field && fields.some(each => each.id === field && each.running)) saver.decide(field, 'theirs')
    if (!(await saver.finish())) throw new Refused({ code: 'not_ready', message: '' })
    const { entry, doing } = saver.state()
    if (!entry && doing === 'retrying') throw new Refused({ code: 'not_ready', message: '' })
    if (!entry) throw new Refused({ code: 'required', field: 'entry', message: '' })
    const isReady = !field || fields.some(each => each.id === field) || entry.extra.some(each => each.id === field)
    if (!isReady) throw new Refused({ code: 'required', field: 'name', message: '' })
    const body = { ...said, ...(field ? { field } : {}), once }
    await send('POST', `/entries/${entry.id}/log`, body, AbortSignal.timeout(longestWait))
    await Promise.all([saver.refresh(), refreshLog()])
  }

  /** A new entry to link to is kept at once, as everything on the page is. Undo puts it in the trash and unlinks it. */
  async function create(add: EntryType, name: string) {
    const made = await addLinked(add, name)
    const without = (value: unknown) =>
      Array.isArray(value) && value.includes(made.id) ? value.filter(each => each !== made.id) : undefined
    notify({
      text: t('entry.addedTo', { name, type: inSentence(add.plural, add.language) }),
      undo: async () => {
        const { draft } = saver.state()
        for (const field of fields) {
          const value = without(current(draft, field.id))
          if (field.kind === 'link' && value) saver.change(field.id, value)
        }
        for (const [part, extra] of extrasOf(draft)) {
          const value = without(extra?.value)
          if (extra?.kind === 'link' && value) saver.change(part, { ...extra, value })
        }
        await send('DELETE', `/entries/${made.id}`)
        refreshLists()
      },
    })
    return made
  }

  const form: FormState = {
    draft,
    onChange: withEnd(type, part => current(saver.state().draft, part), saver.change),
    onHold: saver.hold,
    onSave: () => void saver.save(),
    onDecide: saver.decide,
    linked: [...(state.entry?.linked ?? []), ...picked],
    onPicked: each => setPicked(all => [...all, each]),
    onCreate: create,
    self: state.entry?.id,
    newest(id) {
      const field = fields.find(each => each.id === id)
      if (field)
        return state.entry
          ? { value: state.entry.values[field.key], last: state.entry.last[field.key] }
          : { value: draft.base[id] }
      const extra = state.entry?.extra.find(each => each.id === id)
      const part = current(draft, `extra.${id}`) as ExtraPart | undefined
      // Until it was saved as a running field, its value is still in the form.
      return { value: (extra?.running ? extra : part)?.value, last: extra?.last }
    },
    onAdd: add,
    ...(state.entry ? { onShowLog: show } : {}),
  }
  return (
    <EntryPage
      type={type}
      language={language}
      entry={state.entry}
      form={form}
      canWrite
      saving={{ state, saver }}
      log={log}
      onChanged={saver.refresh}
    />
  )
}

/** For those who can only look, and for what is in the trash. */
function Looking({ type, entry }: { type: EntryType; entry: Entry }) {
  const language = entry.language === type.language ? undefined : entry.language
  const { log, show } = useLog()
  const form: FormState = {
    draft: draftFrom(partsOf(entry, type.fields)),
    onChange: () => {},
    onDecide: () => {},
    linked: entry.linked,
    onPicked: () => {},
    self: entry.id,
    newest(id) {
      const field = type.fields.find(each => each.id === id)
      if (field) return { value: entry.values[field.key], last: entry.last[field.key] }
      const extra = entry.extra.find(each => each.id === id)
      return { value: extra?.value, last: extra?.last }
    },
    onAdd: async () => {},
    onShowLog: show,
  }
  return (
    <EntryPage
      type={type}
      language={language}
      entry={entry}
      form={form}
      canWrite={false}
      log={log}
      onChanged={() => queries.invalidateQueries({ queryKey: ['entry', entry.id] })}
    />
  )
}

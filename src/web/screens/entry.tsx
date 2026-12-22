// One entry: writing it, or only reading it.

import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { lazy, type ReactNode, Suspense, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Entry, LinkBack, Linked } from '../../shared/entries.ts'
import { Refused } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { startValue } from '../../shared/fields/start.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, findType, isAbout, onFileDeleted, onRefused, queries, send, useTypes } from '../api.ts'
import { current, type ExtraPart, newId, type Parts, partsOf, unsaved } from '../entry/draft.ts'
import { CopyNote, Duplicate } from '../entry/duplicate.tsx'
import { EntryField, Extras, type FormState } from '../entry/fields.tsx'
import { fieldIn, LanguageTabs, useEntryIn } from '../entry/languages.tsx'
import { Others } from '../entry/others.tsx'
import { createSaver, isSaved, type Server, type State } from '../entry/saver.ts'
import { Delete, DeleteForGood, daysLeft, Restore, refreshLists } from '../entry/trash.tsx'
import { LinkedName, Value } from '../entry/value.tsx'
import { Log, refreshLog } from '../log/log.tsx'
import { Since } from '../log/running.tsx'
import type { Saying } from '../log/say.tsx'
import { Button } from '../parts/button.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { panel } from '../parts/panel.tsx'
import { formatTime } from '../text/format.ts'
import { useUnsaved } from '../unsaved.ts'
import { Back, NotFound, Page, useMe } from './shell.tsx'

/** "new" instead of an ID is for one that isn't saved yet. */
export function EntryScreen() {
  const { id } = useParams({ from: '/inside/entries/$id' })
  const { type: key, language } = useSearch({ from: '/inside/entries/$id' })
  const navigate = useNavigate()
  const { data: types, error: noTypes } = useTypes()

  // A new entry gets its own address once it is saved. Its form stays, so nobody loses their place in it.
  // Each language has a form of its own.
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
    // While someone writes, only what they write in looks for changes, because it can merge them.
    refetchOnWindowFocus: () => !form.current.open,
    refetchOnReconnect: () => !form.current.open,
  })
  const entry = isHere ? undefined : data
  const typeId = form.current.type?.id ?? entry?.type
  const found = types?.find(each => (typeId ? each.id === typeId : isHere && each.key === key))
  const canWrite = found?.level === 'edit' && (isHere || (entry && !entry.trashed))
  // Someone who loses access while writing keeps the form, so that they can still copy their text.
  if (canWrite) form.current = { ...form.current, type: found, open: true }
  const { open, type = found } = form.current

  // A language that was removed, or a type that is written in one language now.
  if (language && isAbout(error, 'invalid_value'))
    return <Navigate to="/entries/$id" params={{ id }} search={{}} replace />
  if ((noTypes && !type) || (error && !entry && !open))
    return isAbout(error, 'not_found') ? <NotFound /> : <ProblemText error={noTypes ?? error} />
  if (!types || (!isHere && !entry)) return null
  if (!type || (isHere && !open)) return <NotFound />
  if (entry && !open) return <Reading key={number} type={type} entry={entry} />
  return (
    <Writing
      key={number}
      type={type}
      entry={entry}
      language={language}
      onAdded={({ id }) => {
        form.current = { ...form.current, address: id, made: id }
        navigate({ to: '/entries/$id', params: { id }, search: {}, replace: true, ignoreBlocker: true })
      }}
    />
  )
}

const longestWait = 30_000
// Only for those who write in more than one language.
const SourceBar = lazy(() => import('../entry/beside.tsx'))
const Beside = lazy(() => import('../entry/beside.tsx').then(module => ({ default: module.Beside })))
const SendGrid = lazy(() => import('../sending/grid.tsx'))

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

/** Which part of the log is shown, and a way to go there for one field. */
function useLog() {
  const [only, setOnly] = useState('')
  const place = useRef<HTMLElement>(null)
  const show = (field: string) => {
    setOnly(field)
    requestAnimationFrame(() => {
      place.current?.scrollIntoView({ block: 'start' })
      place.current?.querySelector('select')?.focus({ preventScroll: true })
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
  const navigate = useNavigate()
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

  useUnsaved(!isSaved(state), async () => (await saver.finish()) || confirm(t('entry.leave')))
  useEffect(() => {
    const refresh = () => saver.refresh()
    const save = () => saver.save()
    // On a phone, a page that was put aside may never come back.
    const hide = () => document.hidden && saver.save()
    window.addEventListener('focus', refresh)
    const stopListening = onFileDeleted(refresh)
    window.addEventListener('online', save)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('focus', refresh)
      stopListening()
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
    // belongs in the log, not in the entry being saved.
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

  const form: FormState = {
    draft,
    onChange: saver.change,
    onHold: saver.hold,
    onDecide: saver.decide,
    linked: [...(state.entry?.linked ?? []), ...picked],
    onPicked: each => setPicked(all => [...all, each]),
    onCreate: async (linkedType, name) => {
      const title = linkedType.fields.find(each => each.title)!
      const made = await send<Entry>('POST', '/entries', {
        type: linkedType.id,
        values: { [title.key]: name },
        extra: [],
        once: newId(),
      })
      await refreshLists()
      return { id: made.id, type: made.type, title: made.title, trashed: false }
    },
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
  // Another language has the first one's title until it gets its own.
  const name = String(current(draft, title.id) ?? '') || (state.entry?.title ?? '')
  const isFirst = !language || language === type.language
  const [from, setFrom] = useState(type.language)
  const inFirst = useEntryIn(state.entry?.id, type, type.language, !isFirst)
  const fieldOf = (field: (typeof fields)[number]) => {
    const one = (
      <EntryField
        key={field.id}
        field={isFirst ? field : fieldIn(field, language)}
        form={form}
        autoFocus={field.title && !entry}
        isShared={!isFirst && !field.perLanguage}
      />
    )
    if (isFirst || !field.perLanguage || field.running || !state.entry) return one
    return (
      <Suspense key={field.id} fallback={one}>
        <Beside entry={state.entry.id} type={type} field={field} from={from}>
          {one}
        </Beside>
      </Suspense>
    )
  }
  return (
    <Page
      quiet
      wide={!isFirst}
      title={name || (state.entry ? t('entry.untitled') : t('entry.new', { name: type.name }))}
      before={
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Back to="/t/$key" params={{ key: type.key }} className="self-center">
            {type.plural}
          </Back>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {state.entry && <Others entry={state.entry} language={language} onChanged={saver.refresh} />}
            <Progress state={state} />
            {state.entry && (
              <Duplicate entry={{ id: state.entry.id, title: name }} language={language} before={saver.finish} />
            )}
            {state.entry && (
              <Delete
                entry={{ id: state.entry.id, title: name }}
                before={saver.finish}
                onDone={async () => {
                  await navigate({ to: '/t/$key', params: { key: type.key }, ignoreBlocker: true })
                  await refreshLists()
                }}
              />
            )}
          </div>
        </div>
      }
    >
      <CopyNote />
      <form
        noValidate
        className="flex flex-col gap-8"
        onSubmit={event => {
          event.preventDefault()
          saver.save()
        }}
      >
        {type.guidance && (
          <details {...panel('box', 'py-3 text-sm')}>
            <summary className="cursor-pointer font-medium">{t('entry.guidance')}</summary>
            <p className="mt-2 max-w-prose whitespace-pre-wrap text-muted-foreground">
              {translated(type, 'guidance', language)}
            </p>
          </details>
        )}
        {state.entry && (
          <LanguageTabs id={state.entry.id} type={type} to="/entries/$id" translated={state.entry.translated} />
        )}
        {state.entry && !isFirst && (
          <Suspense>
            <SourceBar
              entry={state.entry}
              type={type}
              language={language!}
              from={from}
              onFrom={setFrom}
              saver={saver}
            />
          </Suspense>
        )}
        <div className="flex flex-col gap-6">{fields.map(fieldOf)}</div>
        <Leftovers state={state} type={type} />
        <Extras
          form={form}
          type={type}
          saved={state.entry?.extra ?? []}
          first={isFirst ? undefined : { language: type.language, extra: inFirst?.extra }}
        />
        {state.entry && (
          <>
            {type.sending && (
              <Suspense>
                <SendGrid type={type} entry={state.entry} before={saver.finish} />
              </Suspense>
            )}
            <Log type={type} entry={state.entry} form={form} onChanged={saver.refresh} {...log} />
            <LinkedFrom id={state.entry.id} />
            <Details entry={state.entry} language={language}>
              <KeyField form={form} />
            </Details>
          </>
        )}
        <Trouble state={state} title={title.id} onRetry={saver.save} />
      </form>
    </Page>
  )
}

/** Quiet while everything goes well. */
function Progress({ state }: { state: State }) {
  const { t } = useTranslation()
  const text = state.doing === 'saving' ? t('entry.saving') : state.entry && isSaved(state) && t('saved')
  return text && <span>{text}</span>
}

/** Whatever keeps something from being saved, always in view. */
function Trouble({ state, title, onRetry }: { state: State; title: string; onRetry: () => void }) {
  const { t } = useTranslation()
  const { draft, entry, doing, error } = state
  if (!Object.keys(unsaved(draft)).length && !draft.asides.length && !error) return null
  const text = error ? (
    <ProblemText error={error} />
  ) : doing === 'retrying' ? (
    t('entry.retrying')
  ) : Object.keys(draft.clashes).length ? (
    t('entry.decide')
  ) : Object.keys(draft.refused).length ? (
    t('entry.refused')
  ) : !entry && isEmpty(String(current(draft, title) ?? '').trim()) ? (
    t('entry.needsTitle')
  ) : undefined
  if (!text) return null
  return (
    <div role="status" {...panel('bar', 'justify-between gap-3 text-sm')}>
      {text}
      {doing === 'retrying' && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('tryAgain')}
        </Button>
      )}
    </div>
  )
}

/** Text in a field that was taken out of the type meanwhile. It can't be saved, but can still be copied. */
function Leftovers({ state: { draft }, type }: { state: State; type: EntryType }) {
  const { t } = useTranslation()
  const left = Object.entries(draft.refused).filter(([, { problem }]) => problem.code === 'unknown_name')
  // The type isn't what it was when this screen opened.
  const isOld = Object.values(draft.refused).some(({ problem: { code } }) =>
    ['unknown_name', 'is_running'].includes(code),
  )
  useEffect(() => {
    if (isOld) queries.invalidateQueries({ queryKey: ['types'] })
  }, [isOld])
  return left.map(([part, { value }]) => {
    const field = type.fields.find(each => each.id === part)
    return (
      <div key={part} role="alert" data-invalid {...panel('row', 'flex flex-col gap-2 border-destructive/40 text-sm')}>
        <p className="font-medium">{t('entry.fieldGone')}</p>
        {field ? <Value field={field} value={value} /> : <p className="whitespace-pre-wrap">{String(value)}</p>}
      </div>
    )
  })
}

function LinkedFrom({ id }: { id: string }) {
  const { t } = useTranslation()
  const list = useList<LinkBack>('linked', `/entries/${id}/linked-from`)
  if (!list.items?.length) return null
  return (
    <section className="flex flex-col gap-3 border-t pt-6">
      <h2 className="font-medium">{t('entry.linkedFrom')}</h2>
      <ul {...panel('list')}>
        {list.items.map(each => (
          <li key={each.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <LinkedName id={each.id} linked={[each]} />
            <span className="shrink-0 text-muted-foreground">{each.fields.join(', ')}</span>
          </li>
        ))}
      </ul>
      <ShowMore list={list} />
    </section>
  )
}

function Details({
  entry: { id, added, changed },
  language,
  children,
}: {
  entry: Entry
  language?: string | undefined
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const [more, setMore] = useState(false)
  return (
    <section className="flex flex-col items-start gap-3 border-t pt-6 text-sm text-muted-foreground">
      <p>
        {t('entry.added', { name: added.by.name, time: formatTime(added.at) })}
        {changed.at !== added.at && (
          <>
            <br />
            {t('entry.changed', { name: changed.by.name, time: formatTime(changed.at) })}
          </>
        )}
        <br />
        <Link
          to="/entries/$id/history"
          params={{ id }}
          search={language ? { language } : {}}
          className="text-link hover:underline"
        >
          {t('history.open')}
        </Link>
      </p>
      {children &&
        (more ? (
          children
        ) : (
          <Button variant="link" size="sm" className="px-0" onClick={() => setMore(true)}>
            {t('entry.more')}
          </Button>
        ))}
    </section>
  )
}

function KeyField({ form: { draft, onChange } }: { form: FormState }) {
  const { t } = useTranslation()
  const id = useId()
  const refused = draft.refused.key
  return (
    <Row data-part="key" className="text-foreground">
      <FieldLabel htmlFor={id}>{t('entry.key')}</FieldLabel>
      <Input
        id={id}
        className="max-w-sm font-mono"
        maxLength={60}
        autoCapitalize="none"
        spellCheck={false}
        value={String(current(draft, 'key') ?? '')}
        onChange={({ target }) => onChange('key', target.value)}
        aria-invalid={refused ? true : undefined}
        aria-describedby={`${id}-hint${refused ? ` ${id}-problem` : ''}`}
      />
      {refused && (
        <FieldError id={`${id}-problem`}>{problemText(t, { ...refused.problem, field: 'entry_key' })}</FieldError>
      )}
      <FieldDescription id={`${id}-hint`}>{t('entry.keyHint')}</FieldDescription>
    </Row>
  )
}

/** For those who can only look, and for what is in the trash. */
function Reading({ type, entry }: { type: EntryType; entry: Entry }) {
  const language = entry.language === type.language ? undefined : entry.language
  const { t } = useTranslation()
  const { access } = useMe()
  const navigate = useNavigate()
  const { title, trashed, values, linked, extra, last } = entry
  const { log, show } = useLog()
  const filled = [
    ...type.fields
      .filter(each => !each.hidden && !each.title)
      .map(each => ({ ...fieldIn(each, language), value: values[each.key], last: last[each.key] })),
    ...extra,
  ].filter(each => !isEmpty(each.value))
  return (
    <Page
      title={title || t('entry.untitled')}
      before={
        trashed ? (
          <Back to="/t/$key/trash" params={{ key: type.key }}>
            {t('trash.title', { name: type.plural })}
          </Back>
        ) : (
          <Back to="/t/$key" params={{ key: type.key }}>
            {type.plural}
          </Back>
        )
      }
    >
      {trashed && (
        <div {...panel('box', 'flex flex-wrap items-center gap-3 text-sm')}>
          <p className="flex-1 basis-60">{t('trash.here', { count: daysLeft(trashed) })}</p>
          <Restore
            entry={entry}
            onDone={async () => {
              await Promise.all([queries.invalidateQueries({ queryKey: ['entry', entry.id] }), refreshLists()])
            }}
          />
          {can(access, 'purge') && (
            <DeleteForGood
              entry={entry}
              onDone={async () => {
                await navigate({ to: '/t/$key/trash', params: { key: type.key } })
                await refreshLists()
              }}
            />
          )}
        </div>
      )}
      {!trashed && (
        <Others
          entry={entry}
          language={language}
          onChanged={() => queries.invalidateQueries({ queryKey: ['entry', entry.id] })}
        />
      )}
      {!trashed && <LanguageTabs id={entry.id} type={type} to="/entries/$id" translated={entry.translated} />}
      {filled.length > 0 && (
        <dl className="flex flex-col gap-5">
          {filled.map(field => (
            <div key={field.id} className="flex flex-col gap-1">
              <dt className="break-words text-sm text-muted-foreground">{field.name}</dt>
              <dd>
                <Value field={field} value={field.value} linked={linked} />
                {field.last && <Since last={field.last} onShow={() => show(field.id)} className="mt-1" />}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {type.sending && !trashed && (
        <Suspense>
          <SendGrid type={type} entry={entry} />
        </Suspense>
      )}
      <Log type={type} entry={entry} {...log} />
      <LinkedFrom id={entry.id} />
      <Details entry={entry} language={language} />
    </Page>
  )
}

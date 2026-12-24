// A value that can be changed where a list shows it. At rest it is the cell's text, and it becomes an editor only
// when someone reaches for it.

import { cn } from 'cn'
import { PlusIcon } from 'lucide-react'
import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry, ListedEntry } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { ask, onRefused, queries, send } from '../api.ts'
import { current } from '../entry/draft.ts'
import { startFor, withEnd } from '../entry/ends.ts'
import { ValueInput } from '../entry/input.tsx'
import { isSaved, type Saver, type Server, type State } from '../entry/saver.ts'
import { refreshLists } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useUnsaved } from '../unsaved.ts'
import { type Kept, saverFor, startOf } from './in-place.ts'

interface Props {
  type: EntryType
  field: Field
  entry: ListedEntry
  /** The name of its column. */
  name: string
  /** The language the list is shown in, unless it is the first of its type. */
  language: string | undefined
  /** What the cell says for a value. */
  say: (value: unknown) => string
}

export function InlineValue(props: Props) {
  const { type, field, entry, name, language, say } = props
  const [kept, setKept] = useState<Kept>()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRefocus(open, button)
  if (field.kind === 'toggle') return <Toggle {...props} />
  const start = startOf(kept, entry)
  const text = say(start.values[field.key])
  if (open)
    return (
      <Editor
        type={type}
        field={field}
        entry={start}
        name={name}
        language={language}
        say={say}
        text={text}
        onClose={(saved, back) => {
          if (saved) setKept({ entry: saved })
          refocus(back)
          setOpen(false)
        }}
      />
    )
  return (
    <AtRest ref={button} name={name} text={text} onOpen={() => setOpen(true)}>
      {text && isDated(field) ? <Named name={name}>{text}</Named> : undefined}
    </AtRest>
  )
}

/**
 * A day, or a day and time, whose editor lies in its cell, which grows with it: its column as wide as the day's box,
 * and the row as tall as what comes under it, such as Today or the time. So it never covers what is beside it.
 */
const isDay = ({ kind }: { kind: string }) => kind === 'date' || kind === 'date_time'

/** Dates, which on a phone can be side by side in a row, and when something was added or changed. */
export const isDated = ({ kind }: { kind: string }) => ['date', 'date_time', 'moment', 'last'].includes(kind)

/** On a phone, where a row is lines, some values say nothing without their name. */
export function Named({ name, children }: { name: string; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <>
      <span className="sm:hidden">{t('list.nameOf', { name })} </span>
      {children}
    </>
  )
}

/**
 * On a wide screen an editor lies over the text it replaces, so that the columns of the table don't move. On a phone,
 * where each row is lines, or when it has more to say, it takes the text's place. A day always takes it, with its box
 * where the text was.
 */
function Over({
  text,
  still = false,
  day = false,
  children,
}: {
  text: string
  still?: boolean
  day?: boolean
  children: ReactNode
}) {
  return (
    <>
      {!still && !day && (
        <span aria-hidden className="invisible block truncate max-sm:hidden">
          {text || '\u00a0'}
        </span>
      )}
      <div
        data-editing
        className={cn(
          'relative z-10 whitespace-normal',
          day && 'sm:-mx-2.5 sm:-my-1.5',
          !still &&
            !day &&
            'sm:absolute sm:start-1.5 sm:top-1.5 sm:z-20 sm:w-max sm:max-w-80 sm:min-w-[calc(100%-0.75rem)]',
        )}
      >
        {children}
      </div>
    </>
  )
}

/** After the editor closes by keyboard, the focus goes back to the text it came from. */
function useRefocus(open: boolean, button: RefObject<HTMLElement | null>) {
  const back = useRef(false)
  useEffect(() => {
    if (open || !back.current) return
    back.current = false
    button.current?.focus()
  }, [open, button])
  return (again: boolean) => {
    back.current = again
  }
}

/** The text of a cell, which says to a screen reader that it can be changed. */
export function AtRest({
  ref,
  name,
  text,
  onOpen,
  switched,
  children,
}: {
  ref?: RefObject<HTMLButtonElement | null>
  name: string
  text: string
  /** A click or a key press, which can be told apart by its detail. */
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void
  /** For a toggle, which flips at once. */
  switched?: boolean
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const shown = switched === undefined ? text : text || t('entry.yes')
  return (
    <button
      ref={ref}
      type="button"
      data-inline-value
      // Above the link that covers the row.
      className="group/value relative z-10 -mx-1 block min-h-6 max-w-[calc(100%+0.5rem)] truncate rounded-sm px-1 text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      {...(switched === undefined
        ? { 'aria-label': text ? t('list.changeValue', { name, value: text }) : t('list.addValue', { name }) }
        : { role: 'switch', 'aria-checked': switched, 'aria-label': name })}
      onClick={onOpen}
    >
      {children ??
        (text ||
          // What it would say. A toggle shows the word, and anything else that a value can be added.
          (switched === undefined ? (
            <PlusIcon aria-hidden className={whenReached} />
          ) : (
            <span aria-hidden className={`text-muted-foreground ${whenReached}`}>
              {shown}
            </span>
          )))}
    </button>
  )
}

const whenReached = 'size-3.5 opacity-0 group-hover/value:opacity-100 group-focus-visible/value:opacity-100'

const longestWait = 30_000
const at = (id: string, language: string | undefined) =>
  `/entries/${id}${language ? `?language=${encodeURIComponent(language)}` : ''}`
const serverFor = (language: string | undefined): Server => {
  const signal = () => AbortSignal.timeout(longestWait)
  return {
    // A list only changes entries that are there already.
    add: () => Promise.reject(new Error('unexpected')),
    change: (id, body) => send<Entry>('PATCH', at(id, language), body, signal()).catch(onRefused),
    read: id => ask<Entry>(at(id, language), { signal: signal() }).catch(onRefused),
  }
}

/** A choice saves as soon as it is picked. A date saves shortly after, or at once on Enter or leaving. */
function Editor({
  type,
  field,
  entry,
  name,
  language,
  say,
  text,
  onClose,
}: Omit<Props, 'entry'> & {
  entry: Entry
  text: string
  onClose: (saved: Entry | undefined, refocus: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLDivElement>(null)
  // The list may load again meanwhile. The editor goes on from the entry it opened with.
  const [first] = useState(entry)
  const [saver] = useState(() => saverFor(type, field, first, serverFor(language), afterSave))
  useEffect(() => saver.stop, [saver])
  const state = useSyncExternalStore(saver.subscribe, saver.state)
  const { draft, doing, error } = state
  const value = current(draft, field.id)
  const clash = draft.clashes[field.id]
  const refused = draft.refused[field.id]
  useUnsaved(!isSaved(state), saver.finish)
  const start = type.fields.find(each => each.id === startFor(type, field.id))
  const startsFrom = start && first.values[start.key]

  // The browser's own list opens at once, where it can, so that a choice takes one click more than the text.
  useEffect(() => {
    if (field.kind !== 'choice') return
    try {
      ;(document.getElementById(id) as { showPicker?: () => void } | null)?.showPicker?.()
    } catch {
      // Without a click just before, or in a browser that can't, the list stays closed until it is opened.
    }
  }, [field.kind, id])

  const closed = useRef(false)
  const finish = async (refocus: boolean) => {
    // Not while something is refused, or someone else changed it too.
    if (closed.current || !(await saver.finish())) return
    closed.current = true
    const after = saver.state()
    const isChanged = after.entry !== first
    // Only now, because the list may move the row, which would close the editor while someone is still in it.
    if (isChanged) void refreshLists()
    onClose(isChanged ? after.entry : undefined, refocus)
  }
  const change = (next: unknown) => {
    withEnd(type, part => current(saver.state().draft, part), saver.change)(field.id, next)
    if (field.kind === 'choice') void finish(true)
  }
  // Where it ends only moves along. When someone else changed it meanwhile, theirs stays, and this one is kept in the
  // history.
  useEffect(() => {
    for (const part of Object.keys(draft.clashes)) if (part !== field.id) saver.decide(part, 'theirs')
  }, [draft.clashes, field.id, saver])
  const onKeyDown = (event: KeyboardEvent) => {
    // The buttons of a clash do what they say.
    if (!input.current?.contains(event.target as Node)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      // Puts it back. Something written that someone else changed meanwhile still goes into the history.
      if (clash) saver.decide(field.id, 'theirs')
      else for (const part of Object.keys(draft.mine)) saver.change(part, draft.base[part])
      void finish(true)
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void finish(true)
    }
  }
  const onBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) void finish(false)
  }

  return (
    <Over text={text} still={Boolean(clash || refused || error || doing === 'retrying')} day={isDay(field)}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only listens to the keys of the editor inside it */}
      <div
        className={cn('flex flex-col items-start gap-1.5', !isDay(field) && 'min-w-40')}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        <div className="flex w-full items-start gap-1.5">
          {/* On a phone, its name stays where it was, as it is at rest. */}
          {isDated(field) && (
            <span aria-hidden className="shrink-0 leading-8 sm:hidden">
              {t('list.nameOf', { name })}
            </span>
          )}
          <div ref={input} className="min-w-0 flex-1">
            <ValueInput
              field={field}
              value={value}
              onChange={change}
              linked={[]}
              onPicked={() => {}}
              onChosen={() => void saver.save()}
              startsFrom={startsFrom}
              self={entry.id}
              attributes={{
                id,
                'aria-label': name,
                autoFocus: true,
                ...(refused ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {}),
              }}
            />
          </div>
        </div>
        <Messages
          id={id}
          field={field}
          state={state}
          say={say}
          onDecide={whose => {
            saver.decide(field.id, whose)
            void finish(true)
          }}
        />
      </div>
    </Over>
  )
}

const afterSave = (saved: Entry) => {
  void queries.invalidateQueries({ queryKey: ['log'] })
  void queries.invalidateQueries({ queryKey: ['releases', saved.id] })
}

/** Why a value isn't saved yet, if it isn't, and what can be done about it. */
function Messages({
  id,
  field,
  state,
  say,
  onDecide,
  quiet = false,
}: {
  id: string
  field: Field
  state: State
  say: (value: unknown) => string
  onDecide: (whose: 'mine' | 'theirs') => void
  /** Without saying that it is saving, which is over before it can be read. */
  quiet?: boolean
}) {
  const { t } = useTranslation()
  const { draft, doing, error } = state
  const clash = draft.clashes[field.id]
  const refused = draft.refused[field.id]
  return (
    <>
      {refused && (
        <FieldError id={`${id}-problem`}>
          {problemText(t, { ...refused.problem, field: `value_${field.kind}` })}
        </FieldError>
      )}
      {clash && (
        <div role="alert" data-invalid {...panel('row', 'flex flex-col gap-2 border-destructive/40 p-2.5 text-sm')}>
          <p className="font-medium">
            {isEmpty(clash.theirs)
              ? t('entry.clashEmptied', { name: clash.by })
              : `${t('entry.clash', { name: clash.by })} ${say(clash.theirs)}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => onDecide('mine')}>
              {t('entry.keepMine')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => onDecide('theirs')}>
              {t('entry.useTheirs')}
            </Button>
          </div>
          <p className="text-muted-foreground">{t('entry.clashKept')}</p>
        </div>
      )}
      {error ? (
        <ProblemText error={error} />
      ) : (
        <span role="status" className="rounded-sm bg-card px-1 text-xs text-muted-foreground empty:hidden">
          {doing === 'retrying' ? t('entry.retrying') : doing === 'saving' && !quiet ? t('entry.saving') : null}
        </span>
      )}
    </>
  )
}

/** Has something to say, which a value saved at once only has when it didn't arrive. */
const hasNews = ({ draft, doing, error }: State, field: Field) =>
  Boolean(draft.clashes[field.id] || draft.refused[field.id] || error || doing === 'retrying')

interface Working {
  saver: Saver
  start: Entry
}

const unheard = () => () => {}
const nothing = () => undefined

/** A toggle flips with one click and saves at once, as on the entry's page. Clicking again puts it back. */
function Toggle({ type, field, entry, name, language, say }: Props) {
  const id = useId()
  const [kept, setKept] = useState<Kept>()
  const working = useRef<Working>(undefined)
  const [saver, setSaver] = useState<Saver>()
  const state = useSyncExternalStore(saver?.subscribe ?? unheard, saver?.state ?? nothing)
  useEffect(() => saver?.stop, [saver])
  const start = startOf(kept, entry)
  const value = state ? current(state.draft, field.id) : start.values[field.key]
  const text = say(value)

  const settle = async (now: Working) => {
    // Not while something is refused, or someone else changed it too.
    if (!(await now.saver.finish()) || working.current !== now) return
    working.current = undefined
    const saved = now.saver.state().entry
    if (saved && saved !== now.start) {
      setKept({ entry: saved })
      void refreshLists()
    }
    setSaver(undefined)
  }
  const flip = () => {
    let now = working.current
    if (!now) {
      now = { saver: saverFor(type, field, start, serverFor(language), afterSave), start }
      working.current = now
      setSaver(now.saver)
    }
    now.saver.change(field.id, current(now.saver.state().draft, field.id) !== true)
    void settle(now)
  }
  return (
    <>
      <AtRest name={name} text={text} switched={value === true} onOpen={flip}>
        {/* A bare Yes or No says nothing without its name. */}
        {text ? <Named name={name}>{text}</Named> : undefined}
      </AtRest>
      {saver && state && (
        <>
          <Unsaved saver={saver} />
          {hasNews(state, field) && (
            <div data-editing className="relative z-10 flex flex-col items-start gap-1.5 whitespace-normal pt-1.5">
              <Messages
                id={id}
                field={field}
                state={state}
                say={say}
                quiet
                onDecide={whose => {
                  saver.decide(field.id, whose)
                  if (working.current) void settle(working.current)
                }}
              />
            </div>
          )}
        </>
      )}
    </>
  )
}

/** Only while something is being saved, so that a long list doesn't stop every way out. */
function Unsaved({ saver }: { saver: Saver }) {
  const state = useSyncExternalStore(saver.subscribe, saver.state)
  useUnsaved(!isSaved(state), saver.finish)
  return null
}

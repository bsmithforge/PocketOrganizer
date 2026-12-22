// A value that can be changed where a list shows it. At rest it is the cell's text, and it becomes an editor only
// when someone reaches for it.

import { cn } from 'cn'
import { PlusIcon } from 'lucide-react'
import {
  type FocusEvent,
  type KeyboardEvent,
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
import { ValueInput } from '../entry/input.tsx'
import { isSaved, type Server } from '../entry/saver.ts'
import { refreshLists } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useUnsaved } from '../unsaved.ts'
import { type Kept, saverFor, shownValue } from './in-place.ts'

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

export function InlineValue({ type, field, entry, name, language, say }: Props) {
  const [kept, setKept] = useState<Kept>()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRefocus(open, button)
  const text = say(shownValue(kept, entry, field))
  if (open)
    return (
      <Editor
        type={type}
        field={field}
        entry={entry}
        name={name}
        language={language}
        say={say}
        text={text}
        onClose={(saved, back) => {
          if (saved) setKept(saved)
          refocus(back)
          setOpen(false)
        }}
      />
    )
  return <AtRest ref={button} name={name} text={text} onOpen={() => setOpen(true)} />
}

/**
 * On a wide screen an editor lies over the text it replaces, so that the columns of the table don't move. On a phone,
 * where each row is lines, or when it has more to say, it takes the text's place.
 */
export function Over({ text, still = false, children }: { text: string; still?: boolean; children: ReactNode }) {
  return (
    <>
      {!still && (
        <span aria-hidden className="invisible block truncate max-sm:hidden">
          {text || '\u00a0'}
        </span>
      )}
      <div
        data-editing
        className={cn(
          'relative z-10 whitespace-normal',
          !still && 'sm:absolute sm:start-1.5 sm:top-1.5 sm:z-20 sm:w-max sm:max-w-80 sm:min-w-[calc(100%-0.75rem)]',
        )}
      >
        {children}
      </div>
    </>
  )
}

/** After the editor closes by keyboard, the focus goes back to the text it came from. */
export function useRefocus(open: boolean, button: RefObject<HTMLElement | null>) {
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
  children,
}: {
  ref: RefObject<HTMLButtonElement | null>
  name: string
  text: string
  onOpen: () => void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <button
      ref={ref}
      type="button"
      data-inline-value
      // Above the link that covers the row.
      className="group/value relative z-10 -mx-1 block min-h-6 max-w-[calc(100%+0.5rem)] truncate rounded-sm px-1 text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={text ? t('list.changeValue', { name, value: text }) : t('list.addValue', { name })}
      onClick={onOpen}
    >
      {children ??
        (text || (
          <PlusIcon
            aria-hidden
            className="size-3.5 opacity-0 group-hover/value:opacity-100 group-focus-visible/value:opacity-100"
          />
        ))}
    </button>
  )
}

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

/** Choices and toggles save as soon as they are picked. Dates save shortly after, or at once on Enter or leaving. */
function Editor({
  type,
  field,
  entry,
  name,
  language,
  say,
  text,
  onClose,
}: Props & { text: string; onClose: (saved: Kept | undefined, refocus: boolean) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLDivElement>(null)
  // The list may load again meanwhile. The editor goes on from the entry it opened with.
  const [first] = useState(entry)
  const [saver] = useState(() =>
    saverFor(type, field, first, serverFor(language), saved => {
      void queries.invalidateQueries({ queryKey: ['log'] })
      void queries.invalidateQueries({ queryKey: ['releases', saved.id] })
    }),
  )
  useEffect(() => saver.stop, [saver])
  const state = useSyncExternalStore(saver.subscribe, saver.state)
  const { draft, doing, error } = state
  const value = current(draft, field.id)
  const clash = draft.clashes[field.id]
  const refused = draft.refused[field.id]
  useUnsaved(!isSaved(state), saver.finish)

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
    onClose(isChanged ? { value: current(after.draft, field.id), from: entry.marker } : undefined, refocus)
  }
  const change = (next: unknown) => {
    saver.change(field.id, next)
    if (field.kind === 'choice' || field.kind === 'toggle') void finish(true)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // The buttons of a clash do what they say.
    if (!input.current?.contains(event.target as Node)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      // Puts it back. Something written that someone else changed meanwhile still goes into the history.
      if (clash) saver.decide(field.id, 'theirs')
      else saver.change(field.id, draft.base[field.id])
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
    <Over text={text} still={Boolean(clash || refused || error || doing === 'retrying')}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only listens to the keys of the editor inside it */}
      <div className="flex min-w-40 flex-col items-start gap-1.5" onKeyDown={onKeyDown} onBlur={onBlur}>
        <div ref={input} className="w-full">
          <ValueInput
            field={field}
            value={value}
            onChange={change}
            linked={[]}
            onPicked={() => {}}
            self={entry.id}
            attributes={{
              id,
              'aria-label': name,
              autoFocus: true,
              ...(refused ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {}),
            }}
          />
        </div>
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
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  saver.decide(field.id, 'mine')
                  void finish(true)
                }}
              >
                {t('entry.keepMine')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  saver.decide(field.id, 'theirs')
                  void finish(true)
                }}
              >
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
            {doing === 'saving' ? t('entry.saving') : doing === 'retrying' ? t('entry.retrying') : null}
          </span>
        )}
      </div>
    </Over>
  )
}

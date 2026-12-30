// The bar at the foot of the page: what pressing its button will do, and doing it. Ctrl or Cmd and Enter press it too,
// from anywhere on the page.

import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImportChoices, ImportDone, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { isAbout, queries, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { hasKeys, isMac, notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatList, languageName } from '../text/format.ts'
import { type From, pageOf } from './from.ts'
import { remember, useTakeBack } from './last.ts'
import { refresh } from './look.ts'
import { type Choices, clashesOf, doneSays, keptOf, said } from './said.ts'

interface Props {
  preview: ImportPreview
  choices: Choices
  /** What the choices mean so far. */
  says: string
  button: string
  isNothing: boolean
  isWaiting: boolean
  /** The entries with a clash, and those that are missing and chosen for the trash. */
  clashed: ImportPreview['cards']
  trash: string[]
  /** Languages whose files stay out. */
  left: string[]
  from: From | undefined
  list: EntryType | undefined
  name: string
  noun: (count: number) => string
  problem: unknown
  onLookAgain: () => void
  isLooking: boolean
  /** Whether what the page shows is what was last chosen. Only then can it be brought in. */
  isCurrent: () => boolean
}

export function Bar(props: Props) {
  const { preview, choices, clashed, trash, left, from, list, name, noun, onLookAgain, isLooking, isCurrent } = props
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { person } = useMe()
  const button = useRef<HTMLButtonElement>(null)
  const keyed = useKeys(button)
  const takeBack = useTakeBack()

  const bring = useMutation({
    mutationFn: (preview: ImportPreview) => {
      const keep: NonNullable<ImportChoices['keep']> = {}
      for (const card of clashed)
        for (const each of clashesOf(card)) {
          const file = each.file ?? card.path
          keep[file] = { ...keep[file], [each.part]: keptOf(choices, card, each)! }
        }
      const unknown = Object.fromEntries(
        preview.types
          .filter(each => each.unknown.length)
          .map(each => [
            each.key,
            Object.fromEntries(each.unknown.map(one => [one.name, said(choices, each.key, one.name)])),
          ]),
      )
      return send<ImportDone>('POST', `/imports/${preview.id}`, {
        marker: preview.marker,
        ...(clashed.length ? { keep } : {}),
        ...(Object.keys(unknown).length ? { unknown } : {}),
        ...(trash.length ? { trash } : {}),
        ...(Object.keys(choices.shape).length ? { shape: choices.shape } : {}),
        ...(choices.languages ? {} : { languages: false }),
        ...(Object.keys(choices.past).length ? { past: choices.past } : {}),
      } satisfies ImportChoices)
    },
    onSuccess: async done => {
      const before = new Set(queries.getQueryData<{ items: EntryType[] }>(['types'])?.items.map(each => each.id))
      const stayed = left.length ? t('bring.stayedOut', { names: formatList(left.map(languageName)) }) : ''
      const text = [doneSays(t, done, name, noun), stayed].filter(Boolean).join(' ')
      await refresh()
      // A folder made into a type goes to its list, which is new.
      const made = queries.getQueryData<{ items: EntryType[] }>(['types'])?.items.find(each => !before.has(each.id))
      const into = from === 'new' ? made : list
      const brought = { id: preview.id, name, ...(into ? { list: into.id, isNew: into === made } : {}) }
      if (done.undo) remember({ ...brought, at: Date.now(), person: person.id })
      await leave(into?.key, true)
      notify({
        text,
        ...(done.undo
          ? {
              undo: async () => {
                await takeBack(brought)
              },
            }
          : {}),
      })
    },
  })
  const leave = async (key: string | undefined, isDone: boolean) => {
    // Takes the place of this page, so that the browser's Back doesn't lead to something that is over.
    const replace = true
    if (key) await navigate({ to: '/t/$key', params: { key }, replace })
    else await navigate({ to: from && !isDone ? pageOf(from) : '/', replace })
    queries.removeQueries({ queryKey: ['import', preview.id] })
  }
  const cancel = async () => {
    // It goes by itself after an hour, so failing to let go of it is nothing to tell anyone.
    void send('DELETE', `/imports/${preview.id}`).catch(() => {})
    await leave(list?.key, false)
  }

  // What went wrong was about what the page showed then.
  const failed = bring.variables === preview ? bring.error : undefined
  const isStale = isAbout(failed, 'changed')
  const problem = isLooking ? undefined : (props.problem ?? failed)
  const isGone = isAbout(problem, 'not_found')
  const mustLook = !isLooking && (isStale || Boolean(props.problem) || !isCurrent())

  return (
    <div {...panel('bar', 'max-sm:flex-col max-sm:items-stretch')} data-part="import-bar">
      <div className="min-w-0 flex-1" aria-live="polite">
        {problem ? (
          <p role="alert" className="text-destructive">
            {isGone
              ? t('bring.gone')
              : problem === failed && isStale
                ? t('bring.stale')
                : problemsIn(problem)
                    .map(each => each.message || problemText(t, each))
                    .join(' ')}
          </p>
        ) : (
          <p className="text-muted-foreground">{bring.isPending ? t('bring.bringing') : props.says}</p>
        )}
      </div>
      <div className="flex gap-2 max-sm:flex-col-reverse">
        <Button variant="outline" disabled={bring.isPending} onClick={() => void cancel()}>
          {t(props.isNothing ? 'close' : 'cancel')}
        </Button>
        {!isGone && (mustLook || !props.isNothing) && (
          <Button
            ref={button}
            aria-keyshortcuts={isMac() ? 'Meta+Enter' : 'Control+Enter'}
            className="h-auto min-h-8 whitespace-normal"
            disabled={bring.isPending || isLooking || (!mustLook && props.isWaiting)}
            onClick={() => {
              if (mustLook) onLookAgain()
              // Leaving a box by pressing this asks again first, which the button may not know of yet.
              else if (isCurrent()) bring.mutate(preview)
            }}
          >
            {mustLook ? t('bring.lookAgain') : props.button}
            <kbd
              aria-hidden
              className={`font-sans text-xs font-normal whitespace-nowrap opacity-70 ${keyed ? '' : 'pointer-coarse:hidden'}`}
            >
              {t(isMac() ? 'bring.keysMac' : 'bring.keys')}
            </kbd>
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Presses the button with Ctrl or Cmd and Enter, from anywhere on the page. Gives whether someone uses keys, so that a
 * phone with a keyboard is told of them too.
 */
function useKeys(button: RefObject<HTMLButtonElement | null>) {
  const [keyed, setKeyed] = useState(hasKeys)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      setKeyed(true)
      const { key, metaKey, ctrlKey, shiftKey, altKey, target } = event
      if (key !== 'Enter' || !(metaKey || ctrlKey) || shiftKey || altKey || event.isComposing) return
      if (!(target instanceof Element) || !button.current) return
      // A link opens beside this page with these keys, and what lies over the page has keys of its own.
      if (target.closest('a, [role=dialog], [role=alertdialog], [role=menu]')) return
      // A name that is still being typed takes this press itself. What it changes is counted before anything comes in.
      if (target.matches('[data-typed]')) return
      // Before anything else hears it, since Enter would also turn a switch that has the focus.
      event.preventDefault()
      event.stopPropagation()
      // Held down, it would press again as soon as the numbers are there, before anyone has read them.
      if (!event.repeat) button.current.click()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [button])
  return keyed
}

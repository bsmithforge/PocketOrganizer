// The bar at the foot of the page: what pressing its button will do, and doing it.

import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { ImportChoices, ImportDone, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { isAbout, queries, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { formatList, languageName } from '../text/format.ts'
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
  from: 'new' | 'settings' | undefined
  list: EntryType | undefined
  name: string
  noun: (count: number) => string
  problem: unknown
  onLookAgain: () => void
  isLooking: boolean
}

export function Bar(props: Props) {
  const { preview, choices, clashed, trash, left, from, list, name, noun, onLookAgain, isLooking } = props
  const { t } = useTranslation()
  const navigate = useNavigate()

  const bring = useMutation({
    mutationFn: () => {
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
      await leave(from === 'new' ? made?.key : list?.key, true)
      notify({
        text,
        ...(done.undo || done.added + done.changed + done.trashed
          ? {
              undo: async () => {
                await send('POST', `/imports/${preview.id}/undo`)
                await refresh()
              },
            }
          : {}),
      })
    },
  })
  const leave = async (key: string | undefined, isDone: boolean) => {
    if (key) await navigate({ to: '/t/$key', params: { key } })
    else if (from === 'settings' && !isDone) await navigate({ to: '/settings' })
    else if (from === 'new' && !isDone) await navigate({ to: '/types/new', search: {} })
    else await navigate({ to: '/' })
    queries.removeQueries({ queryKey: ['import', preview.id] })
  }
  const cancel = async () => {
    // It goes by itself after an hour, so failing to let go of it is nothing to tell anyone.
    void send('DELETE', `/imports/${preview.id}`).catch(() => {})
    await leave(list?.key, false)
  }

  const isStale = isAbout(bring.error, 'changed')
  const problem = bring.error ?? props.problem

  return (
    <div {...panel('bar', 'max-sm:flex-col max-sm:items-stretch')} data-part="import-bar">
      <div className="min-w-0 flex-1" aria-live="polite">
        {problem ? (
          <p role="alert" className="text-destructive">
            {isStale
              ? t('bring.stale')
              : isAbout(problem, 'not_found')
                ? t('bring.gone')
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
        {isStale ? (
          <Button
            disabled={isLooking}
            onClick={() => {
              bring.reset()
              onLookAgain()
            }}
          >
            {t('bring.lookAgain')}
          </Button>
        ) : (
          !props.isNothing && (
            <Button
              className="h-auto min-h-8 whitespace-normal"
              disabled={props.isWaiting || bring.isPending || isLooking}
              onClick={() => bring.mutate()}
            >
              {props.button}
            </Button>
          )
        )}
      </div>
    </div>
  )
}

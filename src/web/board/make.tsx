// A board for a type that has no single choice field yet. Naming its lanes adds that field, and saves the board as a
// view at once, so that it is on the Boards page. One Undo takes both back.

import { useMutation } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { XIcon } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { List } from '../../shared/people.ts'
import type { EntryType } from '../../shared/types.ts'
import type { MadeBoard, Shape } from '../../shared/views.ts'
import { queries, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'

/** There is one on a page, and Undo comes back to it once it shows again. */
export const laneInput = 'make-board-lane'

/** What was taken back, so that it can be changed and made again. */
let takenBack: { type: string; name: string; lanes: string[] } | undefined

const refresh = () =>
  Promise.all(['types', 'views', 'entries'].map(name => queries.invalidateQueries({ queryKey: [name] })))

export function MakeBoard({ type, shape, language }: { type: EntryType; shape: Shape; language: string | undefined }) {
  const { t } = useTranslation()
  const id = useId()
  const navigate = useNavigate()
  const router = useRouter()
  const [again] = useState(() => (takenBack?.type === type.id ? takenBack : undefined))
  useEffect(() => {
    takenBack = undefined
  }, [])
  const [name, setName] = useState(again?.name ?? t('board.stage'))
  const [lanes, setLanes] = useState(again?.lanes ?? [])
  const [typed, setTyped] = useState('')
  const [tooFew, setTooFew] = useState(false)
  const { mutate, isPending, error } = useMutation({
    mutationFn: (input: { name: string; lanes: string[]; view: string; shape: Partial<Shape> }) =>
      send<MadeBoard>('POST', `/types/${type.id}/boards`, input),
    onSuccess: async ({ view, type: made }, { name, lanes }) => {
      await refresh()
      await navigate({ to: '/t/$key', params: { key: type.key }, search: { view: view.id, language } })
      notify({
        text: t('board.made', { field: name, plural: type.plural }),
        undo: async () => {
          await send('DELETE', `/types/${type.id}/boards/${view.id}`)
          takenBack = { type: type.id, name, lanes }
          // The field is gone at once, so that the list doesn't ask for a board of it before the type arrives again.
          // Lists hear of it a moment later.
          // Its board took the lanes from the type, which has them from before again.
          const back = ({ lanes: _, ...each }: EntryType): EntryType => ({
            ...each,
            ...(type.lanes ? { lanes: type.lanes } : {}),
            fields: each.fields.filter(field => field.id !== made.lanes),
          })
          queries.setQueryData<List<EntryType>>(['types'], list => {
            return list && { ...list, items: list.items.map(each => (each.id === type.id ? back(each) : each)) }
          })
          await new Promise(resolve => setTimeout(resolve))
          // Back to where it was made, unless someone went on elsewhere.
          const { search } = router.state.location
          if ('view' in search && search.view === view.id)
            await navigate({
              to: '/t/$key',
              params: { key: type.key },
              search: { language, shape: { ...shape, display: 'board' } },
            })
          await refresh()
        },
        afterUndo: () => document.getElementById(laneInput)?.focus(),
      })
    },
  })

  const add = (text: string) => {
    setTyped('')
    const lane = text.replace(/\s+/g, ' ').trim()
    if (lane && !lanes.includes(lane)) setLanes([...lanes, lane])
    setTooFew(false)
  }
  const make = () => {
    const all = [...new Set([...lanes, typed.replace(/\s+/g, ' ').trim()].filter(Boolean))]
    setLanes(all)
    setTyped('')
    if (all.length < 2) return setTooFew(true)
    const field = name.trim() || t('board.stage')
    const { match, conditions, sort, columns } = shape
    mutate({
      name: field,
      lanes: all,
      view: t('board.viewName', { name: field }),
      shape: { match, conditions, sort, columns },
    })
  }

  return (
    <section aria-labelledby={`${id}-title`} {...panel('empty', 'max-w-2xl')}>
      <h2 id={`${id}-title`} className="font-medium">
        {t('board.make')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('board.makeHint', { plural: type.plural, field: name.trim() || t('board.stage') })}
      </p>
      <div className="grid w-full grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 max-sm:grid-cols-1 max-sm:gap-y-1">
        <label htmlFor={`${id}-name`} className="text-sm text-muted-foreground">
          {t('board.field')}
        </label>
        <Input
          id={`${id}-name`}
          className="max-w-64"
          value={name}
          maxLength={100}
          autoComplete="off"
          onChange={({ target }) => setName(target.value)}
        />
        <label htmlFor={laneInput} className="text-sm text-muted-foreground max-sm:mt-1.5">
          {t('board.lanes')}
        </label>
        <div
          data-slot="tags"
          className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card p-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive dark:bg-input/30"
        >
          {lanes.map(lane => (
            <span
              key={lane}
              data-slot="chip"
              className="flex max-w-full items-center gap-0.5 rounded-md bg-secondary ps-2 text-sm"
            >
              <span className="truncate">{lane}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={t('board.removeLane', { name: lane })}
                onClick={() => {
                  setLanes(lanes.filter(each => each !== lane))
                  document.getElementById(laneInput)?.focus()
                }}
              >
                <XIcon />
              </Button>
            </span>
          ))}
          <input
            id={laneInput}
            className="h-7 min-w-32 flex-1 bg-transparent px-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            placeholder={lanes.length ? t('board.another') : t('board.lane')}
            autoComplete="off"
            maxLength={100}
            value={typed}
            aria-invalid={tooFew || undefined}
            aria-describedby={tooFew ? `${id}-few` : undefined}
            onChange={({ target }) => setTyped(target.value)}
            onKeyDown={event => {
              // Choosing a suggestion for an Asian or accented letter also presses Enter.
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (typed.trim()) add(typed)
                else make()
              } else if (event.key === 'Backspace' && !typed && lanes.length) setLanes(lanes.slice(0, -1))
            }}
            onBlur={() => add(typed)}
          />
        </div>
      </div>
      {tooFew && (
        <p id={`${id}-few`} role="alert" className="text-sm text-destructive">
          {t('board.twoLanes')}
        </p>
      )}
      <ProblemText error={error} />
      <Button disabled={isPending} onClick={make}>
        {t('board.makeIt')}
      </Button>
    </section>
  )
}

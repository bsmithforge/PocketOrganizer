// What the parts of an entry's page share: what is written in it, how it changes, and what goes wrong on the way.

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { ExtraField, Last, Linked } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import type { List } from '../../shared/people.ts'
import type { EntryType } from '../../shared/types.ts'
import { extraKey, type ExtraPart as SharedExtra } from '../../shared/views.ts'
import { ask } from '../api.ts'
import type { Saying } from '../log/say.tsx'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useMe } from '../screens/shell.tsx'
import type { Draft, ExtraPart } from './draft.ts'

/** The newest value of a running field, which is in the story, and when it was added there. */
export interface Newest {
  value: unknown
  last?: Last | undefined
}

export interface FormState {
  draft: Draft
  onChange: (part: string, value: unknown) => void
  /** The same for formatted text, which is only read when it is saved. */
  onHold?: (part: string, read: () => unknown) => void
  /** Saves what was changed now, rather than after a pause. */
  onSave?: () => void
  onDecide: (part: string, whose: 'mine' | 'theirs') => void
  linked: Linked[]
  onPicked: (picked: Linked) => void
  /** Adds an entry to link to, from the name that was typed. */
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
  /** The entry, once it was saved. */
  self: string | undefined
  /** What a running field says now. */
  newest: (field: string) => Newest
  /** Adds to the story, after saving whatever has to be there first. */
  onAdd: (said: Saying & { field?: string }, once: string) => Promise<unknown>
  /** Goes to the story, with only this field in it. */
  onShowLog?: (field: string) => void
}

/** What is wrong with a value, in our own words for its kind. */
export function Refusal({ id, refused, as }: { id: string; refused: { problem: Problem } | undefined; as: string }) {
  const { t } = useTranslation()
  return refused && <FieldError id={`${id}-problem`}>{problemText(t, { ...refused.problem, field: as })}</FieldError>
}

/** Someone else changed the same. Shows what they made of it, so that a person decides and not the computer. */
export function Clash({
  part,
  form,
  children,
}: {
  part: string
  form: FormState
  children: (theirs: unknown) => ReactNode
}) {
  const { t } = useTranslation()
  const clash = form.draft.clashes[part]
  if (!clash) return null
  const { by: name, theirs } = clash
  const shown = children(theirs)
  return (
    <div role="alert" data-invalid {...panel('row', 'my-2 flex flex-col gap-2.5 border-destructive/40 text-sm')}>
      <p className="font-medium">{t(shown ? 'entry.clash' : 'entry.clashEmptied', { name })}</p>
      {shown && <div className="max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2">{shown}</div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onPointerDown={press('mine')} onClick={click('mine')}>
          {t('entry.keepMine')}
        </Button>
        <Button type="button" size="sm" variant="outline" onPointerDown={press('theirs')} onClick={click('theirs')}>
          {t('entry.useTheirs')}
        </Button>
      </div>
      <p className="text-muted-foreground">{t('entry.clashKept')}</p>
    </div>
  )

  function click(whose: 'mine' | 'theirs') {
    return () => form.onDecide(part, whose)
  }

  function press(whose: 'mine' | 'theirs') {
    return (event: ReactPointerEvent) => {
      event.preventDefault()
      form.onDecide(part, whose)
    }
  }
}

/** How many other entries have the same field for themselves. Then it may belong to all of them. */
export function useOthers(type: EntryType, saved: ExtraField[]) {
  const { access } = useMe()
  const refOf = ({ kind, name }: Pick<ExtraField, 'kind' | 'name'>) => `extra:${extraKey(kind, name)}`
  const refs = saved.map(refOf)
  const { data } = useQuery({
    // Asks again once one was added here or got another name.
    queryKey: ['entries', 'extra-fields', type.id, refs.join()],
    queryFn: () => ask<List<SharedExtra>>(`/types/${type.id}/extra-fields`),
    enabled: can(access, 'types') && refs.length > 0,
    placeholderData: keepPreviousData,
  })
  return (extra: ExtraPart) => {
    const found = refs.includes(refOf(extra)) && data?.items.find(each => each.ref === refOf(extra))
    return found ? found.entries - 1 : 0
  }
}

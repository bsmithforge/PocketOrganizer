// Duplicating an entry, to start another like it.

import { useMutation } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { CopyIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry } from '../../shared/entries.ts'
import { send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { newId } from './draft.ts'
import { refreshLists } from './trash.tsx'

declare module '@tanstack/history' {
  interface HistoryState {
    /** What a copy that was just made is a copy of. */
    copyOf?: string
  }
}

interface Props {
  entry: { id: string; title: string }
  /** The language it is shown in, which the copy opens in too. */
  language?: string | undefined
  /** Finishes what is being written first, so that the copy has it. */
  before?: () => Promise<boolean>
}

/** Makes the copy and opens it. Trying again after a lost answer doesn't make a second one. */
export function useDuplicate({ entry, language, before }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  // The same for every try, until one works.
  const [once] = useState(newId)
  return useMutation({
    mutationFn: async () => {
      if (before && !(await before())) return undefined
      return send<Entry>('POST', `/entries/${entry.id}/duplicate`, { once })
    },
    onSuccess: async copy => {
      if (!copy) return
      await navigate({
        to: '/entries/$id',
        params: { id: copy.id },
        search: language ? { language } : {},
        state: { copyOf: entry.title || t('entry.untitled') },
        ignoreBlocker: true,
      })
      await refreshLists()
    },
  })
}

export function Duplicate(props: Props) {
  const { t } = useTranslation()
  const { mutate, isPending, error } = useDuplicate(props)
  return (
    <>
      <Button variant="ghost" className="text-muted-foreground" disabled={isPending} onClick={() => mutate()}>
        <CopyIcon data-icon="inline-start" />
        {t('entry.duplicate')}
      </Button>
      <ProblemText error={error} />
    </>
  )
}

/** Says, right after, that this is the copy. */
export function CopyNote() {
  const { t } = useTranslation()
  const copyOf = useRouterState({ select: state => state.location.state.copyOf })
  if (!copyOf) return null
  return (
    <p role="status" className="-mt-4 text-sm text-muted-foreground">
      {t('entry.copyOf', { name: copyOf })}
    </p>
  )
}

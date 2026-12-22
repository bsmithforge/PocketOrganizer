// Putting an entry in the trash, bringing it back, and deleting it for good.

import { useMutation } from '@tanstack/react-query'
import { Trash2Icon } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { daysInTrash } from '../../shared/entries.ts'
import { queries, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../parts/dialog.tsx'
import { ProblemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'

/** Entries were added, or went somewhere else, so every list of them may differ now. */
export const refreshLists = () =>
  Promise.all(['entries', 'types', 'linked', 'search'].map(name => queries.invalidateQueries({ queryKey: [name] })))

interface Props {
  entry: { id: string; title: string }
  onDone: () => unknown
}

/** A question before something that can't be taken back with one click. */
export function Sure({
  trigger,
  title,
  hint,
  action,
  work,
  onDone,
  onOpen,
  finalFocus,
}: {
  trigger: ReactNode
  title: string
  hint: ReactNode
  action: string
  work: () => Promise<unknown>
  onDone: () => unknown
  onOpen?: () => void
  /** Where the focus goes afterwards, when the button that opened it may be gone. */
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { mutate, isPending, error } = useMutation({
    mutationFn: work,
    onSuccess: async done => {
      if (done === false) return
      setOpen(false)
      await onDone()
    },
  })
  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        setOpen(open)
        if (open) onOpen?.()
      }}
    >
      {trigger}
      <DialogContent {...(finalFocus ? { finalFocus } : {})}>
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
          <DialogDescription render={<div className="flex flex-col gap-2" />}>{hint}</DialogDescription>
        </DialogHeader>
        <ProblemText error={error} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{t('removed.keep')}</DialogClose>
          <Button variant="destructive" disabled={isPending} onClick={() => mutate()}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Says how many others link to it, since those are the ones that would miss it. */
export function Delete({ entry, onDone, before }: Props & { before: () => Promise<boolean> }) {
  const { t } = useTranslation()
  const { mutate, isPending, error } = useMutation({
    mutationFn: async () => {
      if (!(await before())) return false
      await send('DELETE', `/entries/${entry.id}`)
      return true
    },
    onSuccess: async done => {
      if (!done) return
      await onDone()
      notify({
        text: t('thing.trashed', { name: entry.title || t('entry.untitled') }),
        undo: async () => {
          await send('POST', `/entries/${entry.id}/restore`)
          await refreshLists()
        },
      })
    },
  })
  return (
    <>
      <Button variant="ghost" className="text-muted-foreground" disabled={isPending} onClick={() => mutate()}>
        <Trash2Icon data-icon="inline-start" />
        {t('entry.delete')}
      </Button>
      <ProblemText error={error} />
    </>
  )
}

export function DeleteForGood({ entry, onDone }: Props) {
  const { t } = useTranslation()
  return (
    <Sure
      trigger={<DialogTrigger render={<Button variant="destructive" size="sm" />}>{t('removed.delete')}</DialogTrigger>}
      title={t('removed.sure', { name: entry.title || t('entry.untitled') })}
      hint={<p>{t('entry.purgeHint')}</p>}
      action={t('removed.delete')}
      work={() => send('POST', `/entries/${entry.id}/delete-for-good`)}
      onDone={onDone}
    />
  )
}

/** Something in the log of an entry that was removed from it already. */
export function DeleteSaid({ path, onDone }: { path: string; onDone: () => unknown }) {
  const { t } = useTranslation()
  return (
    <Sure
      trigger={<DialogTrigger render={<Button variant="destructive" size="sm" />}>{t('removed.delete')}</DialogTrigger>}
      title={t('log.purgeSure')}
      hint={<p>{t('log.purgeHint')}</p>}
      action={t('removed.delete')}
      work={() => send('POST', `${path}/delete-for-good`)}
      onDone={onDone}
    />
  )
}

export function Restore({ entry, onDone }: Props) {
  const { t } = useTranslation()
  const { mutate, isPending, error } = useMutation({
    mutationFn: () => send('POST', `/entries/${entry.id}/restore`),
    onSuccess: onDone,
  })
  return (
    <>
      <Button variant="outline" size="sm" disabled={isPending} onClick={() => mutate()}>
        {t('entry.restore')}
      </Button>
      <ProblemText error={error} />
    </>
  )
}

/** How many days are left until something in the trash is gone. */
export const daysLeft = (trashed: string) =>
  Math.max(0, Math.ceil((Date.parse(trashed) - Date.now()) / (24 * 60 * 60 * 1000) + daysInTrash))

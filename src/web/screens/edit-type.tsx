// Changing a type, or deleting it.

import { useMutation } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'
import { EllipsisIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { EntryType } from '../../shared/types.ts'
import { queries, send, useTypes } from '../api.ts'
import { Builder } from '../builder/builder.tsx'
import { draftOf } from '../builder/draft.ts'
import { Button } from '../parts/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../parts/dialog.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Back, NotFound, Page, useMe } from './shell.tsx'

export function EditType() {
  const { t } = useTranslation()
  const { access } = useMe()
  const { id } = useParams({ from: '/inside/types/$id' })
  const { data: types, error } = useTypes()
  const type = types?.find(each => each.id === id)
  if (!types) return <ProblemText error={error} />
  if (!type) return <NotFound />
  const mayChange = can(access, 'types') && type.level === 'edit'
  return (
    <Page
      title={t('type.change', { name: type.plural })}
      before={
        <Back to="/t/$key" params={{ key: type.key }}>
          {type.plural}
        </Back>
      }
      actions={mayChange && <Delete type={type} />}
    >
      {mayChange ? (
        <Builder key={id} type={type} start={draftOf(type)} types={types} onSaved={() => {}} />
      ) : (
        <p>{t('type.notAllowed')}</p>
      )}
    </Page>
  )
}

function Delete({ type: { id, name, entries, trashed = 0 } }: { type: EntryType }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const remove = useMutation({
    mutationFn: () => send('DELETE', `/types/${id}`),
    onSuccess: async () => {
      setOpen(false)
      await navigate({ to: '/', ignoreBlocker: true })
      await queries.invalidateQueries({ queryKey: ['types'] })
    },
  })
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t('type.more')} />}>
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          {entries + trashed > 0 ? (
            // It can't be done yet. The menu says why, rather than offering what would be refused.
            <DropdownMenuItem disabled className="max-w-72 flex-col items-start gap-0.5 data-disabled:opacity-100">
              <span className="text-muted-foreground">{t('type.delete')}</span>
              <span className="text-xs text-muted-foreground">
                {entries > 0 ? t('type.notEmpty', { count: entries }) : t('type.inTrash', { count: trashed })}
              </span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem variant="destructive" onClick={() => setOpen(true)}>
              {t('type.delete')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pe-8 leading-snug">{t('type.deleteSure', { name })}</DialogTitle>
            <DialogDescription>{t('type.deleteSureHint')}</DialogDescription>
          </DialogHeader>
          <ProblemText error={remove.error} />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{t('removed.keep')}</DialogClose>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {t('type.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

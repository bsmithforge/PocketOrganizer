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
  return (
    <Page
      title={t('type.change', { name: type.plural })}
      before={
        <Back to="/t/$key" params={{ key: type.key }}>
          {type.plural}
        </Back>
      }
      actions={<Delete type={type} />}
    >
      {can(access, 'types') && type.level === 'edit' ? (
        <Builder key={id} type={type} start={draftOf(type)} types={types} onSaved={() => {}} />
      ) : (
        <p>{t('type.notAllowed')}</p>
      )}
    </Page>
  )
}

function Delete({ type: { id, name, entries } }: { type: EntryType }) {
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
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" disabled={entries > 0} onClick={() => setOpen(true)}>
            {t('type.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pe-8 leading-snug">{t('type.deleteSure', { name })}</DialogTitle>
            <DialogDescription>{t('type.deleteSureHint')}</DialogDescription>
          </DialogHeader>
          {entries > 0 && <p className="text-sm text-muted-foreground">{t('type.notEmpty', { count: entries })}</p>}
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

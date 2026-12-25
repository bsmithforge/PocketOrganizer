// The "⋯" menu of an entry: what is rarely needed. The entry as a file, earlier versions, its short name, a copy, and
// the trash.

import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CopyIcon, DownloadIcon, EllipsisIcon, FileUpIcon, HistoryIcon, LinkIcon, Trash2Icon } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Entry, LinkBack } from '../../shared/entries.ts'
import type { EntryType } from '../../shared/types.ts'
import { send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../parts/dropdown-menu.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { useList } from '../parts/list.tsx'
import { notify } from '../parts/notice.tsx'
import { current } from './draft.ts'
import { useDuplicate } from './duplicate.tsx'
import type { FormState } from './fields.tsx'
import { refreshLists } from './trash.tsx'

export function More({
  entry,
  name,
  type,
  language,
  form,
  canWrite,
  before,
  onUpdate,
}: {
  entry: Entry
  /** What it is called now, also before that was saved. */
  name: string
  type: EntryType
  language: string | undefined
  form: FormState
  canWrite: boolean
  /** Saves what was written first, so that a copy has it and nothing is lost. */
  before: () => Promise<boolean>
  /** Chooses a file to update it from. */
  onUpdate?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [isNaming, setNaming] = useState(false)
  const called = name || t('entry.untitled')
  // The same list as the line that shows what links here, so it is only asked for once.
  const linked = useList<LinkBack>('linked', `/entries/${entry.id}/linked-from`)
  const copy = useDuplicate({ entry: { id: entry.id, title: name }, language, before })
  const remove = useMutation({
    mutationFn: async () => {
      if (!(await before())) return false
      await send('DELETE', `/entries/${entry.id}`)
      return true
    },
    onSuccess: async done => {
      if (!done) return
      const count = linked.items?.length ?? 0
      const others = count
        ? ` ${t(linked.hasNextPage ? 'entry.deleteLinkedMany' : 'entry.deleteLinked', { count })}`
        : ''
      await navigate({ to: '/t/$key', params: { key: type.key }, ignoreBlocker: true })
      await refreshLists()
      notify({
        text: `${t('page.trashed', { name: called })}${others}`,
        undo: async () => {
          await send('POST', `/entries/${entry.id}/restore`)
          await refreshLists()
        },
      })
    },
  })
  const isBusy = copy.isPending || remove.isPending
  /** The file holds what was just written too. */
  const download = async () => {
    if (!(await before())) return
    const link = document.createElement('a')
    link.href = `/api/v1/entries/${entry.id}/file${language ? `?language=${encodeURIComponent(language)}` : ''}`
    link.download = ''
    document.body.append(link)
    link.click()
    link.remove()
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" className="text-muted-foreground" disabled={isBusy} />}
          aria-label={t('thing.more')}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem
            onClick={() =>
              navigate({ to: '/entries/$id/history', params: { id: entry.id }, search: language ? { language } : {} })
            }
          >
            <HistoryIcon />
            {t('history.open')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setNaming(true)}>
            <LinkIcon />
            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
              {t('page.shortName')}
              <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                {String(current(form.draft, 'key') ?? entry.key)}
              </span>
            </span>
          </DropdownMenuItem>
          {canWrite && (
            <DropdownMenuItem onClick={() => copy.mutate()}>
              <CopyIcon />
              {t('entry.duplicate')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={download}>
            <DownloadIcon />
            {t('entry.download')}
          </DropdownMenuItem>
          {canWrite && onUpdate && (
            <DropdownMenuItem onClick={onUpdate}>
              <FileUpIcon />
              {t('entry.update')}
            </DropdownMenuItem>
          )}
          {canWrite && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => remove.mutate()}>
                <Trash2Icon />
                {t('entry.delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ProblemText error={copy.error ?? remove.error} />
      <ShortName open={isNaming} onOpen={setNaming} form={form} entry={entry} canWrite={canWrite} />
    </>
  )
}

/** The name of the entry in files and links, which is made from its name. Rarely changed, so it is out of the way. */
function ShortName({
  open,
  onOpen,
  form: { draft, onChange, onSave },
  entry,
  canWrite,
}: {
  open: boolean
  onOpen: (open: boolean) => void
  form: FormState
  entry: Entry
  canWrite: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const refused = draft.refused.key
  const close = () => {
    onSave?.()
    onOpen(false)
  }
  return (
    <Dialog open={open} onOpenChange={is => (is ? onOpen(true) : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('entry.key')}</DialogTitle>
        </DialogHeader>
        <Row data-part="key">
          <FieldLabel htmlFor={id} className="sr-only">
            {t('entry.key')}
          </FieldLabel>
          <Input
            id={id}
            className="font-mono"
            maxLength={60}
            autoCapitalize="none"
            spellCheck={false}
            readOnly={!canWrite}
            value={String(current(draft, 'key') ?? entry.key)}
            onChange={({ target }) => onChange('key', target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              close()
            }}
            aria-invalid={refused ? true : undefined}
            aria-describedby={`${id}-hint${refused ? ` ${id}-problem` : ''}`}
          />
          {refused && (
            <FieldError id={`${id}-problem`}>{problemText(t, { ...refused.problem, field: 'entry_key' })}</FieldError>
          )}
          <FieldDescription id={`${id}-hint`}>{t('entry.keyHint')}</FieldDescription>
        </Row>
        <DialogFooter>
          <Button onClick={close}>{t('done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

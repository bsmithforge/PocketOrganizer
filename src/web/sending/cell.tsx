// One channel in one language. Its plans and sends don't need the text panel.

import { useMutation } from '@tanstack/react-query'
import { EllipsisIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Label, Release } from '../../shared/sending.ts'
import { isAbout, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { formatTime, languageName } from '../text/format.ts'
import { useUnsaved } from '../unsaved.ts'
import { Plan, When } from './plan.tsx'
import { channelName } from './read.ts'
import { CopyForPosting, MarkSent, SendList } from './sends.tsx'
import { type Cell as Address, cellPath, refresh } from './work.ts'

interface Props extends Address {
  label: Label
  said: string
  rowName: string
  mayPlan: boolean
  mayWrite: boolean
  before?: (() => Promise<boolean>) | undefined
  others: Release[]
}

export function Cell({ label, said, rowName, others, ...cell }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<'details' | 'all'>()
  const trigger = useRef<HTMLButtonElement>(null)
  const { entry, channel, release, mayPlan, mayWrite } = cell
  const name = channelName(channel)
  const title = rowName ? t('sending.cellTitle', { channel: name, language: rowName }) : name
  const change = useMutation({
    mutationFn: (patch: { hold: boolean } | { going: boolean }) =>
      send('PATCH', cellPath(cell), { marker: release.marker, ...patch }),
    onSettled: () => refresh(entry),
  })
  const close = () => setOpen(undefined)
  return (
    <fieldset aria-label={title} className="flex min-w-0 flex-wrap items-center gap-x-1 border-t py-0.5">
      <span className="w-1/4 min-w-0 break-words font-medium">{name}</span>
      {mayPlan || mayWrite || release.sent ? (
        <Button
          ref={trigger}
          variant="ghost"
          size="sm"
          data-label={label.is}
          data-cell={cellPath(cell)}
          aria-label={t('sending.cell', { name: title, label: said })}
          aria-haspopup="dialog"
          className="h-auto min-h-8 flex-1 justify-start px-1 py-1 text-start font-normal whitespace-normal data-[label=due]:font-semibold data-[label=not_going]:text-muted-foreground"
          onClick={() => setOpen('details')}
        >
          {said}
        </Button>
      ) : (
        <span data-label={label.is} className="flex-1 py-1 text-muted-foreground">
          {said}
        </span>
      )}
      {mayPlan && (
        <>
          {release.going && (
            <>
              <Plan entry={entry} releases={[release]} title={t('planning.planFor', { name: title })}>
                {t('planning.plan')}
              </Plan>
              <MarkSent {...cell} title={title} />
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('planning.actions', { name: title })}
                  disabled={change.isPending}
                  focusableWhenDisabled
                />
              }
            >
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
              {release.going && (
                <DropdownMenuItem onClick={() => change.mutate({ hold: !release.hold })}>
                  {t(release.hold ? 'planning.resume' : 'sending.hold')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => change.mutate({ going: !release.going })}>
                {t(release.going ? 'sending.not_going' : 'planning.going')}
              </DropdownMenuItem>
              {others.length > 1 && (
                <DropdownMenuItem onClick={() => setOpen('all')}>{t('planning.planChannel')}</DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setOpen('details')}>{t('planning.details')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {change.error && (
            <div className="basis-full">
              <ProblemText error={change.error} />
            </div>
          )}
        </>
      )}
      {open === 'all' && (
        <Dialog
          open
          onOpenChange={value => {
            if (!value) close()
          }}
        >
          <When
            entry={entry}
            title={t('planning.planFor', { name })}
            releases={others}
            names={others.map(each => languageName(each.language))}
            close={close}
          />
        </Dialog>
      )}
      {open === 'details' && <Details {...cell} title={title} close={close} trigger={trigger} />}
    </fieldset>
  )
}

interface DetailsProps extends Address {
  title: string
  mayPlan: boolean
  mayWrite: boolean
  before?: (() => Promise<boolean>) | undefined
  close: () => void
  trigger: React.RefObject<HTMLButtonElement | null>
}

function Details({ title, close, trigger, ...cell }: DetailsProps) {
  const { t } = useTranslation()
  const id = useId()
  const { release, channel, entry, mayWrite, mayPlan } = cell
  const [text, setText] = useState<string>()
  const [error, setError] = useState<unknown>()
  const [saved, setSaved] = useState(false)
  const current = useRef<string>(undefined)
  const base = useRef(release)
  const saving = useRef<Promise<Release | undefined>>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  // One request at a time. Typing during a save keeps its own draft and uses the marker just returned.
  const save = async () => {
    try {
      while (current.current !== undefined) {
        const value = current.current
        base.current = await send<Release>('PATCH', cellPath(cell), {
          marker: base.current.marker,
          text: value.trim() ? value : null,
        })
        await refresh(entry)
        if (current.current === value) {
          current.current = undefined
          setText(undefined)
          setSaved(true)
        }
      }
      return base.current
    } catch (error) {
      setError(error)
      await refresh(entry)
      return undefined
    } finally {
      saving.current = undefined
    }
  }
  const finish = () => {
    clearTimeout(timer.current)
    if (current.current === undefined) return Promise.resolve(release)
    saving.current ??= save()
    return saving.current
  }
  useUnsaved(text !== undefined, async () => Boolean(await finish()))
  const conflict = isAbout(error, 'changed')
  return (
    <Dialog
      open
      onOpenChange={async next => {
        if (!next && (await finish())) close()
      }}
    >
      <DialogContent
        finalFocus={trigger}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto"
        onSubmit={event => event.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
        </DialogHeader>
        {mayPlan && (
          <MarkSent
            {...cell}
            finish={finish}
            close={close}
            afterUndo={() => {
              const target = document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cellPath(cell))}"]`)
              target?.focus()
            }}
          />
        )}
        {mayWrite && (
          <Row>
            <FieldLabel htmlFor={id}>{t('sending.text', { name: channelName(channel) })}</FieldLabel>
            <Textarea
              id={id}
              lang={release.language}
              value={text ?? release.text ?? ''}
              maxLength={100_000}
              onChange={({ target }) => {
                if (current.current === undefined) base.current = release
                current.current = target.value
                setText(target.value)
                setSaved(false)
                clearTimeout(timer.current)
                if (!conflict) {
                  setError(undefined)
                  timer.current = setTimeout(finish, 650)
                }
              }}
            />
            <span role="status" className="text-xs text-muted-foreground">
              {saved ? t('saved') : text !== undefined && !error ? t('entry.saving') : null}
            </span>
            {conflict ? (
              <>
                <FieldError>{t('planning.another')}</FieldError>
                <p className="break-words whitespace-pre-wrap">
                  {t('planning.latest')} · {release.text}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      base.current = release
                      setError(undefined)
                      void finish()
                    }}
                  >
                    {t('planning.keep')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      current.current = undefined
                      setText(undefined)
                      setError(undefined)
                    }}
                  >
                    {t('planning.take')}
                  </Button>
                </div>
              </>
            ) : (
              Boolean(error) && (
                <>
                  <ProblemText error={error} />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setError(undefined)
                      void finish()
                    }}
                  >
                    {t('tryAgain')}
                  </Button>
                </>
              )
            )}
          </Row>
        )}
        {release.changed && (
          <p className="text-sm text-muted-foreground">
            {t('sending.changedBy', { name: release.changed.by.name, when: formatTime(release.changed.at) })}
          </p>
        )}
        <CopyForPosting {...cell} finish={finish} />
        <SendList {...cell} />
      </DialogContent>
    </Dialog>
  )
}

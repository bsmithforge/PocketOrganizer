// What one channel in one language says of its own, what it would post, and each time it went out. Planning and
// marking it sent are in its short menu.

import { PlusIcon } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Release } from '../../shared/sending.ts'
import { isAbout, send } from '../api.ts'
import { usePlaceClock } from '../entry/day-time.tsx'
import { addPill } from '../entry/lines.tsx'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import { FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { useUnsaved } from '../unsaved.ts'
import { channelName } from './read.ts'
import { CopyForPosting, SendList } from './sends.tsx'
import { type Cell as Address, cellPath, refresh } from './work.ts'

interface DetailsProps extends Address {
  title: string
  mayPlan: boolean
  mayWrite: boolean
  before?: (() => Promise<boolean>) | undefined
  close: () => void
}

export function Details({ title, close, ...cell }: DetailsProps) {
  const { t } = useTranslation()
  const clock = usePlaceClock()
  const id = useId()
  const { release, channel, entry, mayWrite } = cell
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
  // Without text of its own there is no box, only its name to add, as on the page. Someone who can only write came
  // here for the text, so it is open for them.
  const [isAdding, setAdding] = useState(!cell.mayPlan)
  const [isReached, setReached] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const isOpen = isAdding || text !== undefined || Boolean(release.text) || Boolean(error)
  // At once, before the dialog notices that the button which had the focus has gone.
  useLayoutEffect(() => {
    if (isReached) box.current?.focus()
  }, [isReached])
  return (
    <Dialog
      open
      onOpenChange={async next => {
        if (!next && (await finish())) close()
      }}
    >
      <DialogContent
        // Back to the button that says how it stands, also when the dialog was opened from its menu.
        finalFocus={() => document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cellPath(cell))}"]`)}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto"
        onSubmit={event => event.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
        </DialogHeader>
        {mayWrite && !isOpen && (
          <button
            type="button"
            className={`${addPill} self-start`}
            onClick={() => {
              setAdding(true)
              setReached(true)
            }}
          >
            <PlusIcon aria-hidden className="size-3.5" />
            {t('sending.text', { name: channelName(channel) })}
          </button>
        )}
        {mayWrite && isOpen && (
          <Row>
            <FieldLabel htmlFor={id}>{t('sending.text', { name: channelName(channel) })}</FieldLabel>
            <Textarea
              ref={box}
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
            {t('sending.changedBy', { name: release.changed.by.name, when: clock.format(release.changed.at) })}
          </p>
        )}
        <CopyForPosting {...cell} finish={finish} />
        <SendList {...cell} />
      </DialogContent>
    </Dialog>
  )
}

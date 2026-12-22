// What goes out from one cell: marking it sent, copying it to post by hand, and each time it went.

import { useMutation, useQuery } from '@tanstack/react-query'
import { SendIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { localTime, momentAt } from '../../shared/fields/date.ts'
import type { List } from '../../shared/people.ts'
import type { Post, Release, Send } from '../../shared/sending.ts'
import { ask, isAbout, send } from '../api.ts'
import { Value } from '../entry/value.tsx'
import { Button } from '../parts/button.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { notify } from '../parts/notice.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatMoment, formatTime } from '../text/format.ts'
import { Formatted } from '../write/formatted.tsx'
import { channelName } from './read.ts'

import { type Cell, cellPath, refresh, sendsKey } from './work.ts'

interface Action extends Cell {
  before?: (() => Promise<boolean>) | undefined
  finish?: (() => Promise<Release | undefined>) | undefined
  close?: (() => void) | undefined
  afterUndo?: (() => void) | undefined
}

// The details panel can close between copying and recording. Remember just the version, within this tab.
const copiedVersions = new Map<string, string>()

/** What the time inputs of a browser take. */
const inputTime = (at: string, zone: string) => localTime(at, zone).slice(0, 16).replace(' ', 'T')

/** As the clocks of the place show it, like the times that are typed in, and those of plans. */
const formatAt = (at: string, zone: string) => formatMoment({ at, zone }, zone)

const saveFirst = new Error()
const changedPost = new Error()

async function ready(cell: Action) {
  const release = cell.finish ? await cell.finish() : cell.release
  if (!release || (cell.before && !(await cell.before()))) throw saveFirst
  return release
}

/** One press records what went out. The warning follows it, alongside Undo. */
export function MarkSent({ title, ...cell }: Action & { title?: string }) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone, person } = useMe()
  const [more, setMore] = useState(false)
  const [when, setWhen] = useState('')
  const [link, setLink] = useState('')
  const [note, setNote] = useState('')
  const key = person.id + cellPath(cell)
  const mark = useMutation({
    mutationFn: async () => {
      const release = await ready(cell)
      return send<Send>('POST', `${cellPath(cell)}/sends`, {
        marker: release.marker,
        copied: copiedVersions.get(key),
        ...(when ? { at: momentAt(when.replace('T', ' '), timeZone) } : {}),
        ...(link.trim() ? { link } : {}),
        ...(note.trim() ? { note } : {}),
        anyway: true,
      })
    },
    onError: () => refresh(cell.entry),
    onSuccess: async done => {
      copiedVersions.delete(key)
      cell.close?.()
      await refresh(cell.entry)
      const missing = done.missing.map(each => each.name).join(', ')
      const said = t('sending.markedSent', { when: formatAt(done.at, timeZone) })
      notify({
        text: missing ? `${said} ${t('sending.wasMissing', { names: missing })}` : said,
        undo: async () => {
          await send('DELETE', `/sends/${done.id}`)
          await refresh(cell.entry)
        },
        afterUndo: cell.afterUndo,
      })
    },
  })
  const action = t(cell.release.sent ? 'sending.markSentAgain' : 'sending.markSent')
  const failed =
    mark.error === saveFirst
      ? t('planning.saveFirst')
      : isAbout(mark.error, 'changed') && copiedVersions.has(key)
        ? t('planning.fresh')
        : undefined
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={title ? 'ghost' : 'default'}
          size={title ? 'sm' : 'default'}
          disabled={mark.isPending}
          focusableWhenDisabled
          aria-label={title ? t('planning.mark', { name: title, action }) : undefined}
          onClick={() => mark.mutate()}
        >
          {title && <SendIcon className="sm:hidden" aria-hidden />}
          <span className={title ? 'max-sm:sr-only' : undefined}>{action}</span>
        </Button>
        {!title && !more && (
          <Button variant="ghost" onClick={() => setMore(true)}>
            {t('sending.more')}
          </Button>
        )}
      </div>
      {more && (
        <div className="flex w-full flex-col gap-3">
          <Row className="w-auto">
            <FieldLabel htmlFor={`${id}-when`}>{t('sending.when')}</FieldLabel>
            <Input
              id={`${id}-when`}
              type="datetime-local"
              className="w-auto"
              value={when}
              max={inputTime(new Date().toISOString(), timeZone)}
              aria-describedby={`${id}-when-hint`}
              onChange={({ target }) => setWhen(target.value)}
            />
            <FieldDescription id={`${id}-when-hint`}>{t('sending.whenHint')}</FieldDescription>
          </Row>
          <Row>
            <FieldLabel htmlFor={`${id}-link`}>{t('sending.link')}</FieldLabel>
            <Input
              id={`${id}-link`}
              type="url"
              inputMode="url"
              maxLength={2000}
              value={link}
              onChange={({ target }) => setLink(target.value)}
            />
          </Row>
          <Row>
            <FieldLabel htmlFor={`${id}-note`}>{t('sending.note')}</FieldLabel>
            <Input id={`${id}-note`} maxLength={2000} value={note} onChange={({ target }) => setNote(target.value)} />
          </Row>
        </div>
      )}
      {failed ? (
        <FieldError className="max-w-48 whitespace-normal">{failed}</FieldError>
      ) : (
        <ProblemText error={mark.error} />
      )}
    </div>
  )
}

/** Shows what a cell would send now, and copies it: with formatting for a channel that takes it. */
export function CopyForPosting(cell: Action) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { person } = useMe()
  const [copied, setCopied] = useState<string>()
  const shown = useRef<HTMLDivElement>(null)
  const {
    data: post,
    error,
    refetch,
  } = useQuery({
    queryKey: [...sendsKey(cell), 'post'],
    queryFn: () => ask<Post>(`${cellPath(cell)}/post`),
    enabled: open,
  })
  const copy = useMutation({
    mutationFn: async () => {
      await ready(cell)
      const latest = await refetch({ throwOnError: true })
      if (!post || !shown.current || latest.data?.version !== post.version) throw changedPost
      const node = shown.current
      // biome-ignore lint/performance/useDomNodeTextContent: only innerText keeps the breaks between paragraphs
      const plain = node.innerText.trim()
      if (post?.formatted && typeof ClipboardItem !== 'undefined')
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([node.innerHTML], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ])
      else await navigator.clipboard.writeText(plain)
      return post.version
    },
    onSuccess: version => {
      copiedVersions.set(person.id + cellPath(cell), version)
      setCopied(version)
    },
  })
  return (
    <details
      className="text-sm"
      onToggle={event => {
        setOpen(event.currentTarget.open)
        setCopied(undefined)
      }}
    >
      <summary className="cursor-pointer font-medium">{t('sending.copy')}</summary>
      <div className="mt-3 flex flex-col items-start gap-3">
        <ProblemText error={error} />
        {post && !post.parts.length && <p className="text-muted-foreground">{t('sending.copyNothing')}</p>}
        {post && post.parts.length > 0 && (
          <>
            <div
              ref={shown}
              lang={cell.release.language}
              className="flex max-h-60 w-full flex-col gap-3 overflow-y-auto rounded-md border p-3"
            >
              {post.parts.map((part, i) =>
                part.markdown ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts are always in the same order
                  <Formatted key={i} text={part.text} />
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts are always in the same order
                  <p key={i} className="break-words whitespace-pre-wrap">
                    {part.text}
                  </p>
                ),
              )}
            </div>
            {!post.formatted && (
              <p className="text-muted-foreground">{t('sending.copyPlain', { name: channelName(cell.channel) })}</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" disabled={copy.isPending} onClick={() => copy.mutate()}>
                {t('sending.copyButton')}
              </Button>
              {copied === post.version && <span role="status">{t('sending.copied')}</span>}
            </div>
            {copy.error === saveFirst ? (
              <FieldError>{t('planning.saveFirst')}</FieldError>
            ) : copy.error === changedPost ? (
              <FieldError>{t('planning.newPost')}</FieldError>
            ) : (
              <ProblemText error={copy.error} />
            )}
          </>
        )}
      </div>
    </details>
  )
}

/** Every time a cell went out, the newest first. Those who may plan can correct or remove each. */
export function SendList({ mayPlan, ...cell }: Cell & { mayPlan: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const { data: sends = [] } = useQuery({
    queryKey: sendsKey(cell),
    queryFn: async () => (await ask<List<Send>>(`${cellPath(cell)}/sends`)).items,
    enabled: cell.release.sent !== undefined,
  })
  if (!sends.length) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t pt-4">
      <h3 id={id} className="text-sm font-medium">
        {t('sending.sends', { count: sends.length })}
      </h3>
      <ol className="flex flex-col gap-4">
        {sends.map(each => (
          <SendItem key={each.id} cell={cell} send={each} mayPlan={mayPlan} />
        ))}
      </ol>
    </section>
  )
}

function SendItem({ cell, send: sent, mayPlan }: { cell: Cell; send: Send; mayPlan: boolean }) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const [correcting, setCorrecting] = useState(false)
  const [removing, setRemoving] = useState(false)
  const remove = useMutation({
    mutationFn: () => send('DELETE', `/sends/${sent.id}`),
    onSettled: () => refresh(cell.entry),
  })
  const wasCorrected = sent.changed.at !== sent.added.at
  return (
    <li data-slot="send" className="flex flex-col items-start gap-1.5 text-sm">
      <p>
        <span className="font-medium">{formatAt(sent.at, timeZone)}</span>{' '}
        <span className="text-muted-foreground">{t('sending.recordedBy', { name: sent.added.by.name })}</span>
      </p>
      {sent.link && (
        <a
          href={sent.link}
          target="_blank"
          rel="noreferrer"
          className="break-all text-link underline underline-offset-4"
        >
          {sent.link}
        </a>
      )}
      {sent.note && <p className="break-words whitespace-pre-wrap">{sent.note}</p>}
      {sent.missing.length > 0 && (
        <p className="text-muted-foreground">
          {t('sending.wasMissing', { names: sent.missing.map(each => each.name).join(', ') })}
        </p>
      )}
      {wasCorrected && (
        <p className="text-muted-foreground">
          {t('sending.corrected', { name: sent.changed.by.name, when: formatTime(sent.changed.at) })}
        </p>
      )}
      <details className="w-full">
        <summary className="cursor-pointer">{t('sending.wentOut')}</summary>
        <WentOut cell={cell} send={sent} />
      </details>
      {mayPlan &&
        (correcting ? (
          <Correct send={sent} entry={cell.entry} onDone={() => setCorrecting(false)} />
        ) : removing ? (
          <div className="flex flex-col items-start gap-2" role="alert">
            <p>{t('sending.removeSure')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                {t('sending.remove')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRemoving(false)}>
                {t('sending.keep')}
              </Button>
            </div>
            <ProblemText error={remove.error} />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => setCorrecting(true)}>
              {t('sending.correct')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRemoving(true)}>
              {t('sending.remove')}
            </Button>
          </div>
        ))}
    </li>
  )
}

/** Exactly what went out, as it was then. */
function WentOut({ cell, send }: { cell: Cell; send: Send }) {
  const { t } = useTranslation()
  const { copy } = send
  // What linked entries were called then. One that shared nothing is only mentioned.
  const linked: Linked[] = copy.linked.flatMap(each =>
    each.title === undefined ? [] : [{ id: each.id, type: each.type ?? '', title: each.title, trashed: false }],
  )
  return (
    <dl lang={send.language} className="mt-2 flex flex-col gap-3 rounded-md border p-3">
      {copy.fields.map(field => (
        <div key={field.id} className="flex flex-col gap-1">
          <dt className="break-words text-muted-foreground">{field.name}</dt>
          <dd>
            <Value field={field} value={field.value} linked={linked} />
          </dd>
        </div>
      ))}
      {copy.text && (
        <div className="flex flex-col gap-1">
          <dt className="text-muted-foreground">{t('sending.text', { name: channelName(cell.channel) })}</dt>
          <dd className="break-words whitespace-pre-wrap">{copy.text}</dd>
        </div>
      )}
      {!copy.fields.length && !copy.text && <p className="text-muted-foreground">{t('sending.wentNothing')}</p>}
    </dl>
  )
}

/** Corrects when it went out, its link and its note. */
function Correct({ send: sent, entry, onDone }: { send: Send; entry: string; onDone: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone } = useMe()
  const [when, setWhen] = useState(inputTime(sent.at, timeZone))
  const [link, setLink] = useState(sent.link ?? '')
  const [note, setNote] = useState(sent.note)
  const save = useMutation({
    mutationFn: () =>
      send('PATCH', `/sends/${sent.id}`, {
        marker: sent.marker,
        ...(when && when !== inputTime(sent.at, timeZone) ? { at: momentAt(when.replace('T', ' '), timeZone) } : {}),
        link: link.trim() ? link : null,
        note,
      }),
    onSuccess: onDone,
    onSettled: () => refresh(entry),
  })
  return (
    <form
      noValidate
      className="flex w-full flex-col gap-3"
      onSubmit={event => {
        event.preventDefault()
        event.stopPropagation()
        save.mutate()
      }}
    >
      <Row className="w-auto">
        <FieldLabel htmlFor={`${id}-when`}>{t('sending.when')}</FieldLabel>
        <Input
          id={`${id}-when`}
          type="datetime-local"
          className="w-auto"
          value={when}
          onChange={({ target }) => setWhen(target.value)}
        />
      </Row>
      <Row>
        <FieldLabel htmlFor={`${id}-link`}>{t('sending.link')}</FieldLabel>
        <Input
          id={`${id}-link`}
          type="url"
          inputMode="url"
          maxLength={2000}
          value={link}
          onChange={({ target }) => setLink(target.value)}
        />
      </Row>
      <Row>
        <FieldLabel htmlFor={`${id}-note`}>{t('sending.note')}</FieldLabel>
        <Textarea id={`${id}-note`} maxLength={2000} value={note} onChange={({ target }) => setNote(target.value)} />
      </Row>
      <ProblemText error={save.error} />
      {isAbout(save.error, 'changed') && <p>{t('sending.lookAgain')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {t('save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  )
}

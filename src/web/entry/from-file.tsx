// Bringing a file back to an entry: dropped on its page, or chosen with Update from a file. The preview says what it
// would change, and nothing is saved until someone chooses. What is saved can be undone at once.

import { useMutation } from '@tanstack/react-query'
import { ArrowRightIcon, FileTextIcon, InfoIcon } from 'lucide-react'
import { type ReactNode, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FileCell, FileChange, FileItem, FilePreview, FileSaved } from '../../shared/as-file.ts'
import type { Entry, Linked } from '../../shared/entries.ts'
import { isDay, momentAt } from '../../shared/fields/date.ts'
import type { EntryType } from '../../shared/types.ts'
import { queries, send } from '../api.ts'
import { Changed } from '../history/changed.tsx'
import { compareWords } from '../history/compare.ts'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import { Field, FieldContent, FieldDescription, FieldLabel } from '../parts/field.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { RadioGroup, RadioGroupItem } from '../parts/radio-group.tsx'
import { useMe } from '../screens/shell.tsx'
import { planText } from '../sending/label.ts'
import { channelName, useChannels } from '../sending/read.ts'
import { refresh as refreshSending } from '../sending/work.ts'
import { formatDay, formatMoment, formatTime, inSentence, languageName } from '../text/format.ts'
import { refreshLists } from './trash.tsx'
import { Value } from './value.tsx'
import { type Kindly, useWords } from './words.ts'

/** What a Markdown file can be called, to tell it from a file that goes in a field. */
export const isMarkdown = (file: File) => /\.(md|markdown)$/i.test(file.name) || file.type === 'text/markdown'

interface Seen {
  name: string
  text: string
  preview: FilePreview
}

interface Props {
  /** Nothing until it was saved. */
  entry: Entry | undefined
  /** As the page shows it, in the language being read. */
  type: EntryType
  language: string | undefined
  /** Saves what was written first, so that the file is compared with what is really here. */
  before: () => Promise<boolean>
  onChanged: () => Promise<unknown>
}

/** Looks at a file, and gives the dialog that shows what it would change. */
export function useFromFile({ entry, type, language, before, onChanged }: Props) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const look = useMutation({
    mutationFn: async (file: File): Promise<Seen> => {
      await before()
      const text = await file.text()
      return {
        name: file.name,
        text,
        preview: await send('POST', `/entries/${entry!.id}/file/preview`, { file: text }),
      }
    },
    onError: error =>
      notify({
        text: problemsIn(error)
          .map(each => problemText(t, each))
          .join(' '),
      }),
  })
  const open = (file: File) => {
    look.reset()
    look.mutate(file)
  }
  const choose = () => input.current?.click()
  const refresh = async () => {
    await Promise.all([
      onChanged(),
      queries.invalidateQueries({ queryKey: ['entry', entry!.id] }),
      refreshSending(entry!.id),
      refreshLists(),
    ])
  }
  const dialog = (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        onChange={({ target }) => {
          const [file] = target.files ?? []
          target.value = ''
          if (file) open(file)
        }}
      />
      {look.data && entry && (
        <Preview
          key={look.data.preview.marker + look.data.name}
          seen={look.data}
          entry={entry}
          type={type}
          onClose={() => look.reset()}
          onAnother={choose}
          onSaved={async ({ count, undo }) => {
            const name = look.data!.name
            look.reset()
            await refresh()
            notify({
              text: t('fromFile.saved', { count, name }),
              ...(undo
                ? {
                    undo: async () => {
                      await send('POST', `/entries/${entry!.id}/file/undo`, { undo, ...(language ? { language } : {}) })
                      await refresh()
                    },
                  }
                : {}),
            })
          }}
        />
      )}
    </>
  )
  return { open, choose, dialog, isBusy: look.isPending }
}

/** A day, or a day and time as a file writes it in the place's time, with its zone when it isn't the place's. */
function fileWhen(at: string, zone: string) {
  if (isDay(at)) return formatDay(at)
  const [day, time, own = zone] = at.split(' ')
  if (!day || !time) return at
  return formatMoment({ at: momentAt(`${day} ${time}`, own), zone: own }, zone)
}

function Preview({
  seen: { name, text, preview },
  entry,
  type,
  onClose,
  onAnother,
  onSaved,
}: {
  seen: Seen
  entry: Entry
  type: EntryType
  onClose: () => void
  onAnother: () => void
  onSaved: (saved: FileSaved) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = useId()
  const [keep, setKeep] = useState<Record<string, 'file' | 'here'>>({})
  // A Map, since a name the type doesn't know can be anything, such as "toString".
  const [unknown, setUnknown] = useState<Map<string, 'keep' | 'leave'>>(
    () => new Map(preview.unknown.map(each => [each.name, 'keep'])),
  )
  const save = useMutation({
    mutationFn: () =>
      send<FileSaved>('POST', `/entries/${entry.id}/file`, {
        file: text,
        marker: preview.marker,
        ...(Object.keys(keep).length ? { keep } : {}),
        ...(preview.unknown.length ? { unknown: Object.fromEntries(unknown) } : {}),
      }),
    onSuccess: onSaved,
  })
  const row = useRow(entry, type, preview.linked)
  const { changes, mistakes } = preview
  const clashes = changes.filter(each => each.clash)
  const open = clashes.filter(each => !keep[each.part])
  const count =
    changes.filter(each => !each.clash || keep[each.part] === 'file').length +
    preview.unknown.filter(each => unknown.get(each.name) === 'keep').length
  const close = (isOpen: boolean) => isOpen || onClose()
  const head = (title: string, about?: string) => (
    <DialogHeader className="flex-row items-start gap-3 pe-8">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <FileTextIcon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <DialogTitle className="leading-snug break-words">{title}</DialogTitle>
        {about && <DialogDescription>{about}</DialogDescription>}
      </div>
    </DialogHeader>
  )

  if (mistakes.length)
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent className="sm:max-w-xl" data-part="file-preview">
          {head(t('fromFile.refused', { name }), t('fromFile.mistakes', { count: mistakes.length }))}
          <ol {...panel('list', 'max-h-[50dvh] overflow-y-auto')}>
            {mistakes.map((each, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
              <li key={i} className="flex gap-3 px-3 py-2">
                <span className="w-16 shrink-0 text-muted-foreground tabular-nums">
                  {each.line ? t('fromFile.line', { line: each.line }) : ''}
                </span>
                <span className="min-w-0 break-words">{each.message}</span>
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground">{t('fromFile.again')}</p>
          <DialogFooter>
            <Button variant="outline" onClick={onAnother}>
              {t('fromFile.another')}
            </Button>
            <Button onClick={onClose}>{t('close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  const downloaded = preview.downloaded && t('fromFile.downloaded', { when: formatTime(preview.downloaded) })
  if (!changes.length && !preview.unknown.length)
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent className="sm:max-w-md" data-part="file-preview">
          {head(t('fromFile.unchanged', { name }), t('fromFile.unchangedHint'))}
          <DialogFooter>
            <Button onClick={onClose}>{t('close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  const notices = [
    ...(preview.otherLayout === 'first_language_first'
      ? [t('fromFile.otherTogether', { language: languageName(type.language), plural: inSentence(type.plural) })]
      : preview.otherLayout === 'each_language'
        ? [
            t('fromFile.otherEach', {
              language: languageName(preview.language ?? type.language),
              plural: inSentence(type.plural),
            }),
          ]
        : []),
    ...preview.notices,
  ]
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        data-part="file-preview"
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-2xl max-sm:h-[calc(100dvh-2rem)]"
      >
        {head(t('fromFile.title', { name }), downloaded || undefined)}
        <div className="-mx-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4">
          {notices.map(each => (
            <p key={each} className="flex gap-2 rounded-lg bg-muted/60 p-3">
              <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>{each}</span>
            </p>
          ))}
          {clashes.length > 0 && (
            <section aria-labelledby={`${id}-both`} className="flex flex-col gap-2">
              <h3 id={`${id}-both`} className="text-xs font-medium text-muted-foreground">
                {t('fromFile.both')}
              </h3>
              {clashes.map(change => {
                const { label, was, becomes, isValue } = row(change)
                return (
                  <RadioGroup
                    key={change.part}
                    aria-label={change.part}
                    {...panel('box', 'gap-3 border-destructive/40')}
                    value={keep[change.part] ?? null}
                    onValueChange={side => setKeep(all => ({ ...all, [change.part]: side as 'file' | 'here' }))}
                  >
                    <div className="font-medium">{label}</div>
                    <p>{t('fromFile.bothHint')}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(['file', 'here'] as const).map(side => (
                        <FieldLabel key={side} htmlFor={`${id}-${change.part}-${side}`}>
                          <Field orientation="horizontal">
                            <FieldContent className="min-w-0">
                              <span className="text-xs text-muted-foreground">
                                {t(side === 'file' ? 'fromFile.theFile' : 'fromFile.here')}
                              </span>
                              <span className="font-medium break-words">{side === 'file' ? becomes : was}</span>
                            </FieldContent>
                            <RadioGroupItem id={`${id}-${change.part}-${side}`} value={side} />
                          </Field>
                        </FieldLabel>
                      ))}
                    </div>
                    {isValue && <p className="text-xs text-muted-foreground">{t('fromFile.kept')}</p>}
                  </RadioGroup>
                )
              })}
            </section>
          )}
          {changes.length > clashes.length && (
            <section aria-labelledby={`${id}-changes`} className="flex flex-col">
              <h3 id={`${id}-changes`} className="text-xs font-medium text-muted-foreground">
                {t('fromFile.changes')}
              </h3>
              <ul className="divide-y">
                {changes
                  .filter(each => !each.clash)
                  .map(change => {
                    const { label, body, sub } = row(change)
                    return (
                      <li key={change.part} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                        <div className="text-muted-foreground">{label}</div>
                        <div className="min-w-0">
                          {body}
                          {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
                        </div>
                      </li>
                    )
                  })}
              </ul>
            </section>
          )}
          {preview.unknown.length > 0 && (
            <section aria-labelledby={`${id}-unknown`} className="flex flex-col gap-2">
              <h3 id={`${id}-unknown`} className="text-xs font-medium text-muted-foreground">
                {t('fromFile.notIn', { name: type.plural })}
              </h3>
              {preview.unknown.map(each => (
                <div key={each.name} {...panel('box', 'flex flex-col gap-3')}>
                  <div>
                    <div className="font-medium break-words">
                      {each.name}: {typeof each.value === 'object' ? JSON.stringify(each.value) : String(each.value)}
                    </div>
                    <p className="text-muted-foreground">
                      {t('fromFile.noField', { type: type.plural, name: each.name })}
                    </p>
                  </div>
                  <RadioGroup
                    aria-label={each.name}
                    className="sm:grid-cols-2"
                    value={unknown.get(each.name)}
                    onValueChange={value => setUnknown(all => new Map(all).set(each.name, value as 'keep' | 'leave'))}
                  >
                    {(['keep', 'leave'] as const).map(choice => (
                      <FieldLabel key={choice} htmlFor={`${id}-${each.name}-${choice}`}>
                        <Field orientation="horizontal">
                          <FieldContent>
                            {choice === 'keep' ? t('fromFile.keep', { name: entry.title }) : t('fromFile.leave')}
                            {choice === 'keep' && (
                              <FieldDescription>
                                {t('fromFile.keepHint', { kind: t(`kinds.${each.kind}`) })}
                              </FieldDescription>
                            )}
                          </FieldContent>
                          <RadioGroupItem id={`${id}-${each.name}-${choice}`} value={choice} />
                        </Field>
                      </FieldLabel>
                    ))}
                  </RadioGroup>
                </div>
              ))}
            </section>
          )}
          {save.error && (
            <p role="alert" className="text-destructive">
              {problemsIn(save.error)
                .map(each => each.message)
                .join(' ')}
            </p>
          )}
        </div>
        <DialogFooter>
          <p className="order-last self-center text-muted-foreground sm:order-first sm:me-auto">
            {open.length ? t('fromFile.choose', { name: row(open[0]!).name }) : t('fromFile.saveHint')}
          </p>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={open.length > 0 || save.isPending} onClick={() => save.mutate()}>
            {t('fromFile.save', { count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Says how one change looks: what it is about, what it was and what it becomes. */
function useRow(entry: Entry, type: EntryType, linked: Linked[]) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const words = useWords()
  const { data: channels = [] } = useChannels()
  const badge = (code: string | undefined) =>
    code && (
      <span className="ms-1.5 rounded-full border px-1.5 py-px text-xs whitespace-nowrap text-muted-foreground">
        {languageName(code)}
      </span>
    )
  const fieldOf = (key: string | undefined) =>
    type.fields.find(each => each.key === key) ?? entry.extra.find(each => each.id === key)
  const value = (field: Kindly, shown: unknown) =>
    shown === undefined || shown === null ? (
      <span className="text-muted-foreground">{t('fromFile.empty')}</span>
    ) : (
      <Value field={field} value={shown} linked={linked} />
    )
  /** Texts that keep some of their words are compared word by word. Anything else is struck out and then given. */
  const between = (field: Kindly, was: unknown, becomes: unknown): ReactNode => {
    const isText =
      field.kind === 'rich_text' ||
      ((field.kind === 'text' || field.kind === 'long_text') &&
        compareWords(String(was ?? ''), String(becomes ?? '')).some(part => !part.how && part.text.trim()))
    if (isText && was !== undefined && becomes !== undefined)
      return (
        <div className="max-h-60 overflow-y-auto">
          <Changed field={field} was={was} now={becomes} linked={linked} />
        </div>
      )
    return (
      <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
        {was !== undefined && <del className="max-h-60 overflow-y-auto">{value(field, was)}</del>}
        {was !== undefined && <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        {becomes === undefined ? (
          value(field, null)
        ) : (
          <ins className="max-h-60 overflow-y-auto">{value(field, becomes)}</ins>
        )}
      </span>
    )
  }
  const item = (each: FileItem | undefined) => {
    if (!each) return undefined
    const field = fieldOf(each.field)
    const said = field ? `${field.name}: ${words(field, each.value, linked)}` : each.text
    return `${fileWhen(each.at, timeZone)} · ${said}`
  }
  const cell = (each: FileCell | undefined) => {
    if (!each) return undefined
    const planned = each.planned
      ? isDay(each.planned)
        ? { day: each.planned }
        : { day: each.planned.slice(0, 10), at: momentAt(each.planned.slice(0, 16), timeZone) }
      : undefined
    const said = !each.going
      ? t('sending.not_going')
      : planned
        ? t('sending.planned', { day: planText(planned, timeZone, t) })
        : t('sending.to_do')
    const label = each.hold ? t('sending.onHold', { label: said }) : said
    return each.text ? `${label} · ${each.text}` : label
  }
  const plainly = (was: string | undefined, becomes: string | undefined) => (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      {was !== undefined && <del>{was}</del>}
      {was !== undefined && becomes !== undefined && (
        <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      )}
      {becomes !== undefined && <ins>{becomes}</ins>}
    </span>
  )
  return (change: FileChange) => {
    const own = badge(change.language)
    switch (change.about) {
      case 'value': {
        const field = type.fields.find(each => each.key === change.field) ?? {
          kind: 'text' as const,
          name: change.field,
          options: [],
        }
        return {
          name: field.name,
          label: (
            <>
              {field.name}
              {own}
            </>
          ),
          was: value(field, change.was),
          becomes: value(field, change.becomes),
          isValue: true,
          body: between(field, change.was, change.becomes),
          sub: change.running
            ? t('fromFile.running', { name: inSentence(field.name) })
            : change.everyLanguage
              ? t('fromFile.everyLanguage')
              : undefined,
        }
      }
      case 'extra': {
        const field = { kind: (change.becomes ?? change.was)!.kind, unit: (change.becomes ?? change.was)!.unit }
        return {
          name: change.name,
          label: change.name,
          was: value(field, change.was?.value),
          becomes: value(field, change.becomes?.value),
          isValue: true,
          body: between(field, change.was?.value, change.becomes ? (change.becomes.value ?? null) : undefined),
          sub: undefined,
        }
      }
      case 'log':
        return {
          name: t('story.title'),
          label: t('story.title'),
          was: item(change.was),
          becomes: item(change.becomes),
          isValue: false,
          body: plainly(item(change.was), item(change.becomes)),
          sub: change.was ? (change.becomes ? undefined : t('fromFile.removed')) : t('fromFile.added'),
        }
      case 'release':
      case 'sent': {
        const channel = channels.find(each => each.id === change.channel)
        const name = channel ? channelName(channel, language(change, type)) : ''
        const shown =
          change.about === 'release'
            ? { was: cell(change.was), becomes: cell(change.becomes) }
            : {
                was: undefined,
                becomes:
                  change.becomes &&
                  t('fromFile.sent', {
                    when: formatMoment({ at: change.becomes.at, zone: timeZone }, timeZone),
                  }),
              }
        return {
          name,
          label: (
            <>
              {name}
              {own}
            </>
          ),
          ...shown,
          isValue: false,
          body: plainly(shown.was, shown.becomes),
          sub: change.about === 'sent' ? (change.becomes?.link ?? undefined) : undefined,
        }
      }
    }
  }
}

const language = (change: FileChange, type: EntryType) => change.language ?? type.language

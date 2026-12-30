// The story of an entry: one timeline of its notes, running values, where it went and its changes.

import { useMutation } from '@tanstack/react-query'
import { EllipsisIcon } from 'lucide-react'
import { type ReactNode, type Ref, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { addDays } from '../../shared/calendar.ts'
import type { Entry, Linked } from '../../shared/entries.ts'
import { localTime } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { LogItem, Said } from '../../shared/log.ts'
import { type Event, type Story, type StoryItem, storyFilters } from '../../shared/story.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import { queries, send } from '../api.ts'
import { todayHere } from '../calendar/days.ts'
import type { FormState } from '../entry/fields.tsx'
import type { InputField } from '../entry/input.tsx'
import { DeleteSaid } from '../entry/trash.tsx'
import { LinkedName, Value } from '../entry/value.tsx'
import { Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { ProblemText } from '../parts/form.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { useMe } from '../screens/shell.tsx'
import {
  formatClock,
  formatDay,
  formatList,
  formatMoment,
  formatShortDay,
  formatTime,
  formatWhen,
  languageName,
} from '../text/format.ts'
import { Formatted } from '../write/formatted.tsx'
import { linksApart } from './links.ts'
import { Say } from './say.tsx'
import { dayAt, together } from './together.ts'

type LoggedField = InputField & { id: string; called: string }

/** Every field whose values can be in the log. Items call those of the type by their key. */
const fieldsOf = (type: EntryType, entry: Entry): LoggedField[] => [
  ...type.fields.filter(each => !each.hidden).map(each => ({ ...each, called: each.key })),
  ...entry.extra.map(each => ({ ...each, many: true, to: [], called: each.id })),
]

/** Every log on screen, after something was added to it or corrected. */
export const refreshLog = () => queries.invalidateQueries({ queryKey: ['log'] })

/** The mark beside each item, in a color for its kind. */
const marks: Record<StoryItem['kind'], string> = {
  note: 'bg-primary',
  reading: 'bg-(--tone)',
  send: 'bg-added',
  plan: 'border-2 border-added',
  stage: 'border-2 border-(--tone) bg-(--tone-soft)',
  edit: 'bg-input',
}

export function Log({
  type,
  entry,
  only: chosen,
  onOnly,
  form,
  onChanged = async () => {},
  place,
}: {
  type: EntryType
  entry: Entry
  /** "note", "went", "changes", the ID of a running field, or nothing for everything. */
  only: string
  onOnly: (only: string) => void
  /** Missing for those who can only look. */
  form?: FormState
  onChanged?: () => Promise<unknown>
  place: Ref<HTMLElement>
}) {
  const { t } = useTranslation()
  const id = useId()
  const fields = fieldsOf(type, entry)
  // Read or written in another language, a note shows its translation there, if someone made one.
  const language = entry.language === type.language ? undefined : entry.language
  // One of its own that stopped running still has the values it got until then.
  const running = fields.filter(
    each => entry.last[each.called] || entry.extra.some(one => one.id === each.id && one.last),
  )
  // What it was narrowed to can be removed meanwhile.
  const kind = storyFilters.find(each => each === chosen)
  const only = kind ?? running.find(each => each.id === chosen)?.id
  const query = new URLSearchParams()
  if (language) query.set('language', language)
  if (only) query.set(kind ? 'kind' : 'field', only)
  const list = useList<StoryItem, Story>('log', `/entries/${entry.id}/story?${query}`, true, true)
  const linked = [...(list.pages?.flatMap(each => each.linked) ?? []), ...(form?.linked ?? entry.linked)]
  const isEmptyLog = list.items?.length === 0
  if (!form && !only && !list.error && (isEmptyLog || !list.items)) return null
  const filters: [string, string][] = [
    ['', t('story.all')],
    ['note', t('story.notes')],
    ...running.map(each => [each.id, each.name] as [string, string]),
    ...(type.sending ? [['went', t('story.went')] as [string, string]] : []),
    ['changes', t('story.changes')],
  ]
  return (
    <section
      ref={place}
      data-slot="story"
      data-tone={type.color}
      aria-labelledby={id}
      className="flex scroll-mt-6 flex-col gap-3 border-t pt-6"
    >
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={id} className="text-lg font-semibold">
          {t('story.title')}
        </h2>
        {/* biome-ignore lint/a11y/useSemanticElements: buttons that each narrow the story */}
        <div role="group" aria-label={t('story.show')} data-slot="story-filters" className="flex flex-wrap gap-1">
          {filters.map(([value, name]) => (
            <Button
              key={value}
              variant="ghost"
              size="sm"
              data-slot="story-filter"
              data-only={value}
              aria-pressed={(only ?? '') === value}
              className="rounded-full border border-border px-3 font-normal text-muted-foreground aria-pressed:border-transparent aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-foreground"
              onClick={() => onOnly(value)}
            >
              {name}
            </Button>
          ))}
        </div>
      </div>
      {form && (
        // Out of sight while the story shows something else than notes, so that a note that isn't finished stays.
        <div hidden={Boolean(only) && only !== 'note'}>
          <Say onSend={form.onAdd} linked={linked} onPicked={form.onPicked} self={entry.id} />
        </div>
      )}
      <ProblemText error={list.error} />
      {list.error && (
        <Button variant="outline" size="sm" className="self-start" onClick={() => list.refetch()}>
          {t('tryAgain')}
        </Button>
      )}
      {isEmptyLog && only && <p className="text-sm text-muted-foreground">{t('story.nothing')}</p>}
      {list.items && !isEmptyLog && (
        // The days are one column, as wide as the longest of them, so that a day never breaks over two lines.
        <ol
          data-slot="story-items"
          className={`grid grid-cols-[minmax(4.5rem,auto)_0.625rem_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[minmax(6rem,auto)_0.625rem_minmax(0,1fr)] ${list.isPlaceholderData ? 'opacity-60' : ''}`}
        >
          {together(list.items).map(each => {
            if (!('item' in each)) return <Happened key={each.id} event={each} type={type} />
            const { item } = each
            return (
              <Item
                key={item.id}
                kind={each.kind}
                entry={entry.id}
                item={item}
                field={fields.find(each => each.called === item.field)}
                linked={linked}
                form={item.from ? undefined : form}
                onChanged={onChanged}
                language={language}
              />
            )
          })}
        </ol>
      )}
      <ShowMore list={list} />
    </section>
  )
}

/** Today or yesterday, by the same clock as the day: the place's for what went out, and otherwise the one here. */
function nearDay(day: string, zone?: string) {
  const today = zone ? dayAt(new Date().toISOString(), zone) : todayHere()
  return day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : undefined
}

/** Such as "3 Dec", with its year when it isn't this one. */
const shortDay = (day: string) => (day.slice(0, 4) === todayHere().slice(0, 4) ? formatShortDay(day) : formatDay(day))

/** One line of the timeline: its day, its mark and what happened. */
function Row({
  kind,
  at,
  zone,
  full,
  children,
  ...props
}: {
  kind: StoryItem['kind']
  at: string
  zone?: string
  /** The whole moment, for those who point at the day. */
  full: string
  children: ReactNode
  ref?: Ref<HTMLLIElement>
  tabIndex?: number
  className?: string
}) {
  const { t } = useTranslation()
  const day = dayAt(at, zone)
  const near = nearDay(day, zone)
  const shown = near ? t(`story.${near}`) : shortDay(day)
  return (
    <li
      data-slot="story-item"
      data-kind={kind}
      {...props}
      className={`col-span-full grid grid-cols-subgrid items-start py-2 text-sm leading-6 outline-none focus-visible:bg-muted/50 ${props.className ?? ''}`}
    >
      <time dateTime={at} title={full} className="whitespace-nowrap text-muted-foreground">
        {shown}
      </time>
      <span aria-hidden data-slot="story-mark" className={`mt-[0.4375rem] size-2.5 rounded-full ${marks[kind]}`} />
      <div className="flex min-w-0 flex-col items-start gap-2">{children}</div>
    </li>
  )
}

/** Who did it, after what they did. */
const By = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span data-slot="story-by" title={title} className="text-muted-foreground">
    {children}
  </span>
)

/** Who a file says wrote or sent it. Who brought the file in shows when it is pointed at. */
function Writer({ name, by, at }: { name: string; by: { name: string }; at: string }) {
  const { t } = useTranslation()
  return (
    <By title={t('fromFile.broughtBy', { name: by.name, when: formatTime(at) })}>
      {t('story.by', { name: t('fromFile.writer', { name }) })}
    </By>
  )
}

function Happened({ event, type }: { event: Event; type: EntryType }) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  // Plans and sends go by the place's clock, as they do where it goes.
  const isPlace = event.kind === 'plan' || event.kind === 'send'
  const full = !isPlace
    ? formatWhen(event.at)
    : event.at.includes('T')
      ? formatMoment({ at: event.at, zone: timeZone }, timeZone)
      : formatDay(event.at)
  // Whoever wrote down that something was sent, on another day than it went out, may not be who sent it.
  const isLater = event.kind === 'send' && dayAt(event.recorded, timeZone) !== dayAt(event.at, timeZone)
  const by = () => {
    if (event.kind === 'send' && event.writer) return <Writer name={event.writer} by={event.by} at={event.recorded} />
    if (event.kind === 'send' && isLater) {
      const day = shortDay(dayAt(event.recorded, timeZone))
      return <By>{t('story.recordedLater', { name: event.by.name, day })}</By>
    }
    return <By>{t('story.by', { name: event.by.name })}</By>
  }
  const what = () => {
    if (event.kind === 'edit') {
      if (event.added) return t('story.added')
      return event.fields.length ? t('story.changed', { fields: formatList(event.fields) }) : t('story.edited')
    }
    if (event.kind === 'stage') {
      const field = type.fields.find(each => each.id === event.field)
      const choice = (id: string | null) => {
        const option = field?.options?.find(each => each.id === id)
        return option?.name
      }
      const was = choice(event.was)
      const now = choice(event.now)
      return t(now ? (was ? 'story.moved' : 'story.started') : 'story.cleared', { field: field?.name, was, now })
    }
    const channel = type.languages
      ? t('story.channelIn', { channel: event.channel, language: languageName(event.language) })
      : event.channel
    // A send that only has a day is kept as noon, and one written down later may be no more exact than that.
    const isOnlyDay = isLater && localTime(event.at, timeZone).endsWith(' 12:00')
    const time = event.at.includes('T') && !isOnlyDay ? formatClock(event.at, timeZone) : undefined
    const said = event.kind === 'plan' ? 'story.planned' : 'story.sent'
    return t(time ? `${said}At` : said, { channel, time })
  }
  return (
    <Row kind={event.kind} at={event.at} {...(isPlace ? { zone: timeZone } : {})} full={full}>
      <p className="break-words">
        {what()} {by()}
      </p>
    </Row>
  )
}

interface ItemProps {
  kind: 'note' | 'reading'
  entry: string
  item: LogItem
  field: LoggedField | undefined
  linked: Linked[]
  form: FormState | undefined
  onChanged: () => Promise<unknown>
  language: string | undefined
}

function Item({ kind, entry, item, field, linked, form, onChanged, language }: ItemProps) {
  const { t } = useTranslation()
  const { access } = useMe()
  const row = useRef<HTMLLIElement>(null)
  // As it was when someone started correcting it, so that the server notices a faster person.
  const [correcting, setCorrecting] = useState<LogItem>()
  const { at, added, removed, earlier, from, writer } = item
  const path = `/entries/${entry}/log/${item.id}`
  const changed = () => Promise.all([refreshLog(), onChanged()])
  // What was clicked is gone by then, so the next place to go on from is the item itself.
  const stay = () => requestAnimationFrame(() => row.current?.focus())
  const move = useMutation({
    mutationFn: (isRemoved: boolean) => (isRemoved ? send('DELETE', path) : send('POST', `${path}/restore`)),
    onSuccess: changed,
    onSettled: stay,
  })
  const names = { time: formatWhen(at), name: writer ?? added.by.name }
  // Written down on another day than it happened. That day is named, because "today" under an older one reads as
  // if it said the other was wrong.
  const written = dayAt(added.at)
  const by = writer ? (
    <Writer name={writer} by={added.by} at={added.at} />
  ) : (
    <By>
      {written === dayAt(at)
        ? t('story.by', { name: added.by.name })
        : t('story.byLater', { name: added.by.name, day: shortDay(written) })}
    </By>
  )
  // What was written elsewhere is here because it links to this one.
  const links = item.links.filter(id => id !== entry)
  const shown = <Content said={{ ...item, links }} field={field} linked={linked} language={language} by={by} />
  return (
    <Row ref={row} tabIndex={-1} kind={kind} at={at} full={formatWhen(at)} className={removed ? 'opacity-70' : ''}>
      {removed ? (
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            {t('log.removedBy', { name: removed.by.name, time: formatTime(removed.at) })}
          </summary>
          <div className="mt-3 flex flex-col items-start gap-2">
            {shown}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={move.isPending} onClick={() => move.mutate(false)}>
                {t('log.restore')}
              </Button>
              {can(access, 'purge') && <DeleteSaid path={path} onDone={changed} />}
            </div>
          </div>
        </details>
      ) : correcting && form ? (
        <div className="flex w-full flex-col gap-2">
          {field && <p className="font-medium">{field.name}</p>}
          <Say
            autoFocus
            {...(field ? { field, label: field.name } : {})}
            before={correcting}
            onSend={said => send('PATCH', path, { ...said, marker: correcting.marker }).then(changed)}
            onSent={() => {
              setCorrecting(undefined)
              stay()
            }}
            onCancel={() => {
              setCorrecting(undefined)
              stay()
            }}
            linked={linked}
            onPicked={form.onPicked}
            self={form.self}
          />
        </div>
      ) : (
        <>
          <div className="flex w-full items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2">{shown}</div>
            {form && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="-my-1 shrink-0 text-muted-foreground"
                      aria-label={t('log.change', names)}
                    />
                  }
                >
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setCorrecting(item)}>{t('log.correct')}</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => move.mutate(true)}>{t('log.remove')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {from && (
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground">
              {t('log.writtenIn')} <LinkedName id={from.id} linked={[from]} />
            </p>
          )}
          {earlier.length > 0 && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">
                {t('log.corrected', { count: earlier.length })}
              </summary>
              <ol className="mt-2 flex flex-col gap-3 border-s-2 ps-3">
                {earlier.map(each => (
                  <li key={each.corrected.at} className="flex flex-col gap-1">
                    <p className="text-muted-foreground">
                      {t('log.before', { name: each.corrected.by.name, time: formatTime(each.corrected.at) })}
                    </p>
                    {each.at !== at && <p>{formatWhen(each.at)}</p>}
                    <Content said={each} field={field} linked={linked} />
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}
      <ProblemText error={move.error} />
    </Row>
  )
}

/** What it says: a value and perhaps a remark, or a note and what it links to. Who said it follows the first line. */
function Content({
  said,
  field,
  linked,
  language,
  by,
}: {
  said: Said
  field: LoggedField | undefined
  linked: Linked[]
  language?: string | undefined
  by?: ReactNode
}): ReactNode {
  const { t } = useTranslation()
  const { value } = said
  const text = translated(said, 'text', language)
  const links = linksApart(said)
  return (
    <>
      {field && (
        <div className={`flex flex-wrap gap-x-2 ${field.kind === 'file' ? 'items-start' : 'items-baseline'}`}>
          {/* The spaces are for those who hear it, since a gap between the parts is only seen. */}
          <span className="font-medium">{t('list.nameOf', { name: field.name })}</span>{' '}
          {isEmpty(value) ? (
            <span className="text-muted-foreground">{t('log.empty')}</span>
          ) : (
            <Value field={field} value={value} linked={linked} />
          )}{' '}
          {by}
        </div>
      )}
      {text &&
        (field ? (
          <p className="max-w-prose break-words whitespace-pre-wrap">{text}</p>
        ) : (
          // A short note has who wrote it beside it, and a long one below it.
          <div className="flex max-w-full flex-wrap items-baseline gap-x-1.5">
            <div className="max-w-full min-w-0">
              <Formatted text={text} linked={linked} />
            </div>{' '}
            {by}
          </div>
        ))}
      {links.length > 0 && (
        <ul className="flex flex-col items-start gap-1">
          {links.map(id => (
            <li key={id} className="max-w-full">
              <LinkedName id={id} linked={linked} />
            </li>
          ))}
        </ul>
      )}
      {!field && !text && by}
    </>
  )
}

// Where an entry goes: a line for each channel in the language being read, or every language at once.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Entry } from '../../shared/entries.ts'
import { type Channel, canPlan, canWriteFor, type Grid, labelOf, takes, untouched } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, queries, send } from '../api.ts'
import { addPill } from '../entry/lines.tsx'
import { asButton, Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { ProblemText } from '../parts/form.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatList, languageName } from '../text/format.ts'
import { ChannelMenu, PlanAll } from './menu.tsx'
import { channelName, gridKey, useChannels } from './read.ts'
import { cellPath } from './work.ts'

export default function SendGrid({
  type,
  entry,
  before,
  reach,
}: {
  type: EntryType
  entry: Entry
  before?: (() => Promise<boolean>) | undefined
  /** A cell whose menu should open, as an item of Next asks. */
  reach?: { cell: string; at: number } | undefined
}) {
  const { t } = useTranslation()
  const id = useId()
  const { access, languages, timeZone } = useMe()
  const [all, setAll] = useState(false)
  const { data: channels = [] } = useChannels()
  const { data: grid, error } = useQuery({
    queryKey: gridKey(entry.id),
    queryFn: () => ask<Grid>(`/entries/${entry.id}/releases`),
  })
  const last = useRef(entry.marker)
  useEffect(() => {
    if (last.current === entry.marker) return
    last.current = entry.marker
    // An edit to a shared field can make the last send out of date.
    void queries.invalidateQueries({ queryKey: gridKey(entry.id) })
    void queries.invalidateQueries({ queryKey: ['sends', entry.id] })
  }, [entry.marker, entry.id])
  const here = entry.language ?? type.language
  // A cell of another language is only in the whole grid.
  useEffect(() => {
    if (reach && !reach.cell.startsWith(`/entries/${entry.id}/releases/${here}/`)) setAll(true)
  }, [reach, entry.id, here])
  const rows = type.languages ? [here, ...languages.filter(each => each !== here)] : [type.language]
  const many = rows.length > 1
  const shown = (grid?.channels ?? []).flatMap(id => channels.filter(each => each.id === id))
  const mayPlan = canPlan(access, type.level)
  const mayWrite = canWriteFor(type.level)
  const isWritten = (code: string) => code === type.language || (entry.translated ?? []).includes(code)
  if (!grid) return <ProblemText error={error} />
  const releaseOf = (language: string, channel: string) =>
    grid.releases.find(each => each.language === language && each.channel === channel) ?? untouched(language, channel)
  const waiting = rows.filter(
    code =>
      !isWritten(code) &&
      shown.some(channel => {
        const release = releaseOf(code, channel.id)
        return takes(channel, code) && release.planned && !release.text
      }),
  )

  const menu = (code: string, channel: Channel, align?: 'start') => {
    const release = releaseOf(code, channel.id)
    const cell = { entry: entry.id, channel, release }
    const title = many
      ? t('sending.cellTitle', { channel: channelName(channel), language: languageName(code) })
      : channelName(channel)
    return (
      <ChannelMenu
        {...cell}
        title={title}
        label={labelOf(release, { written: isWritten(code), zone: timeZone })}
        mayPlan={mayPlan}
        mayWrite={mayWrite}
        before={before}
        reach={reach?.cell === cellPath(cell) ? reach.at : undefined}
        align={align}
      />
    )
  }
  /** Every channel of a language at once, once there is more than one to plan. */
  const planLanguage = (code: string, children: ReactNode) => {
    const going = shown.filter(each => takes(each, code) && releaseOf(code, each.id).going)
    if (!mayPlan || going.length < 2) return undefined
    const names = going.map(each => channelName(each))
    return (
      <PlanAll
        entry={entry.id}
        releases={going.map(each => releaseOf(code, each.id))}
        title={many ? t('planning.everyIn', { language: languageName(code) }) : t('planning.every')}
        names={names}
        done={day => t('planning.plannedThese', { names: formatList(names), day })}
      >
        {children}
      </PlanAll>
    )
  }
  /** One channel in every language at once. */
  const planChannel = (channel: Channel) => {
    const going = rows.filter(code => takes(channel, code) && releaseOf(code, channel.id).going)
    if (!mayPlan || going.length < 2) return undefined
    const name = channelName(channel)
    return (
      <PlanAll
        entry={entry.id}
        releases={going.map(code => releaseOf(code, channel.id))}
        title={t('planning.everyLanguage', { name })}
        names={going.map(code => languageName(code))}
        done={day => t('planning.plannedEvery', { name, day })}
      >
        {name}
      </PlanAll>
    )
  }
  const available = shown.filter(each => takes(each, here))

  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1">
        <h2 id={id} className="font-medium">
          {t('sending.title')}
        </h2>
        {!all &&
          available.length > 0 &&
          (planLanguage(here, many ? languageName(here) : t('planning.planAll')) ??
            (many && <span className="text-sm text-muted-foreground">{languageName(here)}</span>))}
        {many && shown.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="ms-auto text-muted-foreground"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? t('planning.showOne', { language: languageName(here) }) : t('planning.allLanguages')}
          </Button>
        )}
      </div>
      {waiting.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('planning.unwritten', { languages: formatList(waiting.map(code => languageName(code))) })}
        </p>
      )}
      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">{t('sending.none')}</p>
          {can(access, 'types') && mayWrite && (
            <Link to="/types/$id" params={{ id: type.id }} {...asButton({ variant: 'outline', size: 'sm' })}>
              {t('sending.chooseChannels', { name: type.plural })}
            </Link>
          )}
        </div>
      ) : all ? (
        <div className="-mx-1.5 overflow-x-auto">
          <table data-slot="send-grid" className="w-full text-sm">
            <thead>
              <tr>
                <td />
                {shown.map(channel => (
                  <th key={channel.id} scope="col" className="px-1.5 py-1 text-start font-medium">
                    {planChannel(channel) ?? channelName(channel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(code => (
                <tr key={code} className="border-t border-border">
                  <th scope="row" className="px-1.5 py-1 text-start font-medium whitespace-nowrap">
                    {planLanguage(code, languageName(code)) ?? languageName(code)}
                  </th>
                  {shown.map(channel => (
                    <td key={channel.id} className="py-0.5 align-top">
                      {takes(channel, code) ? (
                        menu(code, channel, 'start')
                      ) : (
                        <span className="px-1.5 text-muted-foreground">{t('sending.notTaken')}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : available.length ? (
        <div data-slot="channel-lines" className="grid grid-cols-1 gap-x-8 @lg:grid-cols-2 @3xl:grid-cols-3">
          {available.map(channel => (
            <div
              key={channel.id}
              data-slot="field-line"
              data-kind="channel"
              className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-x-3 border-b border-border py-1.5"
            >
              <span data-slot="field-line-name" className="min-w-0 text-sm break-words text-muted-foreground">
                {channelName(channel)}
              </span>
              {menu(here, channel)}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('sending.notTaken')}</p>
      )}
      {mayPlan && <AddChannel entry={entry.id} type={type} rows={rows} grid={grid} />}
    </section>
  )
}

/** Gives one entry a channel that its type doesn't usually have. */
function AddChannel({ entry, type, rows, grid }: { entry: string; type: EntryType; rows: string[]; grid: Grid }) {
  const { t } = useTranslation()
  const { data: channels = [] } = useChannels()
  const others = channels.filter(
    each => !each.removed && !grid.channels.includes(each.id) && rows.some(code => takes(each, code)),
  )
  const add = useMutation({
    mutationFn: async (channel: Channel) => {
      const language = rows.find(each => takes(channel, each)) ?? type.language
      await send('PATCH', `/entries/${entry}/releases/${language}/${channel.id}`, { marker: 0 })
    },
    onSettled: () => queries.invalidateQueries({ queryKey: gridKey(entry) }),
  })
  if (!others.length) return null
  return (
    <div className="flex flex-col items-start gap-2 pt-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<button type="button" data-slot="add-channel" className={addPill} disabled={add.isPending} />}
        >
          <PlusIcon aria-hidden className="size-3.5" />
          {t('sending.alsoTo')}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-48">
          {others.map(each => (
            <DropdownMenuItem key={each.id} onClick={() => add.mutate(each)}>
              {channelName(each)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ProblemText error={add.error} />
    </div>
  )
}

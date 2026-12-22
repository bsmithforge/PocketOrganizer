// Show the language being read first. Other languages are one click away.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Entry } from '../../shared/entries.ts'
import { canPlan, canWriteFor, type Grid, labelOf, takes, untouched } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, queries, send } from '../api.ts'
import { asButton, Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { useMe } from '../screens/shell.tsx'
import { languageName } from '../text/format.ts'
import { Cell } from './cell.tsx'
import { labelText } from './label.ts'
import { Plan } from './plan.tsx'
import { channelName, gridKey, useChannels } from './read.ts'

export default function SendGrid({
  type,
  entry,
  before,
}: {
  type: EntryType
  entry: Entry
  before?: () => Promise<boolean>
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
  const rows = type.languages ? [here, ...languages.filter(each => each !== here)] : [type.language]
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
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-2">
        <h2 id={id} className="me-auto font-medium">
          {t('sending.title')}
        </h2>
        {rows.length > 1 && shown.length > 0 && (
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('planning.showOne', { language: languageName(here) }) : t('planning.allLanguages')}
          </Button>
        )}
      </div>
      {waiting.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('planning.unwritten', { languages: waiting.map(code => languageName(code)).join(', ') })}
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
      ) : (
        <div data-slot="send-grid" className="text-sm">
          {(all ? rows : [here]).map(code => {
            const available = shown.filter(each => takes(each, code))
            const eligible = available.filter(each => releaseOf(code, each.id).going)
            const rowName = rows.length > 1 ? languageName(code) : ''
            const title = rowName ? t('planning.planAllIn', { language: rowName }) : t('planning.planAll')
            return (
              <div key={code}>
                {(rowName || (mayPlan && eligible.length > 1)) && (
                  <div className="flex min-h-7 items-center justify-between">
                    {mayPlan && eligible.length ? (
                      <Plan
                        title={title}
                        entry={entry.id}
                        releases={eligible.map(channel => releaseOf(code, channel.id))}
                        names={eligible.map(channel => channelName(channel))}
                      >
                        {title}
                      </Plan>
                    ) : (
                      <span className="font-medium">{rowName}</span>
                    )}
                  </div>
                )}
                {!available.length && <p className="text-muted-foreground">{t('sending.notTaken')}</p>}
                {available.map(channel => {
                  const release = releaseOf(code, channel.id)
                  const label = labelOf(release, { written: isWritten(code), zone: timeZone })
                  const said = labelText(label, timeZone, t)
                  const others = rows
                    .filter(each => takes(channel, each))
                    .map(each => releaseOf(each, channel.id))
                    .filter(each => each.going)
                  return (
                    <Cell
                      key={channel.id}
                      entry={entry.id}
                      channel={channel}
                      release={release}
                      label={label}
                      said={said}
                      rowName={rowName}
                      mayPlan={mayPlan}
                      mayWrite={mayWrite}
                      before={before}
                      others={others}
                    />
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
      {mayPlan && <AddChannel entry={entry.id} type={type} rows={rows} grid={grid} />}
    </section>
  )
}

/** Gives one entry a channel that its type doesn't usually have. */
function AddChannel({ entry, type, rows, grid }: { entry: string; type: EntryType; rows: string[]; grid: Grid }) {
  const { t } = useTranslation()
  const { data: channels = [] } = useChannels()
  const [picked, setPicked] = useState('')
  const others = channels.filter(
    each => !each.removed && !grid.channels.includes(each.id) && rows.some(code => takes(each, code)),
  )
  const add = useMutation({
    mutationFn: async () => {
      const channel = others.find(each => each.id === picked)!
      const language = rows.find(each => takes(channel, each)) ?? type.language
      await send('PATCH', `/entries/${entry}/releases/${language}/${channel.id}`, { marker: 0 })
    },
    onSuccess: () => setPicked(''),
    onSettled: () => queries.invalidateQueries({ queryKey: gridKey(entry) }),
  })
  if (!others.length) return null
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label={t('sending.addChannel')}
          className="w-auto min-w-40"
          value={picked}
          onChange={({ target }) => {
            add.reset()
            setPicked(target.value)
          }}
        >
          <option value="">{t('sending.addChannel')}</option>
          {others.map(each => (
            <option key={each.id} value={each.id}>
              {channelName(each)}
            </option>
          ))}
        </Select>
        <Button variant="outline" size="sm" disabled={!picked || add.isPending} onClick={() => add.mutate()}>
          {t('sending.addChannelButton')}
        </Button>
      </div>
      <ProblemText error={add.error} />
    </div>
  )
}

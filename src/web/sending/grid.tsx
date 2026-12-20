// Where an entry goes: a row for each language, and a column for each channel. Loads only for types
// with Sending.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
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
import { channelName, useChannels } from './read.ts'

export const gridKey = (entry: string) => ['releases', entry]

export default function SendGrid({ type, entry }: { type: EntryType; entry: Entry }) {
  const { t } = useTranslation()
  const id = useId()
  const { access, languages, timeZone } = useMe()
  const { data: channels = [] } = useChannels()
  const { data: grid } = useQuery({
    queryKey: gridKey(entry.id),
    queryFn: () => ask<Grid>(`/entries/${entry.id}/releases`),
  })
  const rows = type.languages ? [type.language, ...languages.filter(each => each !== type.language)] : [type.language]
  const shown = (grid?.channels ?? []).flatMap(id => channels.filter(each => each.id === id))
  const mayPlan = canPlan(access, type.level)
  const mayWrite = canWriteFor(type.level)
  const isWritten = (code: string) => code === type.language || (entry.translated ?? []).includes(code)
  if (!grid) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t pt-6">
      <h2 id={id} className="font-medium">
        {t('sending.title')}
      </h2>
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
        <div className="overflow-x-auto">
          <table data-slot="send-grid" className="text-sm">
            <thead>
              <tr>
                {rows.length > 1 && <td />}
                {shown.map(channel => (
                  <th key={channel.id} scope="col" className="px-2 pb-1 text-start font-medium break-words">
                    {channelName(channel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(code => (
                <tr key={code} className="border-t">
                  {rows.length > 1 && (
                    <th scope="row" className="py-1 pe-3 text-start font-normal text-muted-foreground">
                      {languageName(code)}
                    </th>
                  )}
                  {shown.map(channel => {
                    if (!takes(channel, code))
                      return <td key={channel.id} aria-label={t('sending.notTaken')} className="px-2" />
                    const release =
                      grid.releases.find(each => each.language === code && each.channel === channel.id) ??
                      untouched(code, channel.id)
                    const label = labelOf(release, { written: isWritten(code), zone: timeZone })
                    const said = labelText(label, timeZone, t)
                    return (
                      <td key={channel.id} className="px-0.5 py-0.5 align-top">
                        {/* Those who can only look open a cell to see what went out. */}
                        {mayPlan || mayWrite || release.sent ? (
                          <Cell
                            entry={entry.id}
                            type={type}
                            channel={channel}
                            release={release}
                            label={label}
                            said={said}
                            rowName={rows.length > 1 ? languageName(code) : ''}
                            mayPlan={mayPlan}
                            mayWrite={mayWrite}
                          />
                        ) : (
                          <span
                            data-label={label.is}
                            className="block min-w-24 px-2 py-1 data-[label=due]:font-semibold data-[label=not_going]:text-muted-foreground"
                          >
                            {said}
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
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
  const others = channels.filter(each => !each.removed && !grid.channels.includes(each.id))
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

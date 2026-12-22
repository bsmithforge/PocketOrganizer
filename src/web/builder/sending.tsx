// Whether the entries of a type are sent somewhere, and where they usually go.

import { PlusIcon, XIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Problem } from '../../shared/errors.ts'
import { sharedFirst } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { Reorder } from '../parts/reorder.tsx'
import { Select } from '../parts/select.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { ChannelDialog } from '../sending/channels.tsx'
import { useChannels } from '../sending/read.ts'
import { formatDate } from '../text/format.ts'
import { type Draft, type DraftChannel, moved } from './draft.ts'
import { BuilderSection } from './section.tsx'

export function TypeSending({
  draft,
  saved,
  problems,
  onChange,
}: {
  draft: Draft
  /** The type as it was saved, if it was. */
  saved?: EntryType | undefined
  problems: Problem[]
  onChange: (change: Partial<Draft>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { data: channels = [] } = useChannels()
  const [picked, setPicked] = useState('')
  const chosen = draft.channels
  const nameOf = (channel: string) => channels.find(each => each.id === channel)?.name ?? ''
  const others = channels.filter(each => !each.removed && !chosen.some(one => one.id === each.id))
  // Only entries that are there already can be left without a new channel.
  const earlier = saved?.entries ?? 0
  const setChannels = (next: DraftChannel[]) => onChange({ channels: next })
  const add = (channel: string) => setChannels([...chosen, { id: channel, since: 'new', added: true }])
  const change = (channel: DraftChannel, since: string | null) =>
    setChannels(chosen.map(each => (each === channel ? { ...each, since } : each)))
  const summary = draft.sending
    ? chosen
        .map(each => nameOf(each.id))
        .filter(Boolean)
        .join(', ') || t('type.noChannels')
    : t('type.off')
  return (
    <BuilderSection label={t('type.sending')} summary={summary} className="max-w-xl">
      <SwitchRow
        label={t('type.sending')}
        hint={t('type.sendingHint')}
        checked={draft.sending}
        // A type that starts sending sends what it has, unless it chose what to share before.
        onChange={sending =>
          onChange({
            sending,
            ...(sending && !draft.fields.some(each => each.shared)
              ? { fields: draft.fields.map(each => ({ ...each, shared: sharedFirst(each.kind, true) })) }
              : {}),
          })
        }
      />
      {draft.sending && (
        <div className="flex flex-col items-start gap-3">
          <div className="flex flex-col gap-1">
            <span id={`${id}-label`} className="text-sm font-medium">
              {t('type.channels')}
            </span>
            <p className="text-sm text-muted-foreground">{t('type.channelsHint')}</p>
          </div>
          <Reorder
            items={chosen}
            nameOf={each => nameOf(each.id)}
            onMove={(from, to) => setChannels(moved(chosen, from, to))}
            className="flex w-full flex-col gap-1.5 empty:hidden"
          >
            {(channel, handle) => {
              const name = nameOf(channel.id)
              return (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-card py-1">
                  {handle}
                  <span className="min-w-0 flex-1 basis-32 text-sm font-medium break-words">{name}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('type.removeChannel', { name })}
                    onClick={() => setChannels(chosen.filter(each => each !== channel))}
                  >
                    <XIcon />
                  </Button>
                  {channel.added && earlier > 0 && (
                    <label className="flex basis-full items-center gap-2 ps-8 text-sm text-muted-foreground">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={channel.since === null}
                        onChange={({ target }) => change(channel, target.checked ? null : 'new')}
                      />
                      {t('type.channelForAll', { count: earlier })}
                    </label>
                  )}
                  {!channel.added && channel.since && (
                    <span className="flex basis-full flex-wrap items-center gap-x-2 ps-8 text-sm text-muted-foreground">
                      {t('type.channelSince', { day: formatDate(channel.since) })}
                      <Button variant="link" size="sm" className="h-auto p-0" onClick={() => change(channel, null)}>
                        {t('type.channelForEarlier')}
                      </Button>
                    </span>
                  )}
                </div>
              )
            }}
          </Reorder>
          {others.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label={t('type.addChannel')}
                className="w-auto min-w-40"
                value={picked}
                onChange={({ target }) => setPicked(target.value)}
              >
                <option value="">{t('type.chooseChannel')}</option>
                {others.map(each => (
                  <option key={each.id} value={each.id}>
                    {each.name}
                  </option>
                ))}
              </Select>
              <Button
                variant="outline"
                disabled={!picked}
                onClick={() => {
                  add(picked)
                  setPicked('')
                }}
              >
                {t('type.addChannelButton')}
              </Button>
            </div>
          )}
          <ChannelDialog
            trigger={
              <Button variant="outline" size="sm">
                <PlusIcon data-icon="inline-start" />
                {t('channels.add')}
              </Button>
            }
            onSaved={channel => add(channel.id)}
          />
          <FieldError errors={problems.map(each => ({ message: problemText(t, each) }))} />
        </div>
      )}
    </BuilderSection>
  )
}

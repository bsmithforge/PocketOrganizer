// The places entries are sent, such as a blog or a social network. The list only shows once a type
// sends, or there is a channel. Before that, someone adds one where they switch Sending on for a type.

import { useMutation } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Channel } from '../../shared/sending.ts'
import { useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useMe } from '../screens/shell.tsx'
import { ChannelDialog, saveChannel, useTakes } from '../sending/channels.tsx'
import { useChannels } from '../sending/read.ts'

/** Whether the list is shown in the settings. */
export function useHasChannels() {
  const { access } = useMe()
  const may = can(access, 'types')
  const { data: types = [] } = useTypes()
  const { data: channels = [] } = useChannels(may)
  return may && (channels.length > 0 || types.some(each => each.sending))
}

export function ChannelList() {
  const { t } = useTranslation()
  const id = useId()
  const { data: channels = [] } = useChannels()
  const toggle = useMutation({
    mutationFn: (channel: Channel) => saveChannel({ removed: !channel.removed }, channel),
  })
  const shown = channels.filter(each => !each.removed)
  const removed = channels.filter(each => each.removed)
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t pt-8">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-lg font-medium">
          {t('channels.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('channels.hint')}</p>
      </div>
      {shown.length > 0 && (
        <ul {...panel('list', 'max-w-xl')}>
          {shown.map(channel => (
            <Row key={channel.id} channel={channel}>
              <ChannelDialog
                channel={channel}
                trigger={
                  <Button variant="outline" size="sm" aria-label={t('channels.change', { name: channel.name })}>
                    {t('channels.changeButton')}
                  </Button>
                }
              />
              <Button
                variant="outline"
                size="sm"
                data-remove
                disabled={toggle.isPending}
                aria-label={t('channels.remove', { name: channel.name })}
                onClick={() => toggle.mutate(channel)}
              >
                {t('channels.removeButton')}
              </Button>
            </Row>
          ))}
        </ul>
      )}
      <ChannelDialog
        trigger={
          <Button variant="outline" className="self-start">
            {t('channels.add')}
          </Button>
        }
      />
      {removed.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t('channels.removed')}</h3>
          <p className="text-sm text-muted-foreground">{t('channels.removedHint')}</p>
          <ul {...panel('list', 'max-w-xl')}>
            {removed.map(channel => (
              <Row key={channel.id} channel={channel}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={toggle.isPending}
                  aria-label={t('channels.bringBack', { name: channel.name })}
                  onClick={() => toggle.mutate(channel)}
                >
                  {t('channels.bringBackButton')}
                </Button>
              </Row>
            ))}
          </ul>
        </div>
      )}
      <ProblemText error={toggle.error} />
    </section>
  )
}

function Row({ channel, children }: { channel: Channel; children: React.ReactNode }) {
  const { t } = useTranslation()
  const takes = useTakes(channel)
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm">
      <span className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="font-medium break-words">{channel.name}</span>
        {(takes || !channel.formatted) && (
          <span className="text-muted-foreground">
            {[takes && t('channels.only', { languages: takes }), !channel.formatted && t('channels.plain')]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </span>
      <span className="flex gap-1">{children}</span>
    </li>
  )
}

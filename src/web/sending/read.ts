// Reading the channels of the place. Apart from their dialog, because lists need only this.

import { useQuery } from '@tanstack/react-query'
import type { List } from '../../shared/people.ts'
import type { Channel } from '../../shared/sending.ts'
import { translated } from '../../shared/translations.ts'
import { ask } from '../api.ts'

/** Every channel, also those that were removed, in the order they were added. */
export const useChannels = (enabled = true) =>
  useQuery({
    queryKey: ['channels'],
    queryFn: () => ask<List<Channel>>('/channels'),
    select: ({ items }) => items,
    enabled,
  })

export const channelName = (channel: Channel, language?: string) => translated(channel, 'name', language)

/** Where an entry goes. Its page and its card read it the same way. */
export const gridKey = (entry: string) => ['releases', entry]

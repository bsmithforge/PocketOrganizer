// A change to one release can change a plan, a label on a list and the entry's story.

import type { Channel, Release } from '../../shared/sending.ts'
import { queries } from '../api.ts'

export interface Cell {
  entry: string
  channel: Channel
  release: Release
}

export const cellPath = ({ entry, channel, release }: Cell) =>
  `/entries/${entry}/releases/${release.language}/${channel.id}`
export const sendsKey = ({ entry, channel, release }: Cell) => ['sends', entry, release.language, channel.id]

export const refresh = (entry: string) =>
  Promise.all([
    queries.invalidateQueries({ queryKey: ['releases', entry] }),
    queries.invalidateQueries({ queryKey: ['sends', entry] }),
    ...['entries', 'log', 'calendar', 'to-send'].map(key => queries.invalidateQueries({ queryKey: [key] })),
  ])

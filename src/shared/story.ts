import type { Trace } from './entries.ts'
import type { Log, LogItem } from './log.ts'

export const storyKinds = ['note', 'reading', 'edit', 'stage', 'send', 'plan'] as const
export type StoryKind = (typeof storyKinds)[number]

export type Event = Trace & { id: string } & (
    | { kind: 'edit'; fields: string[] }
    | { kind: 'stage'; field: string; was: string | null; now: string | null }
    | { kind: 'send' | 'plan'; channel: string; language: string }
  )

export type StoryItem = { kind: 'note' | 'reading'; item: LogItem } | Event

export interface Story extends Omit<Log, 'items'> {
  items: StoryItem[]
}

import type { Trace } from './entries.ts'
import type { Log, LogItem } from './log.ts'

export const storyKinds = ['note', 'reading', 'edit', 'stage', 'send', 'plan'] as const
export type StoryKind = (typeof storyKinds)[number]

/** What a story can be narrowed to: one kind, where it went (sends and plans), or changes (edits and stages). */
export const storyFilters = [...storyKinds, 'went', 'changes'] as const
export type StoryFilter = (typeof storyFilters)[number]

const together: Partial<Record<StoryFilter, StoryKind[]>> = { went: ['send', 'plan'], changes: ['edit', 'stage'] }
export const isShown = (filter: StoryFilter | undefined, kind: StoryKind) =>
  !filter || filter === kind || (together[filter]?.includes(kind) ?? false)

export type Event = Trace & { id: string } & (
    | { kind: 'edit'; fields: string[]; added?: true }
    | { kind: 'stage'; field: string; was: string | null; now: string | null }
    | { kind: 'plan'; channel: string; language: string }
    /** "at" is when it went out and "recorded" when that was written down, by "by". See Send for "writer". */
    | { kind: 'send'; channel: string; language: string; recorded: string; writer?: string }
  )

export type StoryItem = { kind: 'note' | 'reading'; item: LogItem } | Event

export interface Story extends Omit<Log, 'items'> {
  items: StoryItem[]
}

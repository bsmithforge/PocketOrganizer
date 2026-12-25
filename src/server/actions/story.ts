// The entry's story. Merge the ordered parts before naming links or fetching files for the page.

import { momentAt } from '../../shared/fields/date.ts'
import { takes } from '../../shared/sending.ts'
import {
  type Event,
  isShown,
  type Story,
  type StoryFilter,
  type StoryItem,
  type StoryKind,
} from '../../shared/story.ts'
import { translated } from '../../shared/translations.ts'
import { levelFor, type Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import { inMain, mainLanguage } from '../data/languages.ts'
import { type LogPlace, readLog, type StoredItem } from '../data/log.ts'
import { listChannels } from '../data/sending.ts'
import { storyPlans, storySends } from '../data/story.ts'
import type { Tools } from '../tools.ts'
import { openEntry, seenTypes } from './entries.ts'
import { openedHistory } from './history.ts'
import { findField, showItems } from './log.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'
import { codeOf, keyOf, rowsOf } from './sending.ts'

interface Request extends Page {
  kind?: StoryFilter | undefined
  field?: string | undefined
  language?: string | undefined
}

type Opened = Awaited<ReturnType<typeof openEntry>>
type Part = { at: string; id: string; event: Event } | StoredItem
const order = (a: Pick<Part, 'at' | 'id'>, b: Pick<Part, 'at' | 'id'>) =>
  a.at === b.at ? (a.id < b.id ? 1 : a.id === b.id ? 0 : -1) : a.at < b.at ? 1 : -1

function placeOf(asked: Request): LogPlace | undefined {
  const { after } = readPage(asked)
  if (!after) return
  const [at, last] = after
  if (after.length !== 2 || typeof at !== 'string' || typeof last !== 'string') throw wrongPlace()
  return [at, last]
}

export async function storyOf({ db }: Tools, person: Person, id: string, asked: Request): Promise<Story> {
  const opened = await openEntry(db, person, id, 'view', asked.language)
  const { type, entry } = opened
  const { kind, field, limit } = asked
  const after = placeOf(asked)
  const only = field !== undefined ? findField(type, entry, field).id : kind === 'note' ? null : undefined
  const show = (what: StoryKind) => isShown(kind, what) && (!field || what === 'reading')
  const parts: Part[] = []
  const add = (event: Event, at = event.at) => {
    const part = { id: event.id, at, event }
    if (!after || order(part, { at: after[0], id: after[1] }) > 0) parts.push(part)
  }
  if (show('note') || show('reading')) {
    const found = await readLog(db, person.brand.id, id, {
      only,
      readings: kind === 'reading',
      hidden: type.fields.filter(each => each.hidden).map(each => each.id),
      seen: seenTypes(person),
      removed: levelFor(person, entry.type) === 'edit',
      after,
      limit: limit + 1,
    })
    parts.push(...found)
  }
  // History is bounded by the place's retention setting. Use the same visibility rules as its own page.
  if (show('edit') || show('stage')) {
    const stages = new Set(type.fields.filter(each => each.steps && each.kind === 'choice').map(each => each.id))
    for (const { id, by, at, since, changes, kind } of await versionsOf(db, person, opened)) {
      if (kind === 'aside') continue
      // Who added it is in the story, rather than at the foot of the page. What they wrote in the next 30 minutes is
      // part of the same version, which ends later, but the entry was added when it began.
      if (kind === 'added') {
        if (show('edit')) add({ id, by, at: since, kind: 'edit', fields: [], added: true })
        continue
      }
      const fields: string[] = []
      for (const change of changes) {
        if (!stages.has(change.id)) fields.push(change.name)
        else if (show('stage'))
          add({
            kind: 'stage',
            id: `${id}-${change.id}`,
            by,
            at,
            field: change.id,
            was: typeof change.was === 'string' ? change.was : null,
            now: typeof change.now === 'string' ? change.now : null,
          })
      }
      if (show('edit') && (fields.length || !changes.length)) add({ id, by, at, kind: 'edit', fields })
    }
  }
  if (type.sending && (show('send') || show('plan'))) await sending(db, person, opened, show, add, after, limit + 1)

  const page = parts.sort(order).slice(0, limit)
  const end = page.at(-1)
  const logs = page.filter((each): each is StoredItem => !('event' in each))
  const shown = await showItems(db, person, type, entry, logs)
  const items = new Map(shown.items.map(each => [each.id, each]))
  return {
    ...shown,
    items: page.flatMap((each): StoryItem[] => {
      if ('event' in each) return [each.event]
      const item = items.get(each.id)
      return item ? [{ kind: each.field ? 'reading' : 'note', item }] : []
    }),
    next: parts.length > limit && end ? writePlace([end.at, end.id]) : null,
  }
}

/**
 * In another language, its own versions, and those of the first language that changed what every language
 * shares, such as a stage, with when the entry was added. What the first language wrote for itself isn't part of it.
 */
async function versionsOf(db: Database, person: Person, opened: Opened) {
  const { items } = await openedHistory(db, person, opened)
  const { at } = opened
  if (at.key === mainLanguage) return items
  const first = await openedHistory(db, person, { ...opened, entry: opened.main, at: inMain })
  const shared = first.items
    .map(item => ({ ...item, changes: item.changes.filter(each => !at.varies.includes(each.id)) }))
    .filter(item => item.kind === 'added' || item.changes.length)
  return [...items, ...shared]
}

async function sending(
  db: Database,
  person: Person,
  { type, entry, at }: Opened,
  show: (kind: StoryKind) => boolean,
  add: (event: Event, at?: string) => void,
  after: LogPlace | undefined,
  limit: number,
) {
  const brand = person.brand.id
  const all = await listChannels(db, brand)
  const channels = all.filter(each => !each.removed)
  const rows = rowsOf(person, type)
    .map(language => ({
      key: keyOf(type, language),
      channels: channels.filter(each => takes(each, language)).map(each => each.id),
    }))
    .filter(each => each.channels.length)
  if (!rows.length) return
  const name = (id: string) => translated(channels.find(each => each.id === id)!, 'name', codeOf(type, at.key))
  if (show('send')) {
    const sends = await storySends(db, brand, entry.id, rows, after, limit)
    for (const each of sends)
      add({
        kind: 'send',
        id: each.id,
        at: each.at,
        by: { id: each.added_by, name: each.name },
        channel: name(each.channel_id),
        language: codeOf(type, each.language),
      })
  }
  if (show('plan')) {
    const plans = await storyPlans(
      db,
      brand,
      entry.id,
      rows.map(each => each.key),
    )
    for (const each of plans) {
      if (!rows.some(row => row.key === each.language && row.channels.includes(each.channel_id))) continue
      add(
        {
          kind: 'plan',
          id: `${each.channel_id}-${each.language}`,
          at: each.planned_at ?? each.planned_on!,
          by: { id: each.changed_by, name: each.name },
          channel: name(each.channel_id),
          language: codeOf(type, each.language),
        },
        each.planned_at ?? momentAt(`${each.planned_on} 12:00`, person.brand.timeZone),
      )
    }
  }
}

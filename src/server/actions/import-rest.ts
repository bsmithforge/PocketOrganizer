// What the preview reads of a new entry's file besides the values of its type: its fields of its own, its log and
// where it goes. Each is read as bringing it in reads it, so that what would be refused shows on its line before
// anything comes in. What they look up is asked for once, for all of them.

import type { Linked } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import type { Channel } from '../../shared/sending.ts'
import type { Person } from '../access.ts'
import type { Database } from '../data/database.ts'
import type { StoredEntry } from '../data/entries.ts'
import { blankEntry } from '../data/many.ts'
import { listChannels } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { FileParts } from '../markdown/form.ts'
import { ownShape } from '../markdown/shape.ts'
import type { Context } from '../markdown/values.ts'
import { few } from '../markdown/yaml.ts'
import type { LookUp } from './entry-check.ts'
import { compare, type Planned } from './file-compare.ts'
import { filesFor } from './files.ts'
import { check as checkSaying, fieldsOf, type SayingInput } from './log.ts'
import { rowsOf } from './sending.ts'

export interface RestOf {
  entry: { id: string; key: string }
  type: StoredType
  parts: FileParts
  context: Context
  /** Whether it is the file of the first language, which holds what every language shares. */
  first: boolean
  /** Where each mistake goes, on the line of the file it is about. */
  mistake: (problem: Problem) => void
}

/** The values of the type's fields are checked with the rest of the preview. */
const isRest = (problem: Problem) => !problem.field || /^(log|extra|releases)\b/.test(problem.field)

/**
 * Reads each file against an entry with nothing yet, then checks each note as the log's own save does. Hidden and
 * missing get the same words, since only what this person may see is looked up. `linked` holds what the preview looked
 * up and every entry about to come in, `coming` the files the zip brings, and `toBe` the channels it adds.
 */
export async function checkRest(
  db: Database,
  person: Person,
  all: RestOf[],
  { linked, coming, toBe }: { linked: Map<string, Linked>[]; coming: Set<string>; toBe: Channel[] },
  pause: () => Promise<void>,
) {
  const now = new Date().toISOString()
  const by = { id: person.id, name: person.name }
  const channels = all.some(each => each.parts.releases) ? [...(await listChannels(db, person.brand.id)), ...toBe] : []
  const read: { rest: RestOf; planned: Planned[] }[] = []
  for (const rest of all) {
    await pause()
    const { entry, type, parts, context, first, mistake } = rest
    const blank = blankEntry({ id: entry.id, type: type.id, key: entry.key }, by, now)
    const theirs = type.sending && rowsOf(person, type).includes(context.code) ? channels : []
    const compared = await compare(db, {
      ...{ person, type, entry: blank, file: parts, context, items: [], channels: theirs },
      part: {
        ...{ shape: ownShape, entry, fields: type.fields, holdsShared: first, channels: theirs, context },
        type: { key: type.key, languages: type.languages, fields: type.fields },
      },
      now: { values: {}, extra: [], log: [], cells: [] },
      own: [],
      bringing: true,
      notesLater: true,
      pause,
    })
    const found = few(compared.mistakes.filter(isRest))
    for (const each of found) mistake(each)
    if (!found.length) read.push({ rest, planned: compared.planned })
  }

  // The files their notes name that are here already. Those coming in the zip are in `coming`.
  const asked = new Set<string>()
  for (const { planned } of read)
    for (const { steps } of planned)
      for (const step of steps)
        if ('add' in step && Array.isArray(step.add.value))
          for (const id of step.add.value) if (typeof id === 'string' && !coming.has(id)) asked.add(id)
  const may = new Set(coming)
  const ids = [...asked]
  for (let i = 0; i < ids.length; i += 1000)
    for (const id of await filesFor(db, person, ids.slice(i, i + 1000))) may.add(id)
  const look: LookUp = {
    entries: async list => list.flatMap(id => linked.find(each => each.has(id))?.get(id) ?? []),
    files: async list => list.filter(id => may.has(id)),
  }

  for (const { rest, planned } of read) {
    const { entry, type, mistake } = rest
    const blank = blankEntry({ id: entry.id, type: type.id, key: entry.key }, by, now)
    const extra = planned.flatMap(({ steps }) =>
      steps.flatMap(each => ('extra' in each && each.extra.name ? [each.extra] : [])),
    )
    const fields = fieldsOf(type, { ...blank, extra: extra as StoredEntry['extra'] })
    const found: Problem[] = []
    for (const { change, steps } of planned) {
      await pause()
      const [step] = steps
      if (!step || !('add' in step)) continue
      const { field: name, ...saying } = step.add as SayingInput & { field?: string }
      const field = name === undefined ? undefined : fields.find(each => each.called === name)
      const start = { at: now, day: null, text: '', links: [], files: [] }
      try {
        await checkSaying(db, person, { entry: blank, field, now }, saying, start, look)
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        for (const each of error.problems)
          found.push({ ...each, ...(change.line ? { line: change.line } : {}), field: `log.${each.field ?? ''}` })
      }
    }
    for (const each of few(found)) mistake(each)
  }
}

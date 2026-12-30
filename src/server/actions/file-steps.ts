// Saving what a file brings, one step after another, and taking all of it back again with Undo.

import { createHash, randomUUID } from 'node:crypto'
import { Refused } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { notFound, type Person } from '../access.ts'
import { type Database, save } from '../data/database.ts'
import { findEntry } from '../data/entries.ts'
import { findItems } from '../data/log.ts'
import { readReleases } from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { type ByFile, changeOne, languageIn, markerOf, openEntry, storedValue } from './entries.ts'
import type { ExtraInput } from './entry-check.ts'
import type { Step } from './file-compare.ts'
import { nowOf, type Side } from './file-now.ts'
import { changeLogAtOnce } from './log.ts'
import { changeRelease, keyOf } from './sending.ts'
import { markSent, removeSend } from './sends.ts'

/** The values and fields of its own that steps change, and the line each is on. */
export function valuesIn(steps: (readonly [Step, number | undefined])[]) {
  const values: Record<string, unknown> = {}
  const extra: ExtraInput[] = []
  const lines = { values: {} as Record<string, number | undefined>, extra: [] as (number | undefined)[] }
  for (const [step, line] of steps)
    if ('value' in step) {
      values[step.value] = step.to
      lines.values[step.value] = line
    } else if ('extra' in step && !('translation' in step)) {
      extra.push(step.extra)
      lines.extra.push(line)
    }
  return { values, extra, lines }
}

/** What the steps made that wasn't there before: the items they added to the log, and the sends, in order. */
export interface Made {
  added: string[]
  sent: string[]
}

/** Takes the steps of one language, through the same actions as changes made on the page. */
export async function takeSteps(
  tools: Tools,
  person: Person,
  id: string,
  type: StoredType,
  code: string,
  steps: Step[],
  {
    exactly,
    adding = false,
    file,
  }: {
    /** For Undo: the links each field had, by its ID, which come back exactly. See changeOne. */
    exactly?: Record<string, string[]> | undefined
    /** The entry is being added from a file, so this is part of adding it, as for one made on the page. */
    adding?: boolean
    /** The file or import that changes it, whose changes are one version. */
    file?: ByFile | undefined
  } = {},
): Promise<Made> {
  const { db } = tools
  // Values first, since the log and where it goes may need what they add.
  const { values, extra } = valuesIn(steps.map(each => [each, undefined] as const))
  if (Object.keys(values).length || extra.length) {
    const entry = (await findEntry(db, person.brand.id, id, languageIn(person, type, code)))!
    await changeOne(
      db,
      person,
      id,
      { marker: markerOf(entry), values, extra, language: code },
      { ...(exactly ? { back: exactly } : {}), adding, file },
    )
  }
  const translations = new Map<string, ExtraInput[]>()
  for (const step of steps)
    if ('translation' in step)
      translations.set(step.translation, [...(translations.get(step.translation) ?? []), step.extra])
  for (const [language, inputs] of translations) {
    const entry = (await findEntry(db, person.brand.id, id, languageIn(person, type, language)))!
    await changeOne(db, person, id, { marker: markerOf(entry), values: {}, extra: inputs, language }, { file })
  }
  // A file lists the log newest first, and the log puts what was added later first among those at the same moment.
  const added = (
    await changeLogAtOnce(
      tools,
      person,
      id,
      {
        remove: steps.flatMap(each => ('remove' in each ? [each.remove] : [])),
        restore: steps.flatMap(each => ('restore' in each ? [each.restore] : [])),
        correct: steps.flatMap(each =>
          'correct' in each ? [{ id: each.correct, marker: each.marker, input: each.input }] : [],
        ),
        add: steps.flatMap(each => ('add' in each ? [each.add] : [])).reverse(),
      },
      file,
    )
  ).reverse()
  // Where it goes is read again before each change, since each one moves the marker of its cell.
  const markersOf = async () => {
    const here = (await readReleases(db, id)).filter(each => each.language === keyOf(type, code))
    return (channel: string) => here.find(each => each.channel === channel)?.marker ?? 0
  }
  for (const each of steps.filter(each => 'unsent' in each)) await removeSend(tools, person, each.unsent)
  const cells = steps.flatMap(each => ('cell' in each ? [each] : []))
  if (cells.length) {
    const cellMarker = await markersOf()
    for (const step of cells)
      await changeRelease(tools, person, id, code, step.cell, { marker: cellMarker(step.cell), ...step.input })
  }
  const sent: string[] = []
  for (const { sent: channel, at, link, note, writer } of steps.flatMap(each => ('sent' in each ? [each] : []))) {
    const marker = (await markersOf())(channel)
    const input = { marker, at, link, note, anyway: true, writer }
    sent.push((await markSent(tools, person, id, code, channel, input)).id)
  }
  return { added, sent }
}

/**
 * The steps that take back those of one language, from what was there before them and what they made. Links and texts
 * come back as they were kept, with what this person can't see in them, which Undo keeps on the server alone.
 */
export function stepsBack(type: StoredType, { now, opened }: Side, steps: Step[], made: Made) {
  const { state, own, items } = now
  const { entry } = opened
  const back: Step[] = []
  const exactly: Record<string, string[]> = {}
  const said = new Map(state.log.map(each => [each.id, each]))
  const stored = new Map(items.map(each => [each.id, each]))
  let added = 0
  let sent = 0
  for (const step of steps)
    if ('value' in step) {
      const field = type.fields.find(each => each.key === step.value)!
      const isExact = field.kind === 'link' || field.kind === 'rich_text'
      if (isExact) exactly[field.id] = entry.links[field.id] ?? []
      const was = isExact ? storedValue(field, entry) : state.values[field.id]
      back.push({ value: step.value, to: isEmpty(was) ? null : was })
    } else if ('translation' in step) {
      const old = own.find(each => each.id === step.extra.id)
      if (old)
        back.push({
          translation: step.translation,
          extra: { id: old.id, value: old.translations?.[step.translation] ?? '' },
        })
    } else if ('extra' in step) {
      const old = own.find(each => each.id === step.extra.id)
      if (!old) {
        back.push({ extra: { id: step.extra.id, remove: true } })
        continue
      }
      const { remove } = step.extra
      if (old.kind === 'link') exactly[old.id] = entry.links[old.id] ?? []
      const value = old.kind === 'link' ? exactly[old.id] : (old.value ?? null)
      back.push({
        extra: {
          id: old.id,
          // A name that didn't change isn't checked against the others, since the type may have one like it by now.
          ...(remove || step.extra.name !== undefined ? { name: old.name } : {}),
          kind: old.kind,
          unit: old.unit ?? '',
          running: old.running ?? false,
          ...('value' in step.extra || remove ? { value } : {}),
        },
      })
      if (remove)
        for (const [code, value] of Object.entries(old.translations ?? {}))
          back.push({ translation: code, extra: { id: old.id, value } })
    } else if ('add' in step) back.push({ remove: made.added[added++]! })
    else if ('correct' in step) {
      const there = said.get(step.correct)!
      const { at, day } = stored.get(step.correct)!
      const { input } = step
      const codes = new Set([...Object.keys(there.translations ?? {}), ...Object.keys(input.translations ?? {})])
      back.push({
        correct: step.correct,
        marker: 0,
        input: {
          ...('at' in input ? { at: day ?? at } : {}),
          ...('value' in input ? { value: there.value ?? null } : {}),
          ...('text' in input ? { text: there.text } : {}),
          ...('links' in input ? { links: there.links } : {}),
          ...('translations' in input
            ? {
                translations: Object.fromEntries(
                  [...codes].map(code => [code, { text: there.translations?.[code] ?? '' }]),
                ),
              }
            : {}),
        },
      })
    } else if ('remove' in step) back.push({ restore: step.remove })
    else if ('cell' in step) {
      const cell = state.cells.find(each => each.channel === step.cell)
      const was = {
        going: cell?.going ?? true,
        planned: cell?.planned ?? null,
        hold: cell?.hold ?? false,
        text: cell?.text ?? null,
      }
      back.push({
        cell: step.cell,
        input: Object.fromEntries(Object.keys(step.input).map(key => [key, was[key as keyof typeof was]])),
      })
    } else if ('sent' in step) back.push({ unsent: made.sent[sent++]! })
  return { steps: back, exactly }
}

// ---------------------------------------------------------------- Undo

/** Undo of a file that was saved, for whoever saved it, as long as nothing changed since. */
export interface Undo {
  brand: string
  entry: string
  user: string
  /** The steps that take each language back, in the order they are taken, and the links that come back exactly. */
  sides: { code: string; steps: Step[]; exactly: Record<string, string[]> }[]
  /** What the entry was just after the save. */
  marker: string
  until: number
}
/** Only kept in memory, because the notice that offers it is gone in seconds. */
export type Undos = Map<string, Undo>

const lasts = 10 * 60_000
const mostKept = 500

/** What these languages of an entry hold, in short, to see whether anything changed. */
export async function fingerprint(db: Database, person: Person, id: string, codes: string[]) {
  const all = []
  for (const code of codes) {
    const opened = await openEntry(db, person, id, 'edit', code)
    all.push([markerOf(opened.entry), (await nowOf(db, person, opened)).state])
  }
  return createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 16)
}

/** Keeps an Undo, and forgets those that are too old or too many. Gives what to ask for it by. */
export function keepUndo(undos: Undos, undo: Omit<Undo, 'until'>) {
  const now = Date.now()
  for (const [key, each] of undos)
    if (each.until < now || (each.entry === undo.entry && each.user === undo.user)) undos.delete(key)
  while (undos.size >= mostKept) undos.delete(undos.keys().next().value!)
  const key = randomUUID()
  undos.set(key, { ...undo, until: now + lasts })
  return key
}

/** Takes the steps that take back each language of an entry, in their order, with each note as it is now. */
export async function takeSidesBack(tools: Tools, person: Person, id: string, type: StoredType, sides: Undo['sides']) {
  for (const { code, steps, exactly } of sides) {
    const corrected = steps.flatMap(each => ('correct' in each ? [each.correct] : []))
    const items = corrected.length ? await findItems(tools.db, person.brand.id, id, corrected) : []
    const markers = new Map(items.map(each => [each.id, each.marker]))
    const ready = steps.map(each => ('correct' in each ? { ...each, marker: markers.get(each.correct) ?? 0 } : each))
    await takeSteps(tools, person, id, type, code, ready, { exactly })
  }
}

/** Takes back a file that this person saved, unless anything changed since. */
export async function takeBack(tools: Tools, person: Person, id: string, key: string) {
  await save(tools.db, async db => {
    const done = { ...tools, db }
    const { type } = await openEntry(db, person, id, 'edit')
    const undo = tools.undos.get(key)
    if (
      !undo ||
      undo.brand !== person.brand.id ||
      undo.user !== person.id ||
      undo.entry !== id ||
      undo.until < Date.now()
    )
      throw notFound()
    if (
      (await fingerprint(
        db,
        person,
        id,
        undo.sides.map(each => each.code),
      )) !== undo.marker
    )
      throw new Refused({
        code: 'changed',
        message: 'This changed since the file was saved, so it can’t be undone. Earlier versions has what it was.',
      })
    await takeSidesBack(done, person, id, type, undo.sides)
  })
  tools.undos.delete(key)
}

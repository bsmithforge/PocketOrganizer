// What a file that comes back would change in the log: notes, and the values of running fields.

import type { FileItem } from '../../shared/as-file.ts'
import { Refused } from '../../shared/errors.ts'
import { isDay, localTime } from '../../shared/fields/date.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { plain } from '../../shared/keys.ts'
import { inShort, same } from '../../shared/same.ts'
import { entriesIn } from '../../shared/text/links.ts'
import type { Translations } from '../../shared/translations.ts'
import type { Field, Kind } from '../../shared/types.ts'
import type { Database } from '../data/database.ts'
import {
  type EntryState,
  type ExtraState,
  fieldName,
  type ItemState,
  itemKey,
  itemsIn,
  named,
  translationsIn,
  wordIn,
} from '../markdown/form.ts'
import { fieldNamed } from '../markdown/shape.ts'
import { textIn, valueIn, whenIn } from '../markdown/values.ts'
import { type Node, rawOf } from '../markdown/yaml.ts'
import { checkOne } from './entry-check.ts'
import type { Collect, Sides } from './file-compare.ts'
import { check as checkSaying, fieldsOf, type SayingInput } from './log.ts'

const isPointer = (kind: Kind) => kind === 'link' || kind === 'file'

/** An item as a file has it, read into what the app keeps. */
interface ReadItem {
  node: Node
  key: string
  state: Omit<ItemState, 'id' | 'marker'>
  /** As the log's actions take it. */
  when: string
}

export async function compareLog(
  db: Database,
  sides: Sides,
  { extras, notices, planned, touched, wrong, mistakes }: Collect & { extras: ExtraState[]; touched: Set<string> },
) {
  const { person, type, entry, part, now, file, base, context } = sides
  const zone = person.brand.timeZone
  const items = itemsIn(file.log)
  if (!items) return wrong(file.log?.line, '"log" is a list of notes and values, each with when it was.', 'log')
  const withExtra = { ...entry, extra: extras.map(({ translations: _, ...each }) => each) }
  const running = fieldsOf(type, withExtra).filter(each => each.running)
  const read: ReadItem[] = []
  for (const [i, item] of items.entries()) {
    await sides.pause?.()
    const at = `log.${i}`
    if (item.is !== 'names') {
      wrong(item.line, 'Each item of the log has its own lines, such as "at", "by" and "text".', at)
      continue
    }
    for (const pair of item.pairs)
      if (!['at', 'by', 'field', 'value', 'text', 'links', 'translations'].includes(pair.name))
        wrong(pair.line, `An item of the log has no "${pair.name}".`, `${at}.${pair.name}`)
    const atNode = named(item, 'at')
    const when = whenIn(wordIn(atNode) ?? '', zone, notices)
    if (!when) {
      wrong(
        atNode?.line ?? item.line,
        'Say when it was: a day, such as 2026-12-01, or a day and time, such as 2026-12-01 16:40.',
        `${at}.at`,
      )
      continue
    }
    const written = isDay(when) ? when : localTime(when, zone)
    const fieldNode = named(item, 'field')
    const fieldWord = wordIn(fieldNode)
    const field =
      fieldWord === undefined
        ? undefined
        : (fieldNamed(part.shape, running, fieldWord) ?? running.find(each => plain(each.name) === plain(fieldWord)))
    if (fieldWord !== undefined && !field) {
      wrong(fieldNode?.line, `There is no field called "${fieldWord}" that keeps every value.`, `${at}.field`)
      continue
    }
    const valueNode = named(item, 'value')
    let value: unknown
    if (field && valueNode) {
      const got = valueIn({ ...field, many: true }, valueNode, context)
      if ('problem' in got) {
        wrong(valueNode.line, got.problem, `${at}.value`)
        continue
      }
      value = isEmpty(got.value)
        ? undefined
        : isPointer(field.kind)
          ? got.value
          : checkOne(field, got.value, zone, undefined)
    } else if (valueNode) {
      wrong(valueNode.line, 'Only a value of a field has a value. Say which field with "field".', `${at}.value`)
      continue
    }
    const linkNode = named(item, 'links')
    const links: string[] = []
    for (const each of linkNode ? (itemsIn(linkNode) ?? [linkNode]) : []) {
      if (context.left?.has(wordIn(each) ?? '')) continue
      const id = context.ids.get(wordIn(each) ?? '')
      if (!id) wrong(each.line, "The note links to something that isn't there.", `${at}.links`)
      else links.push(id)
    }
    // A note can have formatting. A remark beside a value is plain text.
    const kind = field ? 'long_text' : 'rich_text'
    const words = wordIn(named(item, 'text')) ?? ''
    const text =
      (rules[kind].check(field ? words : textIn(words, context), {} as Field, zone) as string | undefined) ?? ''
    const translations = translationsIn(named(item, 'translations'), 'text')
    const fieldId = field?.id
    read.push({
      node: item,
      key: itemKey(
        written,
        wordIn(named(item, 'by')) ?? '',
        field ? (fieldName(part, extras, field.id) ?? '') : undefined,
      ),
      when,
      state: {
        at: written,
        by: wordIn(named(item, 'by')) ?? '',
        ...(fieldId ? { field: fieldId } : {}),
        ...(value === undefined ? {} : { value }),
        text,
        links,
        ...(translations
          ? { translations: Object.fromEntries(Object.entries(translations).map(([code, each]) => [code, each.text!])) }
          : {}),
      },
    })
  }
  if (mistakes.length) return

  const content = (each: Omit<ItemState, 'id' | 'marker'> | undefined) =>
    each && {
      at: each.at,
      field: each.field ?? null,
      value: each.value ?? null,
      text: each.text,
      links: each.links,
      translations: each.translations ?? {},
    }
  const keyOf = (state: EntryState) => (each: ItemState) =>
    itemKey(each.at, each.by, each.field ? (fieldName(part, state.extra, each.field) ?? '') : undefined)
  const against = base ? base.state.log : now.log
  // Looked up by what they say, since a log can have thousands of them on both sides.
  const keys = against.map(keyOf(base ? base.state : now))
  const alike = Map.groupBy(keys.keys(), i => keys[i]!)
  const matched = new Map<ReadItem, number>()
  const taken = new Set<number>()
  for (const item of read) {
    await sides.pause?.()
    const i = alike.get(item.key)?.shift()
    if (i !== undefined) {
      matched.set(item, i)
      taken.add(i)
    }
  }
  const byId = new Map(now.log.map(each => [each.id, each]))
  const shown = (each: Omit<ItemState, 'id' | 'marker'>): FileItem => ({
    at: each.at,
    ...(each.field
      ? { field: fieldsOf(type, withExtra).find(one => one.id === each.field)?.called ?? each.field }
      : {}),
    ...(each.value === undefined ? {} : { value: each.value }),
    text: each.text,
    links: each.links,
  })
  const translationsOut = (each: Record<string, string> | undefined): Translations | undefined =>
    each && Object.fromEntries(Object.entries(each).map(([code, text]) => [code, { text }]))
  const fieldKey = (id: string | undefined) =>
    id === undefined ? undefined : fieldsOf(type, withExtra).find(each => each.id === id)?.called

  const linksNowhere = (text: string) => {
    if (entriesIn(text).some(id => !context.ids.leadsTo(id)) || /\]\(entry:[a-z0-9_-]+\//.test(text))
      notices.add("A link in a note leads to something that isn't there, so it is only words.")
  }
  const addItem = (item: ReadItem, clash: boolean) => {
    const { state } = item
    // An entry brought in from a file keeps who wrote each note. In one that is here, a file can't speak for others.
    const writer = state.by && plain(state.by).trim() !== plain(person.name).trim() ? state.by : undefined
    if (writer && !sides.bringing)
      notices.add(
        `What the file adds to the log is added as yours, since you bring the file, also where it says ${state.by} wrote it.`,
      )
    if (state.field) touched.add(state.field)
    if (!state.field) linksNowhere(state.text)
    planned.push({
      change: {
        about: 'log',
        part: `log:${item.key}`,
        line: item.node.line,
        becomes: shown(state),
        ...(clash ? { clash: true } : {}),
      },
      steps: [
        {
          add: {
            at: item.when,
            ...(state.field ? { field: fieldKey(state.field), value: state.value ?? null } : {}),
            text: state.text,
            ...(state.field ? {} : { links: state.links }),
            ...(state.translations ? { translations: translationsOut(state.translations) } : {}),
            ...(writer && sides.bringing ? { writer } : {}),
          },
        },
      ],
    })
  }
  const correctItem = (item: ReadItem, there: ItemState, clash: boolean) => {
    const { state } = item
    const input: SayingInput = {
      ...(state.at === there.at ? {} : { at: item.when }),
      ...(state.field && !same(state.value ?? null, there.value ?? null) ? { value: state.value ?? null } : {}),
      ...(state.text === there.text ? {} : { text: state.text }),
      ...(state.field || same(state.links, there.links) ? {} : { links: state.links }),
      ...(same(state.translations ?? {}, there.translations ?? {})
        ? {}
        : { translations: translationsOut(fillGaps(state.translations, there.translations)) }),
    }
    if (state.field) touched.add(state.field)
    if (!state.field && input.text !== undefined) linksNowhere(state.text)
    planned.push({
      change: {
        about: 'log',
        part: `log:${item.key}`,
        line: item.node.line,
        was: shown(there),
        becomes: shown(state),
        ...(clash ? { clash: true } : {}),
      },
      steps: [{ correct: there.id, marker: there.marker, input }],
    })
  }
  const removeItem = (there: ItemState, clash: boolean) => {
    if (there.field) touched.add(there.field)
    planned.push({
      change: { about: 'log', part: `log:${keyOf(now)(there)}`, was: shown(there), ...(clash ? { clash: true } : {}) },
      steps: [{ remove: there.id }],
    })
  }

  // An item that is already here as the file has it, such as when the same file is brought back twice, is the same
  // one, whoever the file says wrote it. Each counts once.
  const used = new Set([...taken].map(i => against[i]!.id))
  for (const each of base?.state.log ?? []) used.add(each.id)
  const others = Map.groupBy(
    now.log.filter(each => !used.has(each.id)),
    each => inShort(content(each)),
  )
  const twins = new Set<string>()
  for (const item of read) {
    await sides.pause?.()
    const i = matched.get(item)
    if (i === undefined) {
      const twin = others.get(inShort(content(item.state)))?.shift()
      if (!twin) addItem(item, false)
      else twins.add(twin.id)
      continue
    }
    const was = against[i]!
    if (base) {
      const rawBase = itemsIn(base.parts.log)?.[i]
      if (rawBase && rawOf(rawBase) === rawOf(item.node)) continue
      const there = byId.get(was.id)
      if (!there) {
        addItem(item, true)
        continue
      }
      if (same(content(there), content(item.state))) continue
      correctItem(item, there, !same(content(was), content(there)))
    } else if (!same(content(was), content(item.state))) correctItem(item, was, false)
  }
  for (const [i, was] of against.entries()) {
    if (taken.has(i) || twins.has(was.id)) continue
    const there = byId.get(was.id)
    if (!there) continue
    removeItem(there, base !== undefined && !same(content(was), content(there)))
  }

  // The log's own checks, before anything is saved, so that each mistake can name its line.
  if (sides.notesLater) return
  const nowAt = new Date().toISOString()
  const fields = fieldsOf(type, withExtra)
  const stored = new Map(sides.items.map(each => [each.id, each]))
  for (const { change, steps } of planned) {
    await sides.pause?.()
    const [step] = steps
    if (!step || !('add' in step || 'correct' in step)) continue
    const item = 'correct' in step ? stored.get(step.correct) : undefined
    const input = 'add' in step ? step.add : step.input
    const field =
      'add' in step ? fields.find(each => each.called === step.add.field) : fields.find(each => each.id === item?.field)
    const before = item ?? { at: nowAt, day: null, text: '', links: [], files: [] }
    try {
      const { field: _, ...saying } = input as SayingInput & { field?: string }
      await checkSaying(
        db,
        person,
        { entry: withExtra, field: field?.kind === undefined ? undefined : field, now: nowAt },
        saying,
        before,
      )
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      for (const each of error.problems)
        mistakes.push({ ...each, ...(change.line ? { line: change.line } : {}), field: `log.${each.field ?? ''}` })
    }
  }
}

/** A translation that a file leaves out is taken away. */
function fillGaps(after: Record<string, string> | undefined, before: Record<string, string> | undefined) {
  const all: Record<string, string> = { ...after }
  for (const code of Object.keys(before ?? {})) all[code] ??= ''
  return all
}

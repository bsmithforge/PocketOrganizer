// An entry as a file: giving it out, and seeing and then saving what a file brought back would change.

import { createHash } from 'node:crypto'
import type { FileChoices, FilePreview } from '../../shared/as-file.ts'
import type { Entry } from '../../shared/entries.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { localTime } from '../../shared/fields/date.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { takes } from '../../shared/sending.ts'
import { entriesIn } from '../../shared/text/links.ts'
import { onlyWords } from '../../shared/text/unseen.ts'
import { levelFor, type Person } from '../access.ts'
import { entriesNamed, findDownload, keepDownload } from '../data/as-file.ts'
import { type Database, save } from '../data/database.ts'
import { findEntry, nameEntries, type StoredEntry } from '../data/entries.ts'
import { describeFiles } from '../data/files.ts'
import { type InLanguage, mainLanguage } from '../data/languages.ts'
import { readLog } from '../data/log.ts'
import { listChannels, readReleases } from '../data/sending.ts'
import { sendsOfEntry } from '../data/sends.ts'
import type { StoredType } from '../data/types.ts'
import { type EntryState, type Part, readEntry, writeEntry } from '../markdown/form.ts'
import { ownShape, versionOf } from '../markdown/shape.ts'
import { type Context, whenOut } from '../markdown/values.ts'
import type { Tools } from '../tools.ts'
import { type Asked, changeOne, markerOf, oneEntry, openEntry, storedValue } from './entries.ts'
import { checkValues, type ExtraInput } from './entry-check.ts'
import { compare, mentionedIn, type Step } from './file-compare.ts'
import { filesFor } from './files.ts'
import { changeLogAtOnce, fieldsOf } from './log.ts'
import { changeRelease, gridFrom, keyOf, rowsOf } from './sending.ts'
import { markSent } from './sends.ts'

type Opened = Awaited<ReturnType<typeof openEntry>>

const codeOf = (type: StoredType, at: InLanguage) => (at.key === mainLanguage ? type.language : at.key)

/** Everything a file of an entry holds for this person, in one language, as the app keeps it now. */
async function nowOf(db: Database, person: Person, { entry, type, at }: Opened) {
  const brand = person.brand.id
  const zone = person.brand.timeZone
  const code = codeOf(type, at)
  const holdsShared = at.key === mainLanguage
  const fields = type.fields.filter(each => !each.hidden && (holdsShared || each.perLanguage))
  const items = holdsShared
    ? (
        await readLog(db, brand, entry.id, {
          only: undefined,
          hidden: type.fields.filter(each => each.hidden).map(each => each.id),
          seen: [],
          removed: false,
          after: undefined,
          limit: 100_000,
        })
      ).filter(each => each.entry === entry.id)
    : []
  const sending = type.sending && rowsOf(person, type).includes(code)
  const channels = sending ? await listChannels(db, brand) : []
  const releases = sending ? await readReleases(db, entry.id) : []
  const sends = sending ? await sendsOfEntry(db, entry.id) : []

  // What may be named: only the entries this person can see.
  const pointedAt = [
    ...Object.values(entry.links).flat(),
    ...items.flatMap(each => each.links),
    ...Object.values(entry.texts).flatMap(entriesIn),
  ]
  const named = await entriesNamed(db, brand, { ids: [...new Set(pointedAt)], names: [] })
  const names = new Map(named.filter(each => levelFor(person, each.type) !== 'none').map(each => [each.id, each.name]))
  const visible = (ids: string[] = []) => ids.filter(id => names.has(id))
  const fileIds = [...Object.values(entry.files).flat(), ...items.flatMap(each => each.files)]
  const files = new Map((await describeFiles(db, fileIds)).map(each => [each.id, each.name]))

  // A link in a text to what they can't see is only its words, as on the page.
  const words = (text: string) => onlyWords(text, id => names.has(id))
  const values: EntryState['values'] = {}
  for (const field of type.fields.filter(each => !each.hidden)) {
    const stored = storedValue(field, entry)
    const value =
      field.kind === 'link'
        ? visible(stored as string[] | undefined)
        : field.kind === 'rich_text' && typeof stored === 'string'
          ? words(stored)
          : stored
    if (!isEmpty(value)) values[field.id] = value
  }
  const extra: EntryState['extra'] = holdsShared
    ? entry.extra.map(each => {
        const value =
          each.kind === 'link'
            ? visible(entry.links[each.id])
            : each.kind === 'file'
              ? entry.files[each.id]
              : each.value
        const translations = Object.fromEntries(
          Object.entries(each.translations ?? {}).flatMap(([language, parts]) =>
            parts.value ? [[language, parts.value]] : [],
          ),
        )
        return {
          id: each.id,
          name: each.name,
          kind: each.kind,
          ...(each.unit ? { unit: each.unit } : {}),
          ...(each.running ? { running: true } : {}),
          ...(isEmpty(value) ? {} : { value }),
          ...(Object.keys(translations).length ? { translations } : {}),
        }
      })
    : []
  const known = fieldsOf(type, entry)
  const log: EntryState['log'] = items.flatMap(item => {
    const field = item.field ? known.find(each => each.id === item.field) : undefined
    if (item.field && !field) return []
    const value = field?.kind === 'link' ? visible(item.links) : field?.kind === 'file' ? item.files : item.value
    const inText = entriesIn(item.text)
    const said = (text: string) => (field ? text : words(text))
    const translations = Object.fromEntries(
      Object.entries(item.translations ?? {}).flatMap(([language, parts]) =>
        parts.text ? [[language, said(parts.text)]] : [],
      ),
    )
    return [
      {
        id: item.id,
        marker: item.marker,
        at: whenOut(item.at, item.day, zone),
        by: item.added.by.name,
        ...(field ? { field: field.id } : {}),
        ...(isEmpty(value) ? {} : { value }),
        text: said(item.text),
        links: field ? [] : visible(item.links).filter(id => !inText.includes(id)),
        ...(Object.keys(translations).length ? { translations } : {}),
      },
    ]
  })
  const key = keyOf(type, code)
  const grid = sending ? gridFrom(type, rowsOf(person, type), channels, entry.added.at, releases) : undefined
  const cells: EntryState['cells'] = (grid?.channels ?? []).flatMap(channel => {
    const where = channels.find(each => each.id === channel)!
    if (!takes(where, code)) return []
    const release = grid!.releases.find(each => each.channel === channel && each.language === code)
    return [
      {
        channel,
        going: release?.going ?? true,
        planned: release?.planned
          ? release.planned.at
            ? localTime(release.planned.at, zone)
            : release.planned.day
          : null,
        hold: release?.hold ?? false,
        text: release?.text ?? null,
        marker: release?.marker ?? 0,
        sent: sends
          .filter(each => each.language === key && each.channel === channel)
          .map(each => ({
            id: each.id,
            at: localTime(each.at, zone),
            by: each.added.by.name,
            link: each.link,
            note: each.note,
          })),
      },
    ]
  })
  const context: Context = { zone, code, first: type.language, names, ids: new Map(), files }
  const part: Part = {
    shape: ownShape,
    type: { key: type.key, languages: type.languages, fields: type.fields },
    entry: { id: entry.id, key: entry.key },
    fields,
    holdsShared,
    channels,
    context,
  }
  const state: EntryState = { values, extra, log, cells }
  return { part, state, items, channels }
}

const nameOfFile = (type: StoredType, entry: StoredEntry, code: string) =>
  type.languages ? `${entry.key}.${code}.md` : `${entry.key}.md`

/** An entry as a file, in one language, as this person can see it. A copy is kept, to know it again when it comes back. */
export async function downloadEntry({ db }: Pick<Tools, 'db'>, person: Person, id: string, asked?: Asked) {
  return save(db, async db => {
    const opened = await openEntry(db, person, id, 'view', asked)
    const { part, state } = await nowOf(db, person, opened)
    const version = versionOf(writeEntry(part, state))
    const file = writeEntry(part, state, { version })
    const language = opened.at.key
    await keepDownload(db, { brand: person.brand.id, entry: id, language, user: person.id, version, file, state })
    return { name: nameOfFile(opened.type, opened.entry, codeOf(opened.type, opened.at)), file }
  })
}

/** What a file would change in an entry, worked out the same way for the preview and for saving it. */
async function readBack(db: Database, person: Person, id: string, file: string) {
  const first = await openEntry(db, person, id, 'edit')
  const { type } = first
  const parts = readEntry(file, { shape: ownShape, type })
  const mistakes: Problem[] = [...parts.problems]
  const wrong = (line: number | undefined, field: string, message: string) =>
    mistakes.push({ code: 'invalid_value', ...(line ? { line } : {}), field, message })
  const { said } = parts
  let code = type.language
  if (type.languages && !said.language && !mistakes.length)
    mistakes.push({
      code: 'required',
      line: 2,
      field: 'language',
      message: 'Say which language it is in, such as "language: fr".',
    })
  else if (type.languages && said.language) {
    if (person.brand.languages.includes(said.language.text)) code = said.language.text
    else wrong(said.language.line, 'language', `There is no language "${said.language.text}" here.`)
  } else if (said.language && said.language.text !== type.language)
    wrong(said.language.line, 'language', `"${type.plural}" are written in one language.`)
  if (said.type && said.type.text !== type.key)
    wrong(said.type.line, 'type', "This is the file of another type's entry.")
  const opened = code === type.language ? first : await openEntry(db, person, id, 'edit', code)
  const holdsShared = opened.at.key === mainLanguage
  const other = said.id
    ? said.id.text !== id
    : holdsShared && said.key !== undefined && said.key.text !== first.entry.key
  if (other) {
    // Named only for someone who can see it.
    const [found] = said.id ? await nameEntries(db, person.brand.id, [said.id.text]) : []
    const title = found && levelFor(person, found.type) !== 'none' ? found.title : undefined
    const where = said.id ?? said.key!
    wrong(
      where.line,
      where === said.id ? 'id' : 'key',
      title ? `This is the file of "${title}", not of "${first.entry.title}".` : 'This is the file of another entry.',
    )
  }
  const now = await nowOf(db, person, opened)
  const copy =
    said.version && !mistakes.length
      ? await findDownload(db, { entry: id, language: opened.at.key, user: person.id, version: said.version.text })
      : undefined
  // Saving needs everything to be as it was when the file was looked at, also the copy it was compared with.
  const marker = createHash('sha256')
    .update(JSON.stringify([markerOf(opened.entry), now.state, copy ? said.version!.text : null]))
    .digest('hex')
    .slice(0, 16)
  const answer = { opened, now, marker, code, mistakes }
  if (mistakes.length) return { ...answer, compared: undefined }

  const base = copy && {
    state: copy.state as EntryState,
    parts: readEntry(copy.file, { shape: ownShape, type }),
  }
  // Each entry the file names, looked up at once. What this person can't see is as if it weren't there.
  const asked = mentionedIn(parts, type)
  const found = await entriesNamed(db, person.brand.id, {
    ids: asked.filter(each => !each.includes('/')),
    names: asked.filter(each => each.includes('/')),
  })
  const ids = new Map<string, string>()
  for (const each of found)
    if (levelFor(person, each.type) !== 'none') {
      ids.set(each.id, each.id)
      ids.set(each.name, each.id)
    }
  const context: Context = { ...now.part.context, ids }
  const compared = await compare(db, {
    person,
    type,
    entry: opened.entry,
    part: { ...now.part, context },
    now: now.state,
    items: now.items,
    channels: now.channels,
    file: parts,
    base,
    context,
  })
  if (!base)
    compared.notices.unshift(
      said.version
        ? "The copy this file was made from isn't kept any more, so every difference counts as a change."
        : "This file doesn't say which copy it was made from, so every difference counts as a change.",
    )
  mistakes.push(...compared.mistakes)

  // The same checks as a change made on the page, before anything is saved, so that each mistake can name its line.
  const { values, extra, lines } = valuesIn(
    compared.planned.flatMap(each => each.steps.map(step => [step, each.change.line] as const)),
  )
  if (Object.keys(values).length || extra.length) {
    const { problems } = await checkValues(db, person, type, { values, extra }, opened.entry, opened.at)
    for (const each of problems) {
      const [, part, at] = /^(values|extra)\.([^.]+)/.exec(each.field ?? '') ?? []
      const line = part === 'values' ? lines.values[at!] : part === 'extra' ? lines.extra[Number(at)] : undefined
      mistakes.push({ ...each, ...(line ? { line } : {}) })
    }
  }
  return { ...answer, compared: { ...compared, base } }
}

/** The values and fields of its own that saving changes, and the line each is on. */
function valuesIn(steps: (readonly [Step, number | undefined])[]) {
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

/** What a file dropped on an entry's page would change. Nothing is saved. */
export async function previewFile(
  { db }: Pick<Tools, 'db'>,
  person: Person,
  id: string,
  file: string,
): Promise<FilePreview> {
  return save(db, async db => {
    const { marker, code, mistakes, compared, opened } = await readBack(db, person, id, file)
    const changes = mistakes.length ? [] : (compared?.planned.map(each => each.change) ?? [])
    const pointed = [
      ...new Set(
        changes.flatMap(each => {
          const values = [each.was, each.becomes].flatMap(one =>
            one && typeof one === 'object' ? Object.values(one) : [one],
          )
          return values.flat().filter((one): one is string => typeof one === 'string' && /^[0-9a-f-]{36}$/.test(one))
        }),
      ),
    ]
    const linked = (await nameEntries(db, person.brand.id, pointed)).filter(
      each => levelFor(person, each.type) !== 'none',
    )
    const files = await describeFiles(db, await filesFor(db, person, pointed))
    return {
      marker,
      ...(opened.type.languages ? { language: code } : {}),
      known: compared?.base !== undefined,
      mistakes,
      changes,
      unknown: mistakes.length ? [] : (compared?.unknown ?? []).map(({ extra: _, ...each }) => each),
      notices: compared?.notices ?? [],
      linked,
      files,
    }
  })
}

/** Saves what a file brings, as someone chose after looking at it, all of it or none of it. */
export async function saveFile(
  tools: Tools,
  person: Person,
  id: string,
  file: string,
  choices: FileChoices,
): Promise<Entry> {
  return save(tools.db, async db => {
    const done = { ...tools, db }
    const { marker, mistakes, compared, opened, code } = await readBack(db, person, id, file)
    if (mistakes.length) throw new Refused(...(mistakes as [Problem]))
    if (choices.marker !== marker)
      throw new Refused({ code: 'changed', message: 'This changed since the file was looked at. Drop it again.' })
    const problems: Problem[] = []
    const keep = choices.keep ?? {}
    const steps: Step[] = []
    for (const { change, steps: each } of compared!.planned) {
      const chosen = keep[change.part]
      if (change.clash && !chosen)
        problems.push({
          code: 'required',
          field: `keep.${change.part}`,
          message: 'Choose which to keep: the file, or what is here.',
        })
      if (!change.clash || chosen === 'file') steps.push(...each)
    }
    for (const part of Object.keys(keep))
      if (!compared!.planned.some(each => each.change.part === part && each.change.clash))
        problems.push({ code: 'unknown_name', field: `keep.${part}`, message: 'There is no such clash.' })
    const unknown = choices.unknown ?? {}
    for (const each of compared!.unknown) {
      const chosen = unknown[each.name]
      const field = `unknown.${each.name}`
      if (!chosen)
        problems.push({ code: 'required', field, message: `Say whether to keep "${each.name}" on this entry.` })
      else if (chosen === 'keep' && !each.extra)
        problems.push({
          code: 'invalid_value',
          field,
          message: `"${each.name}" holds names of its own, so it can't be a field.`,
        })
      else if (chosen === 'keep') steps.push({ extra: each.extra! })
    }
    for (const name of Object.keys(unknown))
      if (!compared!.unknown.some(each => each.name === name))
        problems.push({ code: 'unknown_name', field: `unknown.${name}`, message: `The file has no "${name}" to keep.` })
    if (problems.length) throw new Refused(...(problems as [Problem]))

    // Values first, since the log and where it goes may need what they add.
    const { values, extra } = valuesIn(steps.map(each => [each, undefined] as const))
    if (Object.keys(values).length || extra.length) {
      const entry = (await findEntry(db, person.brand.id, id, opened.at))!
      await changeOne(db, person, id, { marker: markerOf(entry), values, extra, language: code })
    }
    const translations = new Map<string, ExtraInput[]>()
    for (const step of steps)
      if ('translation' in step)
        translations.set(step.translation, [...(translations.get(step.translation) ?? []), step.extra])
    for (const [language, inputs] of translations) {
      const at = { key: language, varies: opened.type.fields.filter(each => each.perLanguage).map(each => each.id) }
      const entry = (await findEntry(db, person.brand.id, id, at))!
      await changeOne(db, person, id, { marker: markerOf(entry), values: {}, extra: inputs, language })
    }
    await changeLogAtOnce(done, person, id, {
      remove: steps.flatMap(each => ('remove' in each ? [each.remove] : [])),
      correct: steps.flatMap(each =>
        'correct' in each ? [{ id: each.correct, marker: each.marker, input: each.input }] : [],
      ),
      add: steps.flatMap(each => ('add' in each ? [each.add] : [])),
    })
    // Where it goes is read once before the plans change, and once before what was sent, whatever the file holds.
    const markersOf = async () => {
      const here = (await readReleases(db, id)).filter(each => each.language === keyOf(opened.type, code))
      return (channel: string) => here.find(each => each.channel === channel)?.marker ?? 0
    }
    const cells = steps.flatMap(each => ('cell' in each ? [each] : []))
    const sent = steps.flatMap(each => ('sent' in each ? [each] : []))
    if (cells.length) {
      const cellMarker = await markersOf()
      for (const step of cells)
        await changeRelease(done, person, id, code, step.cell, { marker: cellMarker(step.cell), ...step.input })
    }
    let markerOfCell = sent.length ? await markersOf() : undefined
    const marked = new Set<string>()
    for (const { sent: channel, at, link, note } of sent) {
      // A second send in the same channel needs the marker that the first one left.
      if (marked.has(channel)) markerOfCell = await markersOf()
      marked.add(channel)
      await markSent(done, person, id, code, channel, { marker: markerOfCell!(channel), at, link, note, anyway: true })
    }
    return oneEntry({ db }, person, id, opened.type.languages ? code : undefined)
  })
}

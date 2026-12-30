// Each time a cell of the grid went out: recording it, correcting it, and taking it back.

import { Refused } from '../../shared/errors.ts'
import { checkMoment } from '../../shared/fields/date.ts'
import { url } from '../../shared/fields/text.ts'
import { type CopiedField, canPlan, type Post, type Release, type Send } from '../../shared/sending.ts'
import { entriesIn } from '../../shared/text/links.ts'
import { onlyWords } from '../../shared/text/unseen.ts'
import type { Field } from '../../shared/types.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { type Database, save } from '../data/database.ts'
import { heldIn } from '../data/entries.ts'
import { readReleases, writeRelease } from '../data/sending.ts'
import * as sends from '../data/sends.ts'
import type { Tools } from '../tools.ts'
import { copyOf, fingerprintOf, missingIn, postOf } from './copy.ts'
import { seenAmong } from './entry-check.ts'
import { atOf, codeOf, mayNotPlan, type OpenGrid, openCell, openGrid } from './sending.ts'

export interface SendInput {
  marker: number
  copied?: string | undefined
  /** When it went out, if not now. */
  at?: string | undefined
  link?: string | null | undefined
  note?: string | undefined
  /** Records it even with required fields that are empty. */
  anyway?: boolean | undefined
  /** Only for a send that comes with an entry brought in from a file: who sent it. Never from a request. */
  writer?: string | undefined
}

const changed = () => new Refused({ code: 'changed', message: 'Someone else has just changed this. Look again first.' })

function mayRecord(person: Person, grid: OpenGrid) {
  if (!canPlan(person.access, levelFor(person, grid.type.id))) throw mayNotPlan()
}

/** A moment that has passed, or now. A few minutes ahead is allowed, for clocks that are a little fast. */
export function momentOf(given: string | undefined, person: Person) {
  if (given === undefined) return new Date().toISOString()
  const moment = checkMoment(given, person.brand.timeZone)
  if (!moment)
    throw new Refused({
      code: 'invalid_value',
      field: 'at',
      message: 'Expected a moment with its offset, such as 2026-12-16T09:00:00+01:00.',
    })
  if (Date.parse(moment.at) > Date.now() + 5 * 60_000)
    throw new Refused({
      code: 'invalid_value',
      field: 'at',
      message: "It can't have gone out later than now. Plan it instead.",
    })
  return moment.at
}

function linkOf(given: string | null | undefined) {
  if (!given) return null
  const address = url.check(given, {} as Field, '')
  if (!address) throw new Refused({ code: 'invalid_value', field: 'link', message: `Expected ${url.expected}.` })
  return address
}

/**
 * Sends as this person sees them: with the code of their language, no type they can't see, and in a text only the
 * words of a link to what they can't see.
 */
async function shown(db: Database, person: Person, grid: OpenGrid, all: sends.StoredSend[]): Promise<Send[]> {
  const texts = (fields: CopiedField[]) =>
    fields.flatMap(each => (each.kind === 'rich_text' ? [each.value as string] : []))
  const named = all.flatMap(({ copy }) => [...texts(copy.fields), ...copy.linked.flatMap(each => texts(each.fields))])
  const isSeen = await seenAmong(db, person, named.flatMap(entriesIn))
  const words = (fields: CopiedField[]) =>
    fields.map(each => (each.kind === 'rich_text' ? { ...each, value: onlyWords(each.value as string, isSeen) } : each))
  return all.map(({ entry: _, fingerprint: __, cleared: ___, ...send }) => ({
    ...send,
    language: codeOf(grid.type, send.language),
    copy: {
      ...send.copy,
      fields: words(send.copy.fields),
      linked: send.copy.linked.map(({ type, fields, ...each }) => ({
        ...each,
        ...(type && levelFor(person, type) !== 'none' ? { type } : {}),
        fields: words(fields),
      })),
    },
  }))
}

export async function sendsOf({ db }: Tools, person: Person, id: string, language: string, channel: string) {
  const grid = await openGrid(db, person, id)
  const { key } = await openCell(db, person, grid, language, channel)
  return shown(db, person, grid, await sends.readSends(db, id, key, channel))
}

export async function markSent(
  { db }: Tools,
  person: Person,
  id: string,
  language: string,
  channel: string,
  input: SendInput,
): Promise<Send> {
  return save(db, async db => {
    const grid = await openGrid(db, person, id)
    mayRecord(person, grid)
    const { key, release, channel: destination } = await openCell(db, person, grid, language, channel)
    if (release.marker !== input.marker) throw changed()
    const at = momentOf(input.at, person)
    const link = linkOf(input.link)
    const { type } = grid
    const entry = (await heldIn(db, id, [atOf(type, key)])).get(key)!
    if (input.copied !== undefined && input.copied !== postOf(type, entry, release.text, destination.formatted).version)
      throw new Refused({
        code: 'changed',
        field: 'copied',
        message: 'This changed after it was copied. Copy it again.',
      })
    const missing = missingIn(type, entry)
    if (missing.length && !input.anyway)
      throw new Refused(
        ...(missing.map(each => ({
          code: 'required',
          field: `values.${type.fields.find(field => field.id === each.id)!.key}`,
          message: `"${each.name}" is empty. Send "anyway": true to record it all the same.`,
        })) as [Refused['problems'][number]]),
      )
    const { copy, files } = await copyOf(db, person, type, entry, language, release.text)
    // It went out, so nothing is planned any more.
    if (!(await writeRelease(db, person.brand.id, id, { ...release, planned: null }, person.id))) throw changed()
    const added = await sends.addSend(
      db,
      person.brand.id,
      {
        entry: id,
        language: key,
        channel,
        at,
        link,
        note: input.note ?? '',
        copy,
        fingerprint: fingerprintOf(type, entry, release.text),
        missing,
        cleared: release.planned,
        files,
        writer: input.writer,
      },
      person.id,
    )
    await noted(db, person, 'sent', grid, language, channel)
    return (await shown(db, person, grid, [(await sends.findSend(db, person.brand.id, added))!]))[0]!
  })
}

/** A send that this person can see, with the cell it belongs to. */
async function openSend(db: Database, person: Person, id: string) {
  const send = await sends.findSend(db, person.brand.id, id)
  if (!send) throw notFound()
  const grid = await openGrid(db, person, send.entry)
  const language = codeOf(grid.type, send.language)
  const cell = await openCell(db, person, grid, language, send.channel)
  return { send, grid, language, ...cell }
}

export async function correctSend(
  { db }: Tools,
  person: Person,
  id: string,
  { marker, at, link, note }: Omit<SendInput, 'anyway'>,
): Promise<Send> {
  return save(db, async db => {
    const { send, grid, language } = await openSend(db, person, id)
    mayRecord(person, grid)
    if (send.marker !== marker) throw changed()
    const after = {
      at: at === undefined ? send.at : momentOf(at, person),
      link: link === undefined ? send.link : linkOf(link),
      note: note ?? send.note,
      marker,
    }
    if (!(await sends.changeSend(db, send, after, person.id))) throw changed()
    await noted(db, person, 'send_changed', grid, language, send.channel)
    return (await shown(db, person, grid, [(await sends.findSend(db, person.brand.id, id))!]))[0]!
  })
}

/**
 * Takes back a send that was a mistake. If it was the last one, the plan it cleared comes back,
 * unless something was planned since.
 */
export async function removeSend({ db }: Tools, person: Person, id: string): Promise<Release> {
  return save(db, async db => {
    const { send, grid, language, key, release } = await openSend(db, person, id)
    mayRecord(person, grid)
    const [last] = await sends.readSends(db, send.entry, key, send.channel)
    await sends.deleteSend(db, send, person.id)
    if (last?.id === id && send.cleared && !release.planned && release.going)
      if (!(await writeRelease(db, person.brand.id, send.entry, { ...release, planned: send.cleared }, person.id)))
        throw changed()
    await noted(db, person, 'send_removed', grid, language, send.channel)
    const now = (await readReleases(db, send.entry)).find(
      each => each.language === key && each.channel === send.channel,
    )!
    return { ...now, language }
  })
}

/** What a cell would send now, to post by hand. */
export async function postFor(
  { db }: Tools,
  person: Person,
  id: string,
  language: string,
  channel: string,
): Promise<Post> {
  const grid = await openGrid(db, person, id)
  const cell = await openCell(db, person, grid, language, channel)
  const entry = (await heldIn(db, id, [atOf(grid.type, cell.key)])).get(cell.key)!
  const post = postOf(grid.type, entry, cell.release.text, cell.channel.formatted)
  const formatted = post.parts.filter(each => each.markdown)
  const isSeen = await seenAmong(
    db,
    person,
    formatted.flatMap(each => entriesIn(each.text)),
  )
  return {
    ...post,
    parts: post.parts.map(each => (each.markdown ? { ...each, text: onlyWords(each.text, isSeen) } : each)),
  }
}

const noted = (
  db: Database,
  person: Person,
  action: 'sent' | 'send_changed' | 'send_removed',
  { entry }: OpenGrid,
  language: string,
  channel: string,
) =>
  record(db, {
    action,
    brand: person.brand.id,
    user: person.id,
    subject: entry.id,
    details: { type: entry.type, language, channel },
  })

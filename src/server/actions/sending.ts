// Channels, and the grid of each entry: where it goes, when, and what is on hold.

import { Refused } from '../../shared/errors.ts'
import { dateTime, isDay, localTime } from '../../shared/fields/date.ts'
import { longText } from '../../shared/fields/text.ts'
import { plain } from '../../shared/keys.ts'
import {
  type Channel,
  canPlan,
  canWriteFor,
  type Grid,
  mostChannels,
  type Plan,
  type Release,
  takes,
  untouched,
} from '../../shared/sending.ts'
import { checkTranslations, mergeTranslations, type Translations } from '../../shared/translations.ts'
import type { Field } from '../../shared/types.ts'
import { levelFor, needs, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { type Database, save } from '../data/database.ts'
import { type InLanguage, inMain, mainLanguage } from '../data/languages.ts'
import * as stored from '../data/sending.ts'
import type { StoredType } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { reprint } from './copy.ts'
import { languageIn, openEntry } from './entries.ts'
import { refuse } from './types.ts'

export interface ChannelInput {
  name: string
  translations?: Translations | undefined
  languages?: string[] | undefined
  formatted?: boolean | undefined
}

export const channelsOf = ({ db }: Tools, person: Person) => stored.listChannels(db, person.brand.id)

/** Checks what someone chose for a channel, against the others there are. */
function check(person: Person, input: Partial<ChannelInput>, others: Channel[]) {
  const { name, languages = [] } = input
  const wrong = languages.find(each => !person.brand.languages.includes(each))
  const same = name === undefined ? undefined : others.find(each => plain(each.name) === plain(name))
  // A removed one is only hidden, so it is better brought back than made again.
  const said = same?.removed
    ? 'A removed channel has this name. It can be brought back.'
    : 'There is already a channel by this name.'
  refuse([
    ...(same ? [{ code: 'already_exists' as const, field: 'name', message: said }] : []),
    ...(wrong
      ? [{ code: 'invalid_value' as const, field: 'languages', message: `There is no language "${wrong}" here.` }]
      : []),
    ...checkTranslations(input.translations, person.brand.languages, 'translations'),
  ])
}

const noted = (db: Database, person: Person) =>
  record(db, {
    action: 'settings_changed',
    brand: person.brand.id,
    user: person.id,
    details: { changed: ['channels'] },
  })

export async function makeChannel({ db }: Tools, person: Person, input: ChannelInput): Promise<Channel> {
  needs(person, 'types')
  return save(db, async db => {
    const others = await stored.listChannels(db, person.brand.id)
    if (others.length >= mostChannels)
      throw new Refused({ code: 'invalid_value', message: `A place can have up to ${mostChannels} channels.` })
    check(person, input, others)
    const id = await stored.addChannel(db, person.brand.id, {
      name: input.name,
      translations: mergeTranslations({}, input.translations),
      languages: [...new Set(input.languages ?? [])],
      formatted: input.formatted ?? true,
    })
    await noted(db, person)
    return (await stored.listChannels(db, person.brand.id)).find(each => each.id === id)!
  })
}

export async function editChannel(
  { db }: Tools,
  person: Person,
  id: string,
  { marker, translations, ...change }: Partial<ChannelInput> & { marker: number; removed?: boolean | undefined },
): Promise<Channel> {
  needs(person, 'types')
  return save(db, async db => {
    const all = await stored.listChannels(db, person.brand.id)
    const before = all.find(each => each.id === id)
    if (!before) throw notFound()
    check(
      person,
      { ...change, translations },
      all.filter(each => each.id !== id),
    )
    const given = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined))
    const after: Channel = {
      ...before,
      ...given,
      translations: mergeTranslations(before.translations, translations),
      marker,
    }
    if (!(await stored.changeChannel(db, person.brand.id, after)))
      throw new Refused({ code: 'changed', message: 'Someone else has just changed this channel. Look again first.' })
    await noted(db, person)
    return (await stored.listChannels(db, person.brand.id)).find(each => each.id === id)!
  })
}

/** The languages an entry of a type has a row for: its first, then the others of the place if it has them. */
export const rowsOf = (person: Person, type: StoredType) =>
  type.languages ? [type.language, ...person.brand.languages.filter(each => each !== type.language)] : [type.language]

export const codeOf = (type: StoredType, key: string) => (key === mainLanguage ? type.language : key)
export const keyOf = (type: StoredType, code: string) => (code === type.language ? mainLanguage : code)

/** Where a language of a type is kept, and which fields have their own there. */
export const atOf = (type: StoredType, key: string): InLanguage =>
  key === mainLanguage ? inMain : { key, varies: type.fields.filter(each => each.perLanguage).map(each => each.id) }

export type OpenGrid = Awaited<ReturnType<typeof openGrid>>

export async function openGrid(db: Database, person: Person, id: string) {
  const { entry, type } = await openEntry(db, person, id, 'view')
  // A type that doesn't send shows none of it.
  if (!type.sending) throw notFound()
  return { entry, type, rows: rowsOf(person, type) }
}

export async function gridOf({ db }: Tools, person: Person, id: string): Promise<Grid> {
  const { entry, type, rows } = await openGrid(db, person, id)
  const channels = await stored.listChannels(db, person.brand.id)
  return gridFrom(type, rows, channels, entry.added.at, await stored.readReleases(db, id))
}

/** The grids of entries of a type that sends, which this person can see, for a list. */
export async function gridsOf(
  db: Database,
  person: Person,
  type: StoredType,
  entries: { id: string; added: { at: string } }[],
): Promise<Map<string, Grid>> {
  const channels = await stored.listChannels(db, person.brand.id)
  const releases = await stored.releasesOf(
    db,
    entries.map(each => each.id),
  )
  const rows = rowsOf(person, type)
  return new Map(
    entries.map(each => [each.id, gridFrom(type, rows, channels, each.added.at, releases.get(each.id) ?? [])]),
  )
}

/** What an entry's grid shows: the usual channels of its type, and any other it has something for. */
export function gridFrom(
  type: StoredType,
  rows: string[],
  channels: Channel[],
  added: string,
  stored: Release[],
): Grid {
  const releases = stored
    .map(each => ({ ...each, language: codeOf(type, each.language) }))
    .filter(each => rows.includes(each.language))
  const usual = type.channels.filter(each => each.since === null || added >= each.since).map(each => each.id)
  // A channel that the type no longer has stays, while the entry has anything for it.
  const own = releases.map(each => each.channel).filter(each => !usual.includes(each))
  const shown = [...usual, ...new Set(own)].filter(id => channels.some(each => each.id === id && !each.removed))
  return { channels: shown, releases: releases.filter(each => shown.includes(each.channel)) }
}

export interface ReleaseInput {
  marker: number
  going?: boolean | undefined
  /** A day, such as 2026-12-16, or a moment with its offset. Null for none. */
  planned?: string | null | undefined
  hold?: boolean | undefined
  text?: string | null | undefined
}

export async function changeRelease(
  { db }: Tools,
  person: Person,
  id: string,
  language: string,
  channelId: string,
  { marker, text, ...plan }: ReleaseInput,
): Promise<Release> {
  return save(db, async db => {
    const grid = await openGrid(db, person, id)
    const { entry, type } = grid
    const level = levelFor(person, type.id)
    const planning = Object.values(plan).some(each => each !== undefined)
    const writing = text !== undefined
    if ((planning || !writing) && !canPlan(person.access, level)) throw mayNotPlan()
    if (writing && !canWriteFor(level))
      throw new Refused({ code: 'not_allowed', message: 'You can look at this, but not change it.' })
    const { key, release: before } = await openCell(db, person, grid, language, channelId)
    if (before.marker !== marker)
      throw new Refused({ code: 'changed', message: 'Someone else has just changed this. Look again first.' })
    const going = plan.going ?? before.going
    const after = {
      ...before,
      going,
      // Something that isn't going has nothing planned.
      planned:
        going && plan.planned !== undefined
          ? planOf(plan.planned, person.brand.timeZone)
          : going
            ? before.planned
            : null,
      hold: plan.hold ?? before.hold,
      text: writing ? textOf(text) : before.text,
    }
    if (!(await stored.writeRelease(db, person.brand.id, id, after, person.id)))
      throw new Refused({ code: 'changed', message: 'Someone else has just changed this. Look again first.' })
    if (after.text !== before.text) await reprint(db, type, { entries: [id] })
    await record(db, {
      action: 'release_changed',
      brand: person.brand.id,
      user: person.id,
      subject: id,
      details: { type: entry.type, language, channel: channelId },
    })
    const now = (await stored.readReleases(db, id)).find(each => each.language === key && each.channel === channelId)!
    return { ...now, language }
  })
}

export const mayNotPlan = () =>
  new Refused({ code: 'not_allowed', message: "You don't have permission to plan, hold or record what is sent." })

/** Planning a whole language or a channel is one change. A stale cell must stop the whole plan. */
export async function planTogether(
  { db }: Tools,
  person: Person,
  id: string,
  { planned, cells }: { planned: string | null; cells: Pick<Release, 'language' | 'channel' | 'marker'>[] },
): Promise<Grid> {
  return save(db, async db => {
    const { type, rows, entry } = await openGrid(db, person, id)
    if (!canPlan(person.access, levelFor(person, type.id))) throw mayNotPlan()
    const brand = person.brand.id
    const channels = await stored.listChannels(db, brand)
    const read = async () => gridFrom(type, rows, channels, entry.added.at, await stored.readReleases(db, id))
    const grid = await read()
    const seen = new Set<string>()
    const changed = () => new Refused({ code: 'changed', message: 'The plan changed. Look again first.' })
    const asked = cells.map(({ language, channel, marker }) => {
      const where = channels.find(each => each.id === channel)
      if (!where || !grid.channels.includes(channel) || !rows.includes(language) || !takes(where, language))
        throw notFound()
      const key = `${language}:${channel}`
      if (seen.has(key))
        throw new Refused({ code: 'invalid_value', field: 'cells', message: 'A cell was given twice.' })
      seen.add(key)
      const current = grid.releases.find(each => each.language === language && each.channel === channel)
      if ((current?.marker ?? 0) !== marker || current?.going === false) throw changed()
      return { entry: id, language: keyOf(type, language), channel, marker }
    })
    const done = await stored.planReleases(db, brand, asked, planOf(planned, person.brand.timeZone), person.id)
    if (done.length !== asked.length) throw changed()
    await record(db, {
      action: 'release_changed',
      brand,
      user: person.id,
      subject: id,
      details: { type: type.id, cells: cells.map(({ language, channel }) => ({ language, channel })) },
    })
    return read()
  })
}

/** One cell of a grid, as it is now. A channel or language that the grid doesn't show isn't found. */
export async function openCell(db: Database, person: Person, grid: OpenGrid, language: string, channelId: string) {
  const { type, rows } = grid
  const channel = (await stored.listChannels(db, person.brand.id)).find(each => each.id === channelId)
  if (!channel || channel.removed) throw notFound()
  if (!rows.includes(language)) {
    languageIn(person, type, language)
    throw notFound()
  }
  if (!takes(channel, language))
    throw new Refused({
      code: 'invalid_value',
      field: 'language',
      message: `${channel.name} doesn't take this language.`,
    })
  const key = keyOf(type, language)
  const all = await stored.readReleases(db, grid.entry.id)
  const release = all.find(each => each.language === key && each.channel === channelId) ?? untouched(key, channelId)
  return { channel, key, release }
}

const wrongPlan = () =>
  new Refused({
    code: 'invalid_value',
    field: 'planned',
    message: 'Expected a day, such as 2026-12-16, or a moment with its offset, such as 2026-12-16T09:00:00+01:00.',
  })

/** A day stays as it is. A moment is kept in UTC, with the day it falls on in the place's time zone. */
export function planOf(given: string | null, zone: string): Plan | null {
  if (given === null) return null
  if (isDay(given)) return { day: given }
  const moment = dateTime.check(given, {} as Field, zone)
  if (!moment) throw wrongPlan()
  return { day: localTime(moment.at, zone).slice(0, 10), at: moment.at }
}

function textOf(given: string | null) {
  if (given === null) return null
  const text = longText.check(given, {} as Field, '')
  if (text === undefined)
    throw new Refused({ code: 'invalid_value', field: 'text', message: `Expected ${longText.expected}.` })
  return text || null
}

// How each kind of value is written in a file, and read back. Each rule is here once, for every layout and shape.

import { findOption } from '../../shared/fields/choice.ts'
import { dateTime, isDay, isMoment, isZone, localTime, type Moment, momentAt } from '../../shared/fields/date.ts'
import { rules } from '../../shared/fields/index.ts'
import type { Field } from '../../shared/types.ts'
import type { Known } from './known.ts'
import type { Node, Out } from './yaml.ts'

/** What reading or writing a value needs to know. */
export interface Context {
  /** The place's time zone, which times without one are in. */
  zone: string
  /** The language the file is in, and the one its type was first written in. */
  code: string
  first: string
  /** What each entry that may be named is called in files, such as "person/jo-park", by its ID. */
  names: Map<string, string>
  /** The entry that each name or ID in the file stands for, when it is there and may be seen. */
  ids: Known
  /** The name of each file, by its ID. */
  files: Map<string, string>
  /**
   * In a zip of many files, the way from this file to the top of the zip, such as "../../", and the path from this
   * file to each entry in it, by its ID. Links between them are written as those paths, which Markdown viewers and
   * agents can follow. An entry that isn't in it keeps its name, as in a file of its own.
   */
  within?: { root: string; paths: Map<string, string> }
  /**
   * In a zip being brought in, the file here that each file of the zip became, by the ID the zip gives it. A path to
   * one, such as "../../files/<id>/photo.jpg", is read as that file, and a path to an entry's file is in `ids`.
   */
  fromZip?: Map<string, string>
  /** In a zip being brought in, the paths to entries of it that stay out, which links to them leave out. */
  left?: Set<string>
  /** In a folder being brought in as it is, the file of the zip that each path in a text shows, such as a picture. */
  shown?: Map<string, string>
}

type Kinded = Pick<Field, 'kind' | 'name' | 'many' | 'options' | 'unit'>

/** What reading a value gave: what the app keeps, or why it can't be read, and anything worth saying. */
export type ReadValue = { value: unknown; notice?: string } | { problem: string }

// ---------------------------------------------------------------- links, files and text

const isId = (text: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)
/** Another entry, as a file names it: its type and short name, or its ID. */
export const isEntryName = (text: string) => /^[a-z0-9_-]+\/[a-z0-9_-]+$/.test(text) || isId(text)

export const fileName = (id: string, context: Pick<Context, 'files' | 'within'>) =>
  `${context.within?.root ?? ''}files/${id}/${context.files.get(id) ?? 'file'}`
/** A file the app already has, by its place in a folder or its ID. The name after the ID is only for reading. */
const fileIn = (text: string) =>
  /^(?:(?:\.\.\/)*files\/)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/[^/]+)?$/.exec(text)?.[1]

/**
 * Formatted text, as it is written in a file: with the ID of each entry it links to, as the app's answers give them.
 * A link to an entry someone can't see is only its words already, and goes back in when the file does. In a zip of
 * many files, a link to an entry or a file in it is the path to its file.
 */
export function textOut(markdown: string, context: Pick<Context, 'files' | 'within'>) {
  const { within } = context
  if (!within) return markdown
  return markdown.replace(
    /(\]\(|\]:[ \t]*<?)(entry|file):([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/g,
    (all, start: string, kind: string, id: string) => {
      const path = kind === 'entry' ? within.paths.get(id) : context.files.has(id) ? fileName(id, context) : undefined
      return path ? `${start}${encodeURI(path)}` : all
    },
  )
}

/**
 * Formatted text from a file. A link that names an entry by its type and short name is kept with its ID. In a zip, so
 * is one that is the path to an entry's file, and one to a file of the zip becomes that file.
 */
export function textIn(markdown: string, context: Pick<Context, 'ids' | 'fromZip' | 'shown'>) {
  const named = markdown.replace(
    /(\]\(|\]:[ \t]*<?)entry:([a-z0-9_-]+\/[a-z0-9_-]+)/g,
    (all, start: string, name: string) => {
      const id = context.ids.get(name)
      return id ? `${start}entry:${id}` : all
    },
  )
  const { fromZip } = context
  if (!fromZip) return named
  return named.replace(/(\]\(|\]:[ \t]*<?)([^\s()<>:]+)/g, (all, start: string, path: string) => {
    let plain = path
    try {
      plain = decodeURI(path)
    } catch {}
    // A link to a heading in another entry keeps the heading, as it was written, so that nothing in it can end the
    // link or the line.
    const to = plain.replace(/#[\s\S]*$/, '')
    const heading = /#[^\s)#]*$/.exec(path)?.[0] ?? ''
    const entry = context.ids.get(plain) ?? (to && context.ids.get(to))
    if (entry) return `${start}entry:${entry}${context.ids.get(plain) ? '' : heading}`
    const file = fileIn(plain) ?? context.shown?.get(plain)
    return file ? `${start}file:${fromZip.get(file) ?? file}` : all
  })
}

/** Every entry a text names by its type and short name, to look them up. */
export const namesInText = (markdown: string) =>
  [...markdown.matchAll(/(?:\]\(|\]:[ \t]*<?)entry:([a-z0-9_-]+\/[a-z0-9_-]+)/g)].map(each => each[1]!)

/**
 * The ID of every entry a text may link to, to look them up. It counts those in code too, since reading a long text
 * for its links alone takes a while.
 */
export const idsInText = (markdown: string) =>
  [...markdown.matchAll(/entry:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/g)].map(each => each[1]!)

// ---------------------------------------------------------------- times

/** How far a zone's clocks are from UTC at a moment, in minutes. */
const offsetIn = (at: string, zone: string) =>
  Math.round((Date.parse(`${localTime(at, zone).replace(' ', 'T')}Z`) - Date.parse(at)) / 60_000)
const offsetOf = (written: string) => {
  if (written === 'Z') return 0
  const [, sign, hours, minutes] = /^([+-])(\d\d):(\d\d)$/.exec(written)!
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes))
}

/**
 * A suggestion until the maintainer agrees. A time is written in the place's time, with its zone after it only
 * when it isn't the place's. One with an offset keeps its moment, in the zone it had if the offset fits that, or
 * else in the place's, and says so when the offset fits neither. An offset and a zone that disagree are a mistake.
 */
export function timeIn(text: string, zone: string, had?: string): { value: string | Moment; notice?: string } | string {
  const expected = 'a date such as 2027-01-16, or a date and time such as 2027-01-16 15:00'
  if (isDay(text)) return { value: text }
  const found = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)(?:\.\d+)?(Z|[+-]\d\d:\d\d)?(?: ([\w/+-]+))?$/.exec(text)
  if (!found) return `It must be ${expected}.`
  const [, day, time, offset, named] = found as unknown as [string, string, string, string?, string?]
  if (!isDay(day) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) return `It must be ${expected}.`
  if (named !== undefined && !isZone(named)) return `"${named}" isn't a time zone, such as Europe/Paris.`
  if (!offset) {
    const where = named ?? zone
    return { value: { at: momentAt(`${day} ${time}`, where), zone: where } }
  }
  const at = new Date(Date.parse(`${day}T${time}${offset}`)).toISOString()
  const fits = (each: string) => offsetIn(at, each) === offsetOf(offset)
  if (named !== undefined)
    return fits(named) ? { value: { at, zone: named } } : `${offset} isn't the time in ${named} then.`
  if (had && fits(had)) return { value: { at, zone: had } }
  if (fits(zone)) return { value: { at, zone } }
  const notice = `Written as ${time.slice(0, 5)} at ${offset}, which is ${localTime(at, zone).slice(11, 16)} in ${zone}. It is kept at that moment, in ${zone} time.`
  return { value: { at, zone }, notice }
}

/** When something was, for the log, a plan or a send: a day alone, or a moment in the place's time. */
export const whenOut = (at: string, day: string | null, zone: string) => day ?? localTime(at, zone)

/** A day, or a moment with its offset, as the actions take them. What is worth saying about it goes in notices. */
export function whenIn(text: string, zone: string, notices?: Set<string>): string | undefined {
  const read = timeIn(text, zone)
  if (typeof read === 'string') return undefined
  if (read.notice) notices?.add(read.notice)
  return isMoment(read.value) ? read.value.at : read.value
}

// ---------------------------------------------------------------- each kind

// A choice has one name, the same in the file of every language.
const optionName = (field: Kinded, id: string) => field.options?.find(each => each.id === id)?.name ?? id
const optionIn = (field: Kinded, name: string) => findOption(field as Field, name)?.id

/** A value as a file holds it. Links to what someone can't see are left out. */
export function valueOut(field: Kinded, value: unknown, context: Context): Out | undefined {
  if (value === undefined || value === null) return undefined
  const list = (each: Out[]) => (field.many ? each : each[0])
  switch (field.kind) {
    case 'link': {
      const shown = (value as string[]).flatMap(id => context.within?.paths.get(id) ?? context.names.get(id) ?? [])
      return shown.length ? list(shown) : undefined
    }
    case 'file':
      return list((value as string[]).map(id => fileName(id, context)))
    case 'rich_text':
      return textOut(value as string, context)
    case 'date_time':
      return dateTime.toText!(value as string | Moment, field as Field, context.zone) as string
    case 'choice':
      return optionName(field, value as string)
    case 'choices':
      return (value as string[]).map(each => optionName(field, each))
    default:
      return value as Out
  }
}

/** Words as they were written, also when YAML would read them as a number or yes or no. */
const wordsOf = (node: Node) => (node.is === 'value' ? (node.value === null ? '' : node.written) : undefined)
const itemsOf = (node: Node) => (node.is === 'list' ? node.items : [node])

/** Turns what a file says into what the app keeps. What isn't right is said in the words the app uses. */
export function valueIn(field: Kinded, node: Node, context: Context, had?: unknown): ReadValue {
  if (node.is === 'value' && node.value === null) return { value: null }
  const must = { problem: `"${field.name}" must be ${rules[field.kind].expected}.` }
  switch (field.kind) {
    case 'number': {
      if (node.is !== 'value') return must
      const value =
        typeof node.value === 'number' ? node.value : rules.number.fromText!(node.written, field as Field, '')
      return value === undefined ? must : { value }
    }
    case 'toggle': {
      if (node.is !== 'value') return must
      const value =
        typeof node.value === 'boolean' ? node.value : rules.toggle.fromText!(node.written, field as Field, '')
      return value === undefined ? must : { value }
    }
    case 'date_time': {
      const text = wordsOf(node)
      if (text === undefined) return must
      const read = timeIn(text, context.zone, (had as Moment | undefined)?.zone)
      return typeof read === 'string' ? { problem: `"${field.name}": ${read}` } : read
    }
    case 'choice': {
      const text = wordsOf(node)
      const id = text === undefined ? undefined : optionIn(field, text)
      return id ? { value: id } : { problem: `"${text ?? ''}" isn't one of the choices of "${field.name}".` }
    }
    case 'choices': {
      const ids: string[] = []
      for (const each of itemsOf(node)) {
        const text = wordsOf(each)
        const id = text === undefined ? undefined : optionIn(field, text)
        if (!id) return { problem: `"${text ?? ''}" isn't one of the choices of "${field.name}".` }
        ids.push(id)
      }
      return { value: ids }
    }
    case 'tags': {
      const words = itemsOf(node).map(wordsOf)
      return words.every(each => each !== undefined) ? { value: words } : must
    }
    case 'link': {
      const ids: string[] = []
      for (const each of itemsOf(node)) {
        const name = wordsOf(each) ?? ''
        if (context.left?.has(name)) continue
        const id = context.ids.get(name)
        if (!id) return { problem: `"${field.name}" links to something that isn't there.` }
        ids.push(id)
      }
      return { value: ids }
    }
    case 'file': {
      const ids: string[] = []
      for (const each of itemsOf(node)) {
        const written = fileIn(wordsOf(each) ?? '')
        const id = written && (context.fromZip?.get(written) ?? written)
        if (!id)
          return {
            problem: `"${field.name}" can only have files the app has. Add it on the page, or bring a folder with it.`,
          }
        ids.push(id)
      }
      return { value: ids }
    }
    case 'rich_text': {
      const text = wordsOf(node)
      return text === undefined ? must : { value: textIn(text, context) }
    }
    default: {
      const text = wordsOf(node)
      return text === undefined ? must : { value: text }
    }
  }
}

/** The names of entries that a value from a file mentions, to look them all up at once. */
export function namesIn(kind: Field['kind'], node: Node): string[] {
  if (kind === 'link') return itemsOf(node).flatMap(each => wordsOf(each) ?? [])
  if (kind === 'rich_text' || kind === 'long_text') return node.is === 'value' ? namesInText(node.written) : []
  return []
}

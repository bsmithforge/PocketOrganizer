// The rules for every kind of field. Adding a kind means adding it here and to the list in types.ts.

import { plain } from '../keys.ts'
import type { Field, Kind } from '../types.ts'
import { choice, choices, tags } from './choice.ts'
import { date, dateTime, isMoment } from './date.ts'
import { number, toggle } from './number.ts'
import { pointer } from './pointer.ts'
import { hasFormatting, richText } from './rich-text.ts'
import { isEmpty, type Rules } from './rules.ts'
import { email, longText, phone, text, url } from './text.ts'

export { isEmpty }

export const rules = {
  text,
  long_text: longText,
  rich_text: richText,
  number,
  toggle,
  date,
  date_time: dateTime,
  choice,
  choices,
  tags,
  link: pointer,
  file: pointer,
  url,
  email,
  phone,
} as Record<Kind, Rules>

/** A value in words, for people to read. */
export function inWords(value: unknown, field: Field, zone: string) {
  const words = rules[field.kind].toText?.(value, field, zone) ?? ''
  return Array.isArray(words) ? words.join(', ') : words
}

/** The separate parts of a value, for making options or tags from it. */
export function partsOf(value: unknown, field: Field, zone: string): string[] {
  const words = rules[field.kind].toText?.(value, field, zone) ?? ''
  return (Array.isArray(words) ? words : [words]).map(each => each.trim()).filter(Boolean)
}

const searched: Kind[] = ['text', 'long_text', 'rich_text', 'number', 'tags', 'url', 'email', 'phone']

/** The words that searching looks through. Choices and links are found by what they are called instead. */
export function wordsIn(kind: Kind, value: unknown): string {
  if (!searched.includes(kind)) return ''
  // Without its unit, which can change later.
  const text = [rules[kind].toText!(value, { kind } as Field, 'UTC')].flat().join('\n')
  return plain(kind === 'phone' ? `${text}\n${rules.phone.sort!(value)}` : text)
}

const splitList = (text: string) =>
  text
    .split(/[,;\n]/)
    .map(each => each.trim())
    .filter(Boolean)

/**
 * Gives a value the form of another kind. Gives nothing if it doesn't fit, rather than
 * keeping half of it. "loses" means that something, such as formatting, is left behind.
 */
export function convert(
  value: unknown,
  from: Field,
  to: Field,
  zone: string,
): { value: unknown; loses: boolean } | undefined {
  const parts = partsOf(value, from, zone)
  let made: unknown
  if (to.kind === 'tags' || to.kind === 'choices') {
    const list = parts.length === 1 && !holdsSeveral(from) ? splitList(parts[0]!) : parts
    made = to.kind === 'tags' ? list : list.map(each => rules.choice.fromText!(each, to, zone))
  } else {
    if (parts.length > 1 && to.kind === 'choice') return undefined
    made = rules[to.kind].fromText?.(parts.join(', '), to, zone)
  }
  if (isEmpty(made)) return undefined
  const checked = rules[to.kind].check(made, to, zone)
  if (isEmpty(checked)) return undefined
  // A time of day has no place in a plain date, nor has formatting in plain words.
  const loses =
    (from.kind === 'rich_text' && hasFormatting(value as string)) ||
    (from.kind === 'date_time' && to.kind === 'date' && isMoment(value))
  return { value: checked, loses }
}

const holdsSeveral = ({ kind }: Field) => kind === 'choices' || kind === 'tags'

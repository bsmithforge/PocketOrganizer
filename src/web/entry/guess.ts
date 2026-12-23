// What kind a field of an entry's own is, guessed from the first value someone types in it.

import type { Kind } from '../../shared/types.ts'

/** Kinds that are typed, so that what is typed first can say which of them it is. */
export const typed: Kind[] = ['text', 'number', 'date', 'url', 'email', 'phone']

/** Guesses the kind from the first value that is typed, such as a number or a web address. */
export function guessKind(text: string): Kind {
  const value = text.trim()
  // Long runs of digits, or a nought in front, are more often a code than an amount.
  if (/^[-+]?(0|[1-9]\d{0,6})([.,]\d+)?$/.test(value)) return 'number'
  if (/^\d{4}-\d\d-\d\d$/.test(value)) return 'date'
  if (/^(https?:\/\/|www\.)\S+\.\S+$/i.test(value)) return 'url'
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'email'
  // Digits alone are more often a code. A telephone number has a plus, spaces or brackets.
  if (/^\+?[\d\s()-]{7,}$/.test(value) && /\d{3}/.test(value) && /[\s()+-]/.test(value)) return 'phone'
  return 'text'
}

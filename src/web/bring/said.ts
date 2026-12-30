// What bringing something in adds up to, in words: the button before, and the notice after.

import type { TFunction } from 'i18next'
import type { FileChange } from '../../shared/as-file.ts'
import type { ImportCard, ImportDone, ImportPast, ImportShape } from '../../shared/imports.ts'
import { formatList, languageName } from '../text/format.ts'

export interface Choices {
  /** For each clash, by the path of its file and then its part. */
  keep: Record<string, Record<string, 'file' | 'here'>>
  /** For each name a type doesn't have, by the type's key and then the name. Kept on the entries until said. */
  unknown: Record<string, Record<string, 'type' | 'keep' | 'leave'>>
  trash: string[]
  /** Changes to the type suggested for a folder, by its key. */
  shape: Record<string, ImportShape>
  /** Whether a folder's languages that aren't here are added, which they are until someone says not. */
  languages: boolean
  /** For each type that asks, by its key and then a channel: where its new entries were before. */
  past: Record<string, Record<string, ImportPast>>
}

export const clashesOf = (card: ImportCard) => card.changes?.filter(each => each.clash) ?? []

/** What was chosen for a clash, which goes by the file it is in when an entry has more than one. */
export const keptOf = (choices: Choices, card: ImportCard, change: FileChange) =>
  choices.keep[change.file ?? card.path]?.[change.part]

/** A field's name, with which language or file it is about when the entry has more than one file. */
export const fieldIn = (t: TFunction, card: ImportCard, change: FileChange, field: string) =>
  card.also?.length
    ? t('bring.fieldIn', {
        field,
        where: change.language ? languageName(change.language) : (change.file ?? card.path),
      })
    : field

/** It waits for a choice, so the server gives these first. */
export const waits = (card: ImportCard) => Boolean(card.unknown?.length) || clashesOf(card).length > 0

/** What a record has under a name from a file, which can be anything, such as "constructor". */
export const under = <T>(record: Record<string, T> | undefined, name: string): T | undefined =>
  record && Object.hasOwn(record, name) ? record[name] : undefined

export const said = (choices: Choices, type: string, name: string) =>
  under(under(choices.unknown, type), name) ?? 'keep'

/** A value as a file holds it, in words. */
export const valueSaid = (value: unknown): string => {
  if (Array.isArray(value)) return formatList(value.map(valueSaid))
  return value && typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** Whether anything in a changed entry comes in, with what was chosen. */
export const changesIt = (card: ImportCard, choices: Choices) =>
  Boolean(card.changes?.some(each => !each.clash || keptOf(choices, card, each) === 'file')) ||
  Boolean(card.unknown?.some(each => said(choices, card.type, each.name) !== 'leave'))

type Counted = Record<'added' | 'changed' | 'trashed', number> & { types?: number }

/** The first says what it is a number of. The rest only say how many. */
function parts(
  t: TFunction,
  { added, changed, trashed, types = 0 }: Counted,
  noun: (count: number) => string,
  done: boolean,
) {
  const said: string[] = []
  const first = (count: number) => ({ count, noun: noun(count) })
  if (added) said.push(t(done ? 'bring.addedFirst' : 'bring.addFirst', first(added)))
  if (changed)
    said.push(
      said.length
        ? t(done ? 'bring.changedThen' : 'bring.changeThen', { count: changed })
        : t(done ? 'bring.changedFirst' : 'bring.changeFirst', first(changed)),
    )
  if (trashed)
    said.push(
      said.length
        ? t(done ? 'bring.trashedThen' : 'bring.trashThen', { count: trashed })
        : t(done ? 'bring.trashedFirst' : 'bring.trashFirst', first(trashed)),
    )
  // Only once they were made. The button has words of its own for them.
  if (types)
    said.push(t(said.length ? 'bring.madeThen' : 'bring.madeFirst', { types: t('bring.typeCount', { count: types }) }))
  return said.length ? formatList(said) : undefined
}

export const buttonSays = (t: TFunction, counts: Counted, noun: (count: number) => string) =>
  parts(t, counts, noun, false) ?? t('bring.button')

export function doneSays(t: TFunction, done: ImportDone, name: string, noun: (count: number) => string) {
  const what = parts(t, done, noun, true)
  return [what ? t('bring.done', { what, name }) : t('bring.doneBare', { name }), ...done.notices].join(' ')
}

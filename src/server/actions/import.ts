// Bringing in a zip of files: sending it, looking at what it would do a page at a time, and then bringing it in, or
// letting it go. See import-plan.ts for how it is read, and import-bring.ts for how it comes in.

import { can } from '../../shared/access.ts'
import type { Linked } from '../../shared/entries.ts'
import type { ImportCard, ImportCards, ImportChoices, ImportPreview, ImportType } from '../../shared/imports.ts'
import { levelFor, notFound, type Person, seesEntry } from '../access.ts'
import type { Database } from '../data/database.ts'
import { readMany } from '../data/entries.ts'
import { listTypes } from '../data/types.ts'
import type { Tools } from '../tools.ts'
import { pointedIn } from './as-file.ts'
import { showMany } from './find.ts'
import { heldWith, hold, letGo } from './held.ts'
import { changed, oneAtATime } from './import-bring.ts'
import { checkChoices } from './import-choices.ts'
import { folderLook } from './import-folder.ts'
import { fewNotices, namedInBatches, type Plan, type PlannedEntry, planImport } from './import-plan.ts'
import { isId } from './import-read.ts'
import { shortCard } from './search.ts'

/** How many cards each page has, and how many letters they have together, unless one alone has more. */
const page = { cards: 50, letters: 1_000_000 }

function pageOf(cards: ImportCard[], after: number) {
  let end = after
  let letters = 0
  while (end < cards.length && end - after < page.cards) {
    letters += JSON.stringify(cards[end]).length
    if (end > after && letters > page.letters) break
    end++
  }
  return { some: cards.slice(after, end), next: end < cards.length ? String(end) : null }
}

/** Takes in a zip, and gives what bringing it in would do. */
export async function sendImport(
  tools: Tools,
  person: Person,
  content: ReadableStream<Uint8Array>,
  into?: string | undefined,
) {
  // A type that can't be changed, or can't be seen, is not found, before anything is taken in.
  if (into !== undefined && levelFor(person, into) !== 'edit') throw notFound()
  const key = await hold(tools, person, content, into)
  try {
    return await previewImport(tools, person, key)
  } catch (error) {
    // A zip that can't be read isn't kept, since nothing can be done with it.
    await letGo(tools, person, key)
    throw error
  }
}

/** What bringing in a zip that was sent would do, worked out again, with the choices made so far checked. */
export async function previewImport(
  tools: Tools,
  person: Person,
  key: string,
  choices?: Omit<ImportChoices, 'marker'>,
): Promise<ImportPreview> {
  const plan = await oneAtATime(tools, person, () => planImport(tools, person, key, choices))
  if (choices) checkChoices(person, plan, choices, { choosing: true })
  const cards = cardsOf(plan)
  const first = pageOf(cards, 0)
  heldWith(tools, person, key).cards = cards
  const count = (is: ImportCard['is']) => cards.filter(each => each.is === is).length
  return {
    id: key,
    marker: plan.marker,
    place: {
      ...(plan.place.timeZone ? { timeZone: plan.place.timeZone } : {}),
      languages: (plan.place.languages?.languages ?? []).filter(each => !person.brand.languages.includes(each)),
      lacking: plan.place.lacking ?? [],
      channels: plan.place.channels.map(each => each.name),
      ...(plan.place.refused.length ? { refused: plan.place.refused } : {}),
    },
    types: plan.types.map(type => typeOf(person, type)),
    counts: {
      added: count('added'),
      changed: count('changed'),
      clashes: cards.filter(each => each.changes?.some(change => change.clash)).length,
      same: count('same'),
      missing: count('missing'),
      unreadable: count('unreadable'),
    },
    cards: await withCards(tools.db, person, first.some),
    next: first.next,
    files: plan.bring.length,
    brings: plan.bring.map(each => plan.bundle.files.get(each)?.file.path ?? each),
    stays: plan.bundle.others,
    notices: plan.notices,
  }
}

/** The cards of the last preview, after the first ones. */
export async function importCards(
  tools: Pick<Tools, 'db' | 'held'>,
  person: Person,
  key: string,
  after: number,
): Promise<ImportCards> {
  const { some, next } = pageOf(heldWith(tools, person, key).cards ?? [], after)
  return { cards: await withCards(tools.db, person, some), next }
}

/** The ID of everything that a card's changes and values point at. */
const pointedFrom = ({ changes = [], values = {} }: Pick<ImportCard, 'changes' | 'values'>) => {
  const inValues = Object.values(values).flat()
  return [
    ...new Set([
      ...pointedIn(changes),
      ...inValues.filter((each): each is string => typeof each === 'string' && isId(each)),
    ]),
  ]
}

/**
 * Gives each card of an entry that is here its name and card as they are now, a page at a time, and each card the
 * names of the entries it links to, all asked for at once.
 * Someone may have lost sight of an entry since the preview, or it may have gone to the trash or been deleted. Then
 * nothing the preview learned from it is given again, and a missing one isn't listed, as if it weren't there.
 */
async function withCards(db: Database, person: Person, cards: ImportCard[]): Promise<ImportCard[]> {
  const pointed = await namedInBatches(db, person.brand.id, [...new Set(cards.flatMap(pointedFrom))])
  // One that is hidden from this person has no name here, as one that isn't there.
  const named = new Map(pointed.filter(each => levelFor(person, each.type) !== 'none').map(each => [each.id, each]))
  const ids = cards.flatMap(each => (each.entry ? [each.entry] : []))
  const types = ids.length ? await listTypes(db, person.brand.id) : []
  const seen = (await readMany(db, person.brand.id, ids, false)).filter(each =>
    seesEntry(person, { type: each.type, trashed: each.trashed !== null }),
  )
  const found = new Map((await showMany(db, person, types, seen)).map(each => [each.id, each]))
  return cards.flatMap((each): ImportCard[] => {
    const linked = [...(each.linked ?? []), ...pointedFrom(each).flatMap(id => named.get(id) ?? [])]
    const card = linked.length ? { ...each, linked } : each
    if (card.entry === undefined) return [card]
    const entry = found.get(card.entry)
    const type = entry && types.find(each => each.id === entry.type)
    if (entry && type) return [{ ...card, title: entry.title, card: shortCard(type, entry) }]
    if (card.is === 'missing') return []
    return [{ path: card.path, is: 'unreadable', type: card.type, title: card.path, mistakes: changed().problems }]
  })
}

/** Lets go of a zip that was sent, without bringing it in. */
export const cancelImport = (tools: Pick<Tools, 'held'>, person: Person, key: string) => letGo(tools, person, key)

function typeOf(person: Person, type: Plan['types'][number]): ImportType {
  const { here, made } = type
  const read = made?.read
  const keyOf = (id: string) => made?.type.fields.find(each => each.id === id)?.key
  return {
    key: type.key,
    name: here?.name ?? read?.name ?? type.called?.name ?? type.key,
    plural: here?.plural ?? read?.plural ?? type.called?.plural ?? type.key,
    ...(here ? { id: here.id } : {}),
    // One that can't be made as it is now still has the look it would be made with.
    ...(made
      ? {
          icon: made.type.icon,
          color: made.type.color,
          language: made.type.language,
          // By key, since the IDs of its fields are made anew each time it is planned.
          dates: made.type.dates.map(({ field, end, place, yearly }) => ({
            field: keyOf(field)!,
            ...(end ? { end: keyOf(end)! } : {}),
            ...(place ? { place: keyOf(place)! } : {}),
            yearly,
          })),
          fields: made.type.fields.map(({ key, name, kind, title, inList, options, unit }) => ({
            ...{ key, name, kind, title, inList },
            ...(options ? { options } : {}),
            ...(unit ? { unit } : {}),
          })),
        }
      : type.folder?.suggested
        ? folderLook
        : {}),
    ...(type.refused.length ? { refused: type.refused } : {}),
    unknown: [...type.unknown.values()].map(({ name, kind, count }) => ({ name, kind, count })),
    canAdd: can(person.access, 'types'),
    ...(type.folder?.suggested ? { suggested: type.folder.suggested } : {}),
    ...(type.folder?.past ? { past: type.folder.past } : {}),
  }
}

/** Clashes and names a type doesn't have first, since they wait for a choice, then what comes in, and the same last. */
function cardsOf(plan: Plan): ImportCard[] {
  const order = ['added', 'changed', 'missing', 'unreadable', 'same']
  const waits = (card: ImportCard) => Boolean(card.unknown?.length || card.changes?.some(each => each.clash))
  // What comes in too isn't here to be looked up, so it is named from the zip.
  const coming = new Map(plan.entries.filter(each => each.is === 'added').map(each => [each.id, each]))
  const linkedIn = (entry: PlannedEntry): Linked[] =>
    pointedFrom(entry).flatMap(id => {
      const to = coming.get(id)
      return to ? [{ id: to.id, type: to.type.here?.id ?? to.type.key, title: to.title, trashed: false }] : []
    })
  const cards: ImportCard[] = plan.entries.map(entry => {
    const linked = linkedIn(entry)
    return {
      path: entry.path,
      is: entry.is,
      type: entry.type.key,
      ...(entry.is === 'added' || !entry.there ? {} : { entry: entry.id }),
      title: entry.title,
      ...(entry.is === 'added' && entry.values ? { values: entry.values } : {}),
      ...(entry.changes.length ? { changes: entry.changes } : {}),
      ...(linked.length ? { linked } : {}),
      ...(entry.unknown.length ? { unknown: entry.unknown } : {}),
      ...(entry.mistakes.length ? { mistakes: entry.mistakes } : {}),
      ...(entry.notices.length ? { notices: fewNotices([...new Set(entry.notices)]) } : {}),
      ...(entry.files.length > 1 ? { also: entry.files.slice(1).map(each => each.path) } : {}),
    }
  })
  for (const each of plan.missing)
    cards.push({ path: each.path, is: 'missing', type: each.type.key, entry: each.id, title: each.title })
  for (const each of plan.unreadable)
    cards.push({
      path: each.path,
      is: 'unreadable',
      type: /^(?:.*\/)?types\/([^/]+)\.md$/.exec(each.path)?.[1] ?? '',
      title: each.path,
      mistakes: each.mistakes,
    })
  const rank = (card: ImportCard) => (waits(card) ? -1 : order.indexOf(card.is))
  return cards
    .map((card, i) => ({ card, i }))
    .sort((a, b) => rank(a.card) - rank(b.card) || a.i - b.i)
    .map(each => each.card)
}

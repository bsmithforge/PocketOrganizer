// Saved views. Each is only for whoever made it, until they share it.

import { can } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import { checkTranslations, mergeTranslations, type Translations } from '../../shared/translations.ts'
import { mostOf, type Shape, type View } from '../../shared/views.ts'
import { levelFor, notFound, type Person } from '../access.ts'
import { type Action, record } from '../data/activity.ts'
import { type Database, save } from '../data/database.ts'
import { nameEntries } from '../data/entries.ts'
import { listTypes, type StoredType } from '../data/types.ts'
import * as stored from '../data/views.ts'
import type { Tools } from '../tools.ts'
import { seenTypes } from './entries.ts'
import { checkShape } from './find.ts'
import { findType, isLanes, refuse } from './types.ts'

interface NewView {
  type: string
  name: string
  shared: boolean
  shape: Shape
  translations?: Translations | undefined
}

/** What everyone has takes more than being able to look. Those who define types look after it too. */
const canChange = (person: Person, { by, shared, type }: stored.StoredView) =>
  shared
    ? levelFor(person, type) === 'edit' && (by.id === person.id || can(person.access, 'types'))
    : by.id === person.id

/** The entries that the conditions of a view mention. */
const mentioned = (type: StoredType, { conditions }: Shape) =>
  conditions.filter(
    each =>
      Array.isArray(each.value) &&
      (each.field.startsWith('extra:link:') ||
        type.fields.some(({ id, kind }) => id === each.field && kind === 'link')),
  )

/**
 * A board whose field of lanes was removed or deleted takes the type's lanes, as one that chose none does, until the
 * field is back. Only what is kept falls back: a field that someone sends is checked.
 */
function lanesThere(type: StoredType, shape: Shape): Shape {
  if (shape.lanes === undefined || isLanes(type.fields, shape.lanes)) return shape
  const { lanes: _, ...rest } = shape
  return rest
}

async function showViews(db: Database, person: Person, views: stored.StoredView[]): Promise<View[]> {
  const types = await listTypes(db, person.brand.id)
  const links = views.map(view => mentioned(types.find(each => each.id === view.type)!, view.shape))
  const ids = [...new Set(links.flat().flatMap(each => each.value as string[]))]
  const seen = (await nameEntries(db, person.brand.id, ids)).filter(each => levelFor(person, each.type) !== 'none')
  return views.map((view, i) => ({
    ...view,
    canChange: canChange(person, view),
    shape: {
      ...lanesThere(types.find(each => each.id === view.type)!, view.shape),
      conditions: view.shape.conditions.map(each => {
        if (!links[i]!.includes(each)) return each
        const shown = (each.value as string[]).map(id => (seen.some(one => one.id === id) ? id : 'other'))
        return { ...each, value: [...new Set(shown)] }
      }),
    },
  }))
}

export async function viewsOf({ db }: Tools, person: Person, type?: string): Promise<View[]> {
  if (type) await findType(db, person, type, 'view')
  const types = seenTypes(person, type === undefined ? undefined : [type])
  return showViews(db, person, await stored.listViews(db, person.brand.id, { person: person.id, types }))
}

async function find(db: Database, person: Person, id: string) {
  const [view] = await stored.listViews(db, person.brand.id, { person: person.id, types: seenTypes(person), id })
  if (!view) throw notFound()
  return view
}

const about = (person: Person, id: string, action: Action, type: string) => ({
  action,
  brand: person.brand.id,
  user: person.id,
  subject: id,
  details: { type },
})

/** Everyone gets a shared view, so it takes more than being able to look. */
function needsToShare(person: Person, type: string) {
  if (levelFor(person, type) !== 'edit')
    throw new Refused({
      code: 'not_allowed',
      message: 'Only people who can change these entries can share a view of them.',
    })
}

/** Its record can say more, such as the field that a board was made with, so that the board can be taken back. */
export async function makeView(
  { db }: Tools,
  person: Person,
  { type: id, translations, ...input }: NewView,
  details: Record<string, string> = {},
): Promise<View> {
  return save(db, async db => {
    const type = await findType(db, person, id, 'view')
    refuse(checkTranslations(translations, person.brand.languages, 'translations'))
    if (input.shared) needsToShare(person, id)
    const { shape } = await checkShape(db, person, type, input.shape)
    const all = await stored.listViews(db, person.brand.id, { person: person.id, types: [id] })
    if (all.filter(each => each.by.id === person.id).length >= mostOf.views)
      throw new Refused({ code: 'invalid_value', message: `You can have up to ${mostOf.views} views of one type.` })
    const made = await stored.addView(db, person.brand.id, person.id, id, {
      ...input,
      shape,
      translations: mergeTranslations({}, translations),
    })
    await record(db, { ...about(person, made, 'view_added', id), details: { type: id, ...details } })
    return (await showViews(db, person, [await find(db, person, made)]))[0]!
  })
}

export async function editView(
  { db }: Tools,
  person: Person,
  id: string,
  change: Partial<Omit<NewView, 'type'>> & { marker: number },
): Promise<View> {
  return save(db, async db => {
    const before = await find(db, person, id)
    needsToChange(person, before)
    refuse(checkTranslations(change.translations, person.brand.languages, 'translations'))
    const translations = mergeTranslations(before.translations, change.translations)
    const { name = before.name, shared = before.shared, marker } = change
    if (shared && !before.shared) needsToShare(person, before.type)
    const type = await findType(db, person, before.type, 'view')
    const shape = change.shape ? (await checkShape(db, person, type, change.shape)).shape : before.shape
    if (!(await stored.changeView(db, person.brand.id, { ...before, name, shared, shape, translations, marker })))
      throw new Refused({ code: 'changed', message: 'Someone else has just changed this view. Look again first.' })
    await record(db, about(person, id, 'view_changed', before.type))
    const after = { ...before, name, shared, shape, translations, marker: marker + 1 }
    return (await showViews(db, person, [after]))[0]!
  })
}

export async function removeView({ db }: Tools, person: Person, id: string) {
  await save(db, async db => {
    const view = await find(db, person, id)
    needsToChange(person, view)
    await stored.removeView(db, person.brand.id, id)
    await record(db, about(person, id, 'view_deleted', view.type))
  })
}

function needsToChange(person: Person, view: stored.StoredView) {
  if (!canChange(person, view))
    throw new Refused({ code: 'not_allowed', message: 'You can use this view, but not change it for everyone.' })
}

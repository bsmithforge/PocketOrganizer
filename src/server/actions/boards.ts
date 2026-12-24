// Boards: the entries of a type in lanes, one for each option of a single choice field.

import { type Problem, Refused } from '../../shared/errors.ts'
import type { Board, MadeBoard, Shape } from '../../shared/views.ts'
import { needs, notFound, type Person } from '../access.ts'
import { detailsOf, record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import { findLanes } from '../data/find.ts'
import { heldBefore } from '../data/history.ts'
import { usedOptions } from '../data/values.ts'
import type { Tools } from '../tools.ts'
import { languageIn } from './entries.ts'
import type { FieldInput } from './field-check.ts'
import { around, checkShape, listed } from './find.ts'
import { type Page, readPage, writePlace, wrongPlace } from './page.ts'
import { editType, findType, isLanes, oneType, saveType } from './types.ts'
import { makeView, removeView, viewsOf } from './views.ts'

/** A board made with a field of its own can be taken back for this long, with the field. */
const takenBackWithin = 60 * 60 * 1000

export async function boardOf(
  { db }: Tools,
  person: Person,
  {
    type: id,
    text,
    shape,
    language,
    lane,
    ...page
  }: Page & { type: string; text: string; shape: Shape; language?: string | undefined; lane?: string | undefined },
): Promise<Board> {
  const type = await findType(db, person, id, 'view')
  const at = languageIn(person, type, language)
  const { asked, linked, lanes } = await checkShape(db, person, type, { ...shape, display: 'board' })
  if (!lanes)
    throw new Refused({
      code: 'invalid_value',
      field: 'shape.lanes',
      message: 'This type has no single choice field whose options could be lanes.',
    })
  const only = lane === undefined ? undefined : lane === 'none' ? null : lane
  if (only && !lanes.options.includes(only))
    throw new Refused({ code: 'invalid_value', field: 'lane', message: 'There is no such lane.' })
  const place = readPage(page)
  if (place.after && only === undefined) throw wrongPlace()
  const here = around(person, at)
  const found = await findLanes(db, here, type, { ...asked, trashed: false, text }, lanes, { lane: only, ...place })
  if (!found) throw wrongPlace()
  const entries = await listed(
    db,
    person,
    type,
    found.flatMap(each => each.rows),
    at,
  )
  return {
    field: lanes.field,
    lanes: found.map(({ value, rows, entries: count, next }) => ({
      value,
      entries: count,
      items: rows.flatMap(each => entries.get(each) ?? []),
      next: writePlace(next),
    })),
    linked,
  }
}

interface NewBoard {
  /** Of the field. */
  name: string
  lanes: string[]
  /** Of the view. */
  view: string
  shape: Shape
}

/**
 * Adds a single choice field to a type, whose options are the lanes of its boards from now on, and saves the board as
 * a view at once, so that it is on the Boards page. Only for this person, until they share it.
 */
export async function makeBoard(tools: Tools, person: Person, id: string, input: NewBoard): Promise<MadeBoard> {
  needs(person, 'types')
  return save(tools.db, async db => {
    const inside = { ...tools, db }
    const before = await oneType({ db }, person, id)
    const field: FieldInput = {
      name: input.name,
      kind: 'choice',
      title: false,
      help: '',
      required: false,
      inList: true,
      hidden: false,
      shared: false,
      options: input.lanes.map(name => ({ name, hidden: false })),
    }
    const n = before.fields.length
    // The lanes change too, to the new field by its ID once it has one: by its name, an older field with that key
    // could be taken for it.
    const added = await editType(inside, person, id, {
      marker: before.marker,
      fields: [...before.fields, field],
      lanes: null,
    }).catch(error => {
      // Said of what was sent here.
      if (!(error instanceof Refused)) throw error
      const lane = new RegExp(`^fields\\.${n}\\.options\\.(\\d+)\\.name$`)
      const fits = (problem: Problem) => ({
        ...problem,
        field: problem.field?.replace(lane, 'lanes.$1').replace(`fields.${n}.`, ''),
      })
      throw new Refused(...(error.problems.map(fits) as [Problem]))
    })
    const made = added.fields.find(each => !before.fields.some(one => one.id === each.id))!
    await saveType(db, person, { ...(await findType(db, person, id, 'edit')), lanes: made.id })
    const type = await oneType({ db }, person, id)
    // Its lanes are the type's.
    const { lanes: _, ...shape } = input.shape
    const view = await makeView(
      inside,
      person,
      { type: id, name: input.view, shared: false, shape: { ...shape, display: 'board' } },
      { field: made.id, ...(before.lanes ? { lanes: before.lanes } : {}) },
    )
    return { type, view }
  })
}

/**
 * Takes back a board that was just made with a field of its own: the view goes, and the field too, and the type's
 * boards take the lanes they had. A field that an entry has a value in by now stays, hidden with its values, as when
 * it is removed from the type.
 */
export async function takeBackBoard(tools: Tools, person: Person, id: string, viewId: string) {
  needs(person, 'types')
  await save(tools.db, async db => {
    const inside = { ...tools, db }
    const type = await findType(db, person, id, 'edit')
    const view = (await viewsOf(inside, person, id)).find(each => each.id === viewId)
    if (!view) throw notFound()
    const since = new Date(Date.now() - takenBackWithin).toISOString()
    const details = await detailsOf(db, person.brand.id, { action: 'view_added', subject: view.id, since })
    const field = type.fields.find(each => each.id === details?.field)
    if (view.by.id !== person.id || !field)
      throw new Refused({
        code: 'invalid_value',
        message: 'Only a board that you just made with a field of its own can be taken back. Delete it as a view.',
      })
    await removeView(inside, person, view.id)
    // The lanes the type had, unless someone chose others since, and unless their field was removed meanwhile. Then
    // the type goes back to its default.
    const had = typeof details?.lanes === 'string' && isLanes(type.fields, details.lanes) ? details.lanes : undefined
    const back = type.lanes === field.id ? { lanes: had ?? null } : {}
    if (field.hidden) {
      if (type.lanes === field.id) await editType(inside, person, id, { marker: type.marker, ...back })
      return
    }
    // A value that was written and taken out again is still in an earlier version, which only a purge deletes.
    if ((await usedOptions(db, id, field)).size || (await heldBefore(db, id, field.id))) {
      const shown = await oneType({ db }, person, id)
      const fields = shown.fields.map(each => (each.id === field.id ? { ...each, hidden: true } : each))
      await editType(inside, person, id, { marker: shown.marker, fields, ...back })
      return
    }
    // Nothing was ever written in it, so nothing is lost.
    const { lanes: now, ...rest } = type
    const lanes = now === field.id ? had : now
    await saveType(db, person, {
      ...rest,
      ...(lanes ? { lanes } : {}),
      fields: type.fields.filter(each => each.id !== field.id),
    })
    const changed = { changed: ['fields'] }
    await record(db, { action: 'type_changed', brand: person.brand.id, user: person.id, subject: id, details: changed })
  })
}

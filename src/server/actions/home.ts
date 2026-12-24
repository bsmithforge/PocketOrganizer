// What someone sees first: the home screen they arranged, and what changed lately.

import { type Problem, Refused } from '../../shared/errors.ts'
import type { Home, RecentChange, Widget } from '../../shared/home.ts'
import { levelFor, type Person } from '../access.ts'
import { recentChanges } from '../data/activity.ts'
import { nameEntries } from '../data/entries.ts'
import * as stored from '../data/home.ts'
import type { Tools } from '../tools.ts'
import { seenTypes } from './entries.ts'

const canSee = (person: Person, widget: Widget) => !('type' in widget) || levelFor(person, widget.type) !== 'none'

/** Leaves out lists and boards of types that this person can't see any more, because even a gap would say that there is one. */
export async function homeOf({ db }: Tools, person: Person): Promise<Home> {
  const widgets = await stored.readHome(db, person.brand.id, person.id)
  return { widgets: widgets?.filter(each => canSee(person, each)) ?? null }
}

/** A view isn't checked. It can go at any time, and its widget says so then. */
export async function arrangeHome({ db }: Tools, person: Person, widgets: Widget[]): Promise<Home> {
  const problems = widgets.flatMap((each, i): Problem[] => {
    if (!canSee(person, each))
      return [{ code: 'not_found', field: `widgets.${i}.type`, message: 'There is no such type.' }]
    if (widgets.findIndex(one => one.id === each.id) !== i)
      return [{ code: 'already_exists', field: `widgets.${i}.id`, message: 'Another widget has this ID.' }]
    return []
  })
  if (problems.length) throw new Refused(...(problems as [Problem]))
  await stored.writeHome(db, person.brand.id, person.id, widgets)
  return { widgets }
}

export const startAgain = ({ db }: Tools, person: Person) => stored.removeHome(db, person.brand.id, person.id)

/** The entries that changed last, each with the last thing that happened to it. */
export async function lately({ db }: Tools, person: Person, limit: number): Promise<RecentChange[]> {
  const found = await recentChanges(db, person.brand.id, seenTypes(person), limit)
  const named = await nameEntries(
    db,
    person.brand.id,
    found.map(each => each.entry),
  )
  return found.flatMap(({ entry, action, at, by }) => {
    const { title, type } = named.find(each => each.id === entry) ?? {}
    return type === undefined ? [] : [{ id: entry, title: title!, type, action, at, by }]
  })
}

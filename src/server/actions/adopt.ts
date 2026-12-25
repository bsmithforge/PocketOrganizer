// Giving a field that several entries have for themselves to the whole type.

import { Refused } from '../../shared/errors.ts'
import { type EntryType, most } from '../../shared/types.ts'
import { extraKey } from '../../shared/views.ts'
import { needs, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { save } from '../data/database.ts'
import { changeEntry, readMany, type StoredEntry, type StoredExtra } from '../data/entries.ts'
import { moveInHistory } from '../data/history.ts'
import { moveRecords, startRunning } from '../data/log.ts'
import { entriesWithExtra } from '../data/parts.ts'
import { placeOf, startVersions, writeField } from '../data/values.ts'
import { renameInViews } from '../data/views.ts'
import type { Tools } from '../tools.ts'
import { reprint } from './copy.ts'
import { checkFields } from './field-check.ts'
import { circumstances, findType, oneType, refuse, saveType } from './types.ts'

/**
 * Adds such a field to the type, and moves the values across with everything in their logs.
 * Entries that count in another unit keep their own, because 5 kg isn't 5 lb.
 */
export async function adoptField(
  { db }: Tools,
  person: Person,
  typeId: string,
  { ref, marker }: { ref: string; marker: number },
): Promise<{ type: EntryType; moved: number; kept: number }> {
  needs(person, 'types')
  return save(db, async db => {
    const type = await findType(db, person, typeId, 'edit')
    const brand = person.brand.id
    const found: { entry: StoredEntry; extra: StoredExtra }[] = []
    const ids = await entriesWithExtra(db, typeId)
    for (let i = 0; i < ids.length; i += 200)
      for (const entry of await readMany(db, brand, ids.slice(i, i + 200), false)) {
        const extra = entry.extra.find(each => `extra:${extraKey(each.kind, each.name)}` === ref)
        if (extra) found.push({ entry, extra })
      }
    const [first] = found
    if (!first) throw new Refused({ code: 'unknown_name', field: 'ref', message: 'No entry has a field like this.' })
    if (type.fields.length >= most.fields)
      throw new Refused({ code: 'invalid_value', message: `A type can have up to ${most.fields} fields.` })

    const unit = mostCommon(found.map(each => each.extra.unit))
    const moved = found.filter(each => each.extra.unit === unit)
    const { kind } = first.extra
    // Text that is translated beside its value becomes a field that varies, so the translations stay.
    const translated = moved.flatMap(({ entry, extra }) =>
      Object.entries(extra.translations ?? {}).flatMap(([language, { value }]) =>
        value ? [{ entry: entry.id, language, value }] : [],
      ),
    )
    const added = {
      name: mostCommon(moved.map(each => each.extra.name))!,
      kind,
      ...{ title: false, help: '', required: false, inList: false, hidden: false },
      ...(translated.length ? { perLanguage: true } : {}),
      running: moved.some(each => each.extra.running),
      ...(unit ? { unit } : {}),
      ...(kind === 'link' ? { many: true, to: [] } : {}),
      ...(kind === 'file' ? { many: true } : {}),
    }
    const { fields, problems } = await checkFields([...type.fields, added], circumstances(db, person, type))
    refuse(problems.map(each => ({ ...each, field: 'name' })))
    const field = fields.at(-1)!
    await saveType(db, person, { ...type, fields, marker })

    const isOwn = placeOf(field) === 'versions'
    for (const { entry, extra } of moved) {
      const { key, keyFollows, links, files } = entry
      const value = extra.value === undefined ? {} : { [field.id]: extra.value }
      const saved = await changeEntry(
        db,
        brand,
        fields,
        entry,
        {
          key,
          keyFollows,
          shared: { ...entry.shared, ...(isOwn ? {} : value) },
          own: { ...entry.own, ...(isOwn ? value : {}) },
          extra: entry.extra.filter(each => each !== extra),
          texts: {},
          links: kind === 'link' ? { [extra.id]: [], [field.id]: links[extra.id] ?? [] } : {},
          files: kind === 'file' ? { [extra.id]: [], [field.id]: files[extra.id] ?? [] } : {},
        },
        { raises: { shared: true, own: isOwn } },
      )
      if (!saved) throw new Refused({ code: 'changed', message: 'Someone else is changing these. Try again.' })
      await moveRecords(db, entry.id, extra.id, field.id)
      await moveInHistory(db, entry.id, extra.id, field.id)
    }
    await startVersions(db, brand, translated)
    await writeField(db, field, translated)
    await reprint(db, { ...type, fields }, { entries: moved.map(each => each.entry.id) })
    if (field.running) await startRunning(db, brand, typeId, field)
    await renameInViews(db, typeId, { [ref]: field.id, [`log:${ref}`]: `log:${field.id}` })
    const details = { changed: ['fields'], moved: moved.length }
    await record(db, { action: 'type_changed', brand, user: person.id, subject: typeId, details })
    return { type: await oneType({ db }, person, typeId), moved: moved.length, kept: found.length - moved.length }
  })
}

/** The first of those that are there most often. */
function mostCommon<T>(all: T[]): T | undefined {
  const counts = new Map<T, number>()
  for (const each of all) counts.set(each, (counts.get(each) ?? 0) + 1)
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0]
}

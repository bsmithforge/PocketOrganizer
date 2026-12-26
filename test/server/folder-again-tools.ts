// What the tests of folders brought in again and written back share: a sample folder brought into a new place, with
// ways to drop it again, change its entries and write it back.

import type { Database } from '../../src/server/data/database.ts'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { sampleFiles, samplesTried } from './folder-samples.ts'
import { dropped, personOf, writtenBack, zipOf } from './folder-tools.ts'

export async function brought(who: Browser, preview: ImportPreview, choices: object = {}) {
  const done = await who.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, languages: true, ...choices })
  if (done.status !== 200) throw new Error(`Not brought in: ${done.status} ${done.codes}`)
  return done.json
}

export interface Entry {
  id: string
  marker: string
  values: Record<string, unknown>
}

/** A sample folder brought into a new place, with ways to drop it again, change its entries and write it back. */
export async function broughtIn(db: Database, folder: string) {
  const sample = samplesTried.find(each => each.folder === folder)!
  const place = await setUpInstall(db)
  const { owner } = place
  const files = sampleFiles(sample)
  await brought(owner, await dropped(place, owner, await zipOf(files, sample.name)))
  const person = await personOf(db, owner)
  const { type } = await writtenBack(db, person)
  return {
    files,
    owner,
    /** The folder dropped on its type again, with these files changed, added or, when undefined, left out. */
    again: async (changes: Record<string, string | undefined> = {}) => {
      const now = new Map<string, Buffer | string>(files)
      for (const [path, text] of Object.entries(changes)) text === undefined ? now.delete(path) : now.set(path, text)
      return dropped(place, owner, await zipOf(now, sample.name), type.id)
    },
    /** An entry by its title. */
    entry: async (title: string): Promise<Entry> => {
      const listed = (await owner.ask('GET', `/entries?type=${type.id}&limit=100`)).json.items as Entry[]
      const id = listed.find(each => (each as unknown as { title: string }).title === title)?.id
      if (!id) throw new Error(`No entry named ${title}`)
      return (await owner.ask('GET', `/entries/${id}`)).json
    },
    change: async (entry: Entry, values: Record<string, unknown>) => {
      const changed = await owner.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values })
      if (changed.status !== 200) throw new Error(`Not changed: ${changed.status} ${changed.codes}`)
    },
    written: async () => (await writtenBack(db, person)).out,
    type,
    place,
    person,
  }
}

/** The lines that differ between two texts, each with its number, as it was and as it is now. */
export function linesChanged(was: string | undefined, now: string | undefined) {
  const [before, after] = [was?.split('\n') ?? [], now?.split('\n') ?? []]
  const changed: [number, string | undefined, string | undefined][] = []
  for (let i = 0; i < Math.max(before.length, after.length); i++)
    if (before[i] !== after[i]) changed.push([i + 1, before[i], after[i]])
  return changed
}

export const text = (bytes: Buffer | string | undefined) => bytes?.toString() ?? ''

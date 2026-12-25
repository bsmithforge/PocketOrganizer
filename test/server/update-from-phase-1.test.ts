// An install that phase 1 made is updated, and reads exactly as it did. Phase 1's own code made what it holds, and
// recorded what its API answered: phase-1/how.txt says how to make them again.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { expect, test } from 'vitest'
import { refreshCopies } from '../../src/server/data/copies.ts'
import { checkVersion, type Database, update } from '../../src/server/data/database.ts'
import { places } from '../../src/server/data/folder.ts'
import type { Tables } from '../../src/server/data/tables.ts'
import { createApp } from '../../src/server/routes/app.ts'
import type { EntryType, Field } from '../../src/shared/types.ts'
import { type Browser, folderOf, openBrowser, password, toolsFor } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { send } from './file-tools.ts'

const read = (name: string) => JSON.parse(readFileSync(new URL(`phase-1/${name}`, import.meta.url), 'utf8'))
const made: {
  migrations: string[]
  ids: Record<'juniper' | 'pip' | 'binned' | 'mill' | 'goats' | 'vault', string>
  tables: Record<string, Record<string, unknown>[]>
  files: Record<string, string>
} = read('install.json')
const answers: Record<string, unknown> = read('answers.json')
// The one thing that reads differently, on purpose: since step 4 of phase 2, Owners may also plan, hold and record
// sends.
;(answers['sam /session'] as { access: { permissions: string[] } }).access.permissions.push('send')
// And since step 12, a link to something someone can't see shows nothing, where it said "other".
for (const answer of Object.values(answers)) {
  const values = (answer as { values?: Record<string, unknown> }).values ?? {}
  for (const [key, value] of Object.entries(values)) {
    if (!Array.isArray(value) || !value.includes('other')) continue
    const left = value.filter(each => each !== 'other')
    if (left.length) values[key] = left
    else delete values[key]
  }
}
// And a file's details no longer say whether something someone can't see uses it.
for (const [asked, answer] of Object.entries(answers))
  if (/ \/files\/[^/]+$/.test(asked)) delete (answer as { elsewhere?: boolean }).elsewhere

/** Puts the install back as phase 1 stored it, rows and files. */
async function load(db: Database) {
  // PostgreSQL keeps the sign-in library's flags as true or false, where SQLite has 1 or 0.
  const flags = new Set<string>()
  for (const table of await db.introspection.getTables())
    for (const column of table.columns) if (column.dataType === 'bool') flags.add(`${table.name}.${column.name}`)
  for (const [table, rows] of Object.entries(made.tables)) {
    if (!rows.length) continue
    const stored = rows.map(row =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, flags.has(`${table}.${key}`) ? value === 1 : value]),
      ),
    )
    await db
      .insertInto(table as keyof Tables)
      .values(stored as never)
      .execute()
  }
  const tools = toolsFor(db)
  const { files } = places(folderOf(tools))
  for (const [path, bytes] of Object.entries(made.files)) {
    await mkdir(dirname(join(files, path)), { recursive: true })
    await writeFile(join(files, path), Buffer.from(bytes, 'base64'))
  }
  return tools
}

onBothEngines(
  'an install from phase 1',
  db => {
    test('opens with every value, note, link, file and earlier version as it was', async () => {
      const tools = await load(db())
      expect(await checkVersion(db())).toBe('old')
      await update(db())
      await refreshCopies(db())
      expect(await checkVersion(db())).toBe('current')

      const app = createApp(tools, '.')
      const people = { sam: openBrowser(app), vi: openBrowser(app) }
      for (const [name, browser] of Object.entries(people))
        expect((await browser.ask('POST', '/session', { email: `${name}@example.com`, password })).status).toBe(204)
      /** Each answer of phase 1, or with `written`, only what writing in another language can't change. */
      const asBefore = async (written = false) => {
        for (const [asked, before] of Object.entries(answers)) {
          const [who, path] = asked.split(' ') as [keyof typeof people, string]
          const { status, json } = await people[who].ask('GET', path)
          expect.soft(status, asked).toBe(200)
          if (!written) expect.soft(json, asked).toMatchObject(before as object)
          else if (/\/(history(\/.+)?|log|linked-from)$/.test(path))
            expect.soft(json, asked).toMatchObject(before as object)
          else if (/^\/entries\/[^/?]+$/.test(path))
            expect.soft(json.values, asked).toEqual((before as { values: unknown }).values)
        }
        // Each file gives what phase 1 kept of it.
        for (const { id, hash } of made.tables.files as { id: string; hash: string }[]) {
          const answer = await send({ app }, people.sam, 'GET', `/files/${id}/content`)
          const bytes = Buffer.from(await answer.arrayBuffer())
          expect([answer.status, createHash('sha256').update(bytes).digest('hex')], id).toEqual([200, hash])
        }
      }
      await asBefore()

      const { sam } = people
      const { juniper, pip, goats } = made.ids
      const must = async (asked: ReturnType<Browser['ask']>) => {
        const { status, codes, json } = await asked
        expect(status, String(codes)).toBeLessThan(300)
        return json
      }
      // Nothing of phase 2 is switched on, so someone who needs none of it finds nothing new.
      const { items: types } = await must(sam.ask('GET', '/types'))
      for (const each of types)
        expect(each, each.name).toMatchObject({
          languages: false,
          sending: false,
          calendar: false,
          channels: [],
          dates: [],
        })
      expect(types.flatMap((each: EntryType) => each.fields).filter((each: Field) => each.shared)).toEqual([])
      expect((await must(sam.ask('GET', '/channels'))).items).toEqual([])

      // From then on it takes what came later: languages, sending and the calendar.
      await must(sam.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' }))
      const channel = await must(sam.ask('POST', '/channels', { name: 'Newsletter' }))
      const type = await must(sam.ask('GET', `/types/${goats}`))
      const born = type.fields.find((each: { key: string }) => each.key === 'born').id
      const changed = await must(
        sam.ask('PATCH', `/types/${goats}`, {
          ...{ marker: type.marker, languages: true, sending: true, channels: [{ id: channel.id, since: null }] },
          ...{ calendar: true, dates: [{ field: born, yearly: true }] },
        }),
      )
      expect(changed.language).toBe('en')
      const french = await must(sam.ask('GET', `/entries/${juniper}?language=fr`))
      await must(
        sam.ask('PATCH', `/entries/${juniper}?language=fr`, { marker: french.marker, values: { name: 'Genièvre' } }),
      )
      await must(
        sam.ask('PATCH', `/entries/${juniper}/releases/en/${channel.id}`, { marker: 0, planned: '2027-04-12' }),
      )
      const calendar = async (from: string, to: string) =>
        (await must(sam.ask('GET', `/calendar?from=${from}&to=${to}`))).items.map(
          (each: { kind: string; entry: string; start?: string; day?: string }) => [
            each.kind,
            each.entry,
            each.start ?? each.day,
          ],
        )
      // Pip was born on 29 February.
      expect(await calendar('2027-02-01', '2027-02-28')).toEqual([['date', pip, '2027-02-28']])
      expect(await calendar('2027-04-01', '2027-04-30')).toEqual([
        ['date', juniper, '2027-04-12'],
        ['planned', juniper, '2027-04-12'],
      ])
      // Writing French changed nothing that phase 1 wrote: values in English, notes, links and earlier versions.
      await asBefore(true)
    })
  },
  '0011-settings',
)

// Zips in the app's own shape for the tests of bringing them in: an export, its files, and a zip made of them.

import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { PGliteDialect } from 'kysely'
import { isPostgres } from '../../src/server/data/column-types.ts'
import { connect, type Database, update } from '../../src/server/data/database.ts'
import { NodeSqliteDialect } from '../../src/server/data/sqlite.ts'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import type { ImportDone, ImportPreview } from '../../src/shared/imports.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { asJson, send } from './file-tools.ts'
import { inMemory } from './zip-making.ts'

/** Another install, on the same kind of database, with nothing in it yet. */
export async function emptyInstall(db: Database) {
  const other = isPostgres(db)
    ? connect(new PGliteDialect({ pglite: new PGlite() }))
    : connect(new NodeSqliteDialect(new DatabaseSync(':memory:')))
  await update(other)
  return { ...(await setUpInstall(other)), db: other }
}

export async function exported(who: Browser) {
  const { status, bytes, codes } = await who.ask('GET', '/export')
  if (status !== 200) throw new Error(`Not given: ${status} ${codes}`)
  return Buffer.from(bytes)
}

export async function unzipped(bytes: Buffer) {
  const zip = await openZip(inMemory(bytes), zipLimits(10 * 1024 * 1024))
  const files = new Map<string, string>()
  for (const each of zip.files) files.set(each.path, (await zip.read(each)).toString())
  return files
}

export async function zipOf(files: Map<string, string>) {
  const parts: Buffer[] = []
  const time = new Date()
  async function* sources() {
    for (const [path, text] of files) yield { path, time, bytes: Buffer.from(text) }
  }
  for await (const part of writeZip(sources())) parts.push(Buffer.from(part))
  return Buffer.concat(parts)
}

type Place = { app: Parameters<typeof send>[0]['app'] }

/** Sends a zip, and gives the preview. */
export async function sent(place: Place, who: Browser, zip: Buffer) {
  const answer = await send(place, who, 'POST', '/imports', new Uint8Array(zip))
  const json = await asJson(answer)
  if (answer.status !== 201) throw new Error(`Not read: ${answer.status} ${JSON.stringify(json)}`)
  return json as ImportPreview
}

export async function brought(who: Browser, preview: ImportPreview, choices: object = {}) {
  const { status, json, codes } = await who.ask('POST', `/imports/${preview.id}`, {
    marker: preview.marker,
    ...choices,
  })
  if (status !== 200) throw new Error(`Not brought in: ${status} ${codes} ${JSON.stringify(json)}`)
  return json as ImportDone
}

/** What an export holds, apart from when it was made and the place it came from. */
export const comparable = (files: Map<string, string>) =>
  new Map(
    [...files].map(([path, text]) =>
      path === '.pocketorganizer/export.json' ? [path, JSON.stringify(JSON.parse(text).files)] : [path, text],
    ),
  )

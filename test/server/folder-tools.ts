// Folders as people drop them in the browser: a real folder from disk, zipped with its name around it.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { writeZip } from '../../src/server/zip/write.ts'
import type { ImportCard, ImportPreview } from '../../src/shared/imports.ts'
import type { Browser } from './browser.ts'
import { asJson, send } from './file-tools.ts'

export const samples = 'test/folders/samples'

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap(each => {
      const path = join(dir, each)
      return statSync(path).isDirectory() ? walk(path) : [path]
    })
}

/** Every file of a folder on disk, by its path inside it. */
export const filesIn = (dir: string) => new Map(walk(dir).map(path => [relative(dir, path), readFileSync(path)]))

/** A zip of files, inside a folder of this name, as a browser zips a folder that is dropped. */
export async function zipOf(files: Map<string, Buffer | string>, name: string) {
  const parts: Buffer[] = []
  const time = new Date()
  async function* sources() {
    for (const [path, bytes] of files) yield { path: `${name}/${path}`, time, bytes: Buffer.from(bytes) }
  }
  for await (const part of writeZip(sources())) parts.push(Buffer.from(part))
  return Buffer.concat(parts)
}

type Place = { app: Parameters<typeof send>[0]['app'] }

/** Sends a zip, into a type when one is given, and gives the preview with all of its cards. */
export async function dropped(place: Place, who: Browser, zip: Buffer, into?: string) {
  const answer = await send(place, who, 'POST', `/imports${into ? `?into=${into}` : ''}`, new Uint8Array(zip))
  const preview = await asJson(answer)
  if (answer.status !== 201) throw new Error(`Not read: ${answer.status} ${JSON.stringify(preview)}`)
  return { ...(preview as ImportPreview), cards: await allCards(who, preview) }
}

async function allCards(who: Browser, preview: ImportPreview): Promise<ImportCard[]> {
  const cards = [...preview.cards]
  for (let next = preview.next; next; ) {
    const page = await who.ask('GET', `/imports/${preview.id}/cards?after=${next}`)
    cards.push(...page.json.cards)
    next = page.json.next
  }
  return cards
}

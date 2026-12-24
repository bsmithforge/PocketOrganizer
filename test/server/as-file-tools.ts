// What the tests of entries as files share.

import type { FilePreview } from '../../src/shared/as-file.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { Log } from '../../src/shared/log.ts'
import type { Browser } from './browser.ts'
import { make, put, type World } from './history-tools.ts'

/** An entry as a file, as this person gets it. */
export async function download(who: Browser, id: string, language?: string) {
  const { status, text, codes } = await who.ask('GET', `/entries/${id}/file${language ? `?language=${language}` : ''}`)
  if (status !== 200) throw new Error(`Not given: ${status} ${codes}`)
  return text
}

export async function preview(who: Browser, id: string, file: string): Promise<FilePreview> {
  const { status, json, codes } = await who.ask('POST', `/entries/${id}/file/preview`, { file })
  if (status !== 200) throw new Error(`No preview: ${status} ${codes}`)
  return json
}

/** Looks at what a file would change, then saves it with the choices given. */
export async function bringBack(who: Browser, id: string, file: string, choices: object = {}) {
  const { marker } = await preview(who, id, file)
  return who.ask('POST', `/entries/${id}/file`, { file, marker, ...choices })
}

/** Changes one line at the top of a file, or adds it when it isn't there. */
export function withLine(file: string, name: string, line: string | null) {
  const lines = file.split('\n')
  const at = lines.findIndex(each => each.startsWith(`${name}:`))
  if (line === null) lines.splice(at, 1)
  else if (at >= 0) lines[at] = line
  else lines.splice(lines.indexOf('---', 1), 0, line)
  return lines.join('\n')
}

export const logOf = async (who: Browser, id: string) =>
  ((await who.ask('GET', `/entries/${id}/log`)).json as Log).items.map(({ id: _, marker: __, added, ...each }) => ({
    ...each,
    by: added.by.name,
  }))

/**
 * A goat with something in every kind of field, fields of its own, a log, and links to an entry in the vault,
 * which only the keeper can see. The keeper makes it, so that the others don't know of those links.
 */
export async function fullGoat(world: World) {
  const { ed, keeper, goats, vault } = world
  const [a, b] = [await make(ed, goats, { name: 'Ada' }), await make(ed, goats, { name: 'Bo' })]
  const secret = await make(keeper, vault, { name: 'Secret' })
  const photo = await put(world, keeper, 'juniper.txt')
  const scan = await put(world, keeper, 'scan one.txt')
  const entry = await make(
    keeper,
    goats,
    {
      ...{ name: 'Juniper', nick: 'June', story: 'one\ntwo', weight: 4.5, fed: true },
      ...{ body: `**Bold** ![p](file:${photo}) [Ada](entry:${a.id})\n\nSecond: yes, "quoted" # not a comment.` },
      ...{ born: '2026-02-28', seen: '2026-12-15T13:00:00Z', words: ['b', 'yes', 'two words'] },
      ...{ friends: [b.id, secret.id, a.id], home: a.id, status: 'wild', colors: ['White', 'Black'] },
      ...{ photos: [photo], site: 'https://a.example/x?y=1#z', mail: 'a@example.com', call: '+33 1 23 45 67 89' },
    },
    {
      extra: [
        { name: 'Horn', kind: 'number', unit: 'cm', value: 3 },
        { name: 'Mates', kind: 'link', value: [secret.id, b.id] },
        { name: 'Since', kind: 'date', value: '2025-06-01' },
        { name: 'Steps', kind: 'number', running: true },
      ],
    },
  )
  const steps = entry.extra.find(each => each.name === 'Steps')!.id
  const say = async (body: object) => {
    const { status, codes } = await keeper.ask('POST', `/entries/${entry.id}/log`, body)
    if (status !== 201) throw new Error(`Not said: ${status} ${codes}`)
  }
  await say({ field: 'mood', value: 'Grumpy', text: 'Ate the fence', at: '2026-12-01T09:15:00Z' })
  await say({ field: 'mood', value: 'Calm', at: '2026-12-02' })
  await say({ field: 'scans', value: [scan], text: 'At the vet', at: '2026-12-04T08:00:00Z' })
  await say({ field: steps, value: 1200, at: '2026-12-03' })
  await say({ text: 'Met Ada and the vault', links: [a.id, secret.id], at: '2026-12-05T08:00:00Z' })
  // At the same moment as the one before, by the same person.
  await say({ text: 'A note\nover two lines', at: '2026-12-05T08:00:00Z' })
  return { ...(await world.keeper.ask('GET', `/entries/${entry.id}`)).json, a, b, secret, photo, scan } as Entry & {
    a: Entry
    b: Entry
    secret: Entry
    photo: string
    scan: string
  }
}

/** A file with the IDs that change each time put as names, to compare it with what it should be. */
export const withoutIds = (file: string, goat: Awaited<ReturnType<typeof fullGoat>>) =>
  file
    .replaceAll(goat.id, '<id>')
    .replaceAll(goat.photo, '<photo>')
    .replaceAll(goat.scan, '<scan>')
    .replaceAll(goat.a.id, '<ada>')
    .replace(/_version: "?\w+"?/, '_version: <version>')

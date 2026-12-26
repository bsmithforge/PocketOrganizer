import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import type { Person } from '../../src/server/access.ts'
import { type Holding, heldFor, hold, letGo, letGoOfAll } from '../../src/server/actions/held.ts'
import { openBundle } from '../../src/server/actions/import-read.ts'
import { places } from '../../src/server/data/folder.ts'
import { folderStorage } from '../../src/server/data/storage.ts'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import { temporaryFolder } from './temporary.ts'
import { toolZip } from './zip-making.ts'

/** Someone who may change the entries of one type. */
const someone = (id: string, brand = 'brand-1', usual = 'edit') =>
  ({
    id,
    brand: { id: brand },
    access: { role: 'editor', usual, types: {}, permissions: [] },
    types: [{ id: 'type-1', private: false }],
  }) as unknown as Person
const robin = someone('robin')

function holdingFor(mostImport = 1024 * 1024) {
  const place = places(temporaryFolder())
  const tools = { files: folderStorage(place), held: new Map() as Holding, mostImport }
  return { place, tools }
}
const streamOf = (bytes: Buffer) =>
  new ReadableStream<Uint8Array>({
    start(each) {
      each.enqueue(bytes)
      each.close()
    },
  })

afterEach(() => {
  vi.useRealTimers()
})

test('what someone sends waits in the data folder, under a random name, only for them', async () => {
  const { place, tools } = holdingFor()
  const zip = toolZip('info-zip.zip')
  const key = await hold(tools, robin, streamOf(zip))
  const [name] = readdirSync(place.uploads)
  expect(readFileSync(join(place.uploads, name!)).equals(zip)).toBe(true)
  // What it is asked for by isn't the name of the file.
  expect(key).not.toBe(name)
  expect(key).toMatch(/^[0-9a-f-]{36}$/)

  const opened = await openZip(heldFor(tools, robin, key), zipLimits(1024 * 1024))
  expect(opened.files).toHaveLength(4)
  for (const other of [someone('kim'), someone('robin', 'brand-2')])
    expect(() => heldFor(tools, other, key)).toThrow('There is nothing at this address.')
  expect(() => heldFor(tools, robin, 'not-a-key')).toThrow('There is nothing at this address.')

  // Nobody else can remove it.
  await expect(letGo(tools, someone('kim'), key)).rejects.toThrow('There is nothing at this address.')
  expect(readdirSync(place.uploads)).toHaveLength(1)
  await letGo(tools, robin, key)
  expect(readdirSync(place.uploads)).toEqual([])
  expect(() => heldFor(tools, robin, key)).toThrow('There is nothing at this address.')
  await expect(letGo(tools, robin, key)).rejects.toThrow('There is nothing at this address.')
})

test('what is larger than MAX_IMPORT_MB is refused, and nothing is left', async () => {
  const { place, tools } = holdingFor(1024 * 1024)
  await expect(hold(tools, robin, streamOf(Buffer.alloc(1024 * 1024 + 1)))).rejects.toThrow(
    'What is brought in at once can be up to 1 MB.',
  )
  expect(readdirSync(place.uploads)).toEqual([])
})

test('each person has three waiting at most, and a fourth lets go of the oldest', async () => {
  const { place, tools } = holdingFor()
  const keys: string[] = []
  for (const n of [1, 2, 3, 4]) keys.push(await hold(tools, robin, streamOf(Buffer.from(`zip ${n}`))))
  const kim = await hold(tools, someone('kim'), streamOf(Buffer.from('kim’s')))
  expect(readdirSync(place.uploads)).toHaveLength(4)
  expect(() => heldFor(tools, robin, keys[0]!)).toThrow('There is nothing at this address.')
  for (const key of keys.slice(1)) expect(heldFor(tools, robin, key).size).toBe(5)
  expect(heldFor(tools, someone('kim'), kim).size).toBe(7)
})

test('it is removed after an hour, and when the app stops', async () => {
  vi.useFakeTimers()
  const { place, tools } = holdingFor()
  const key = await hold(tools, robin, streamOf(Buffer.from('a zip')))
  await vi.advanceTimersByTimeAsync(59 * 60_000)
  expect(heldFor(tools, robin, key).size).toBe(5)
  await vi.advanceTimersByTimeAsync(60_001)
  expect(() => heldFor(tools, robin, key)).toThrow('There is nothing at this address.')
  // Removing the file takes the disk a moment, which no clock in the test can hurry.
  vi.useRealTimers()
  for (let n = 0; n < 100 && readdirSync(place.uploads).length; n++) await new Promise(done => setTimeout(done, 10))
  expect(readdirSync(place.uploads)).toEqual([])

  await hold(tools, robin, streamOf(Buffer.from('one')))
  await hold(tools, someone('kim'), streamOf(Buffer.from('two')))
  await letGoOfAll(tools)
  expect(tools.held.size).toBe(0)
  expect(readdirSync(place.uploads)).toEqual([])
})

test('someone who may only look can hold nothing', async () => {
  const { place, tools } = holdingFor()
  const refused = await hold(tools, someone('vi', 'brand-1', 'view'), streamOf(Buffer.from('a zip'))).catch(e => e)
  expect(refused.problems).toEqual([expect.objectContaining({ code: 'not_allowed' })])
  expect([tools.held.size, readdirSync(place.uploads)]).toEqual([0, []])
})

test('every part of a path in a zip becomes a key or a tidy name before it is anything else', async () => {
  const { tools } = holdingFor()
  const file = (path: string, text = '---\nname: A\n---\n') => ({ path, time: new Date(), bytes: Buffer.from(text) })
  const id = '0190a0b0-0000-7000-8000-000000000001'
  const parts: Buffer[] = []
  for await (const part of writeZip([
    file('export/content/My Goats/Jüniper Ö.md'),
    file('export/content/Articles/Hello World/FR.md'),
    file('export/types/My Goats.md'),
    file(`export/files/${id}/na:me?.txt`, 'hello'),
    file('export/files/not-an-id/photo.txt', 'hello'),
    file('export/notes/elsewhere.md'),
  ]))
    parts.push(Buffer.from(part))
  const key = await hold({ ...tools, mostImport: 1024 * 1024 }, robin, streamOf(Buffer.concat(parts)))
  const bundle = await openBundle({ ...tools, mostUpload: 1024 * 1024 }, robin, key)
  expect(bundle.content.map(({ type, key, code }) => [type, key, code])).toEqual([
    ['my-goats', 'juniper-o', undefined],
    ['articles', 'hello-world', 'fr'],
  ])
  expect([...bundle.types.keys()]).toEqual(['my-goats'])
  expect([...bundle.files].map(([each, { name }]) => [each, name])).toEqual([[id, 'na-me-.txt']])
  // What isn't the app's own stays where it is, by its path, which is never a name here.
  expect(bundle.others).toEqual(['export/files/not-an-id/photo.txt', 'export/notes/elsewhere.md'])
  await letGo(tools, robin, key)
})

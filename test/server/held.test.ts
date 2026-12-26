import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import type { Person } from '../../src/server/access.ts'
import { type Holding, heldFor, hold, letGo, letGoOfAll } from '../../src/server/actions/held.ts'
import { places } from '../../src/server/data/folder.ts'
import { folderStorage } from '../../src/server/data/storage.ts'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { temporaryFolder } from './temporary.ts'
import { toolZip } from './zip-making.ts'

const someone = (id: string, brand = 'brand-1') => ({ id, brand: { id: brand } }) as Person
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

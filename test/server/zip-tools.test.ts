// The zips that tools people use make, and the zips the app makes, read back the same. See test/folders/zips/README.md.

import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 as zlibCrc } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { openZip, type Zip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip, type ZipSource } from '../../src/server/zip/write.ts'
import { Refused } from '../../src/shared/errors.ts'
import { crc32 } from '../../src/shared/zip.ts'
import { pack } from '../../src/web/files/pack.ts'
import { inMemory, messy, toolZip } from './zip-making.ts'

const limits = zipLimits(25 * 1024 * 1024)
const open = (bytes: Buffer) => openZip(inMemory(bytes), limits)

const messyFiles = [
  'source/2009-10-05-edge-case-very-long-title.md',
  'variants/duplicate-title.md',
  'variants/empty.md',
  'variants/messy title — CRLF.md',
]

async function contents(zip: Zip) {
  const all: Record<string, Buffer> = {}
  for (const file of zip.files) {
    all[file.path] = await zip.read(file)
    const parts: Buffer[] = []
    for await (const bytes of zip.stream(file)) parts.push(bytes)
    expect(Buffer.concat(parts).equals(all[file.path]!), file.path).toBe(true)
  }
  return all
}

describe('zips made by other tools', () => {
  test.each([
    ['finder.zip', 'messy/'],
    ['info-zip.zip', 'messy/'],
    ['info-zip-stream.zip', 'messy/'],
    ['info-zip64.zip', 'messy/'],
    ['7-zip.zip', 'messy/'],
    ['bsdtar.zip', 'messy/'],
    ['git-archive.zip', ''],
  ])('%s holds the folder exactly', async (name, top) => {
    const zip = await open(toolZip(name))
    expect(zip.files.map(each => each.path).sort()).toEqual(messyFiles.map(each => top + each).sort())
    expect(zip.folders).toEqual([...(top ? [top.slice(0, -1)] : []), `${top}source`, `${top}variants`].sort())
    for (const [path, bytes] of Object.entries(await contents(zip)))
      expect(bytes.equals(readFileSync(join(messy, path.slice(top.length)))), path).toBe(true)
  })

  test.each([
    ['7-zip-aes.zip', 'zip_unreadable', 'is locked with a password. Zip it again without one.'],
    ['info-zip-password.zip', 'zip_unreadable', 'is locked with a password. Zip it again without one.'],
    ['7-zip-bzip2.zip', 'zip_unreadable', 'is packed in a way PocketOrganizer can’t read.'],
  ])('%s is refused, saying why for each file', async (name, code, why) => {
    const refused = await open(toolZip(name)).catch(error => error)
    expect(refused).toBeInstanceOf(Refused)
    const problems = (refused as Refused).problems
    // An empty file needs no packing, so 7-Zip keeps it as it is.
    expect(problems.length).toBeGreaterThanOrEqual(3)
    for (const each of problems) {
      expect(each.code).toBe(code)
      expect(each.message).toContain(why)
    }
  })

  test('a link made by zip is refused', async () => {
    const refused = (await open(toolZip('link.zip')).catch(error => error)) as Refused
    expect(refused.problems.map(each => each.message)).toEqual([
      '“linked/cover.jpg” is a link to somewhere else, not a file.',
    ])
  })
})

const has = (tool: string) => {
  try {
    execFileSync('which', [tool], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

async function bytesOf(parts: AsyncIterable<Uint8Array>) {
  const all: Uint8Array[] = []
  for await (const each of parts) all.push(each)
  return Buffer.concat(all)
}

const time = new Date('2026-12-25T10:30:00Z')
const picture = randomBytes(300_000)
const sources = (): ZipSource[] => [
  { path: 'animals', time, folder: true },
  { path: 'animals/juniper.md', time, bytes: Buffer.from('---\nname: Juniper\n---\n\nA goat.\n'.repeat(50)) },
  { path: 'animals/déjà vu.md', time, bytes: Buffer.from('Seen before.\n') },
  { path: 'files/goat.jpg', time, bytes: picture },
  {
    path: 'files/big.bin',
    time,
    size: picture.length * 2,
    async open() {
      return (async function* () {
        yield picture
        yield picture
      })()
    },
  },
]

describe('zips the app makes', () => {
  test('read back the same, in its order, with folders', async () => {
    for (const always64 of [false, true]) {
      const zip = await open(await bytesOf(writeZip(sources(), always64)))
      expect(zip.files.map(each => [each.path, each.size])).toEqual([
        ['animals/juniper.md', 1550],
        ['animals/déjà vu.md', 13],
        ['files/goat.jpg', 300_000],
        ['files/big.bin', 600_000],
      ])
      expect(zip.folders).toEqual(['animals', 'files'])
      const all = await contents(zip)
      expect(String(all['animals/juniper.md'])).toBe('---\nname: Juniper\n---\n\nA goat.\n'.repeat(50))
      expect(all['files/goat.jpg']!.equals(picture)).toBe(true)
      expect(all['files/big.bin']!.equals(Buffer.concat([picture, picture]))).toBe(true)
    }
  })

  test('packs text, and keeps what is already packed as it is', async () => {
    const bytes = await bytesOf(writeZip(sources()))
    expect(bytes.length).toBeLessThan(900_000 + 1550)
    expect(bytes.length).toBeGreaterThan(900_000)
  })

  test('stop when a file changes while it is zipped', async () => {
    const changing: ZipSource = {
      path: 'a.bin',
      time,
      size: 3,
      async open() {
        return (async function* () {
          yield Buffer.from('abcd')
        })()
      },
    }
    await expect(bytesOf(writeZip([changing]))).rejects.toThrow('a.bin changed while it was zipped.')
  })

  test.skipIf(!has('unzip'))('are read by unzip, also with zip64', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'zip-'))
    try {
      for (const always64 of [false, true]) {
        const file = join(folder, `out-${always64}.zip`)
        writeFileSync(file, await bytesOf(writeZip(sources(), always64)))
        const said = execFileSync('unzip', ['-t', file]).toString()
        expect(said).toContain('No errors detected')
        const out = join(folder, `unzipped-${always64}`)
        execFileSync('unzip', ['-q', file, '-d', out])
        expect(readFileSync(join(out, 'files/big.bin')).equals(Buffer.concat([picture, picture]))).toBe(true)
      }
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  test.skipIf(!has('7z'))('are read by 7-Zip, also with zip64', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'zip-'))
    try {
      for (const always64 of [false, true]) {
        const file = join(folder, `out-${always64}.zip`)
        writeFileSync(file, await bytesOf(writeZip(sources(), always64)))
        expect(execFileSync('7z', ['t', file]).toString()).toContain('Everything is Ok')
      }
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})

describe('zips the browser makes', () => {
  test('read back the same, with their paths', async () => {
    const files = messyFiles.map(path => ({
      path: `messy/${path}`,
      file: new Blob([readFileSync(join(messy, path))]),
      time: time.getTime(),
    }))
    files.push({ path: 'pics/goat.jpg', file: new Blob([picture]), time: time.getTime() })
    const counted: number[] = []
    const zip = await open(Buffer.from(await (await pack(files, n => counted.push(n))).arrayBuffer()))
    expect(counted).toEqual([1, 2, 3, 4, 5])
    expect(zip.folders).toEqual(['messy', 'messy/source', 'messy/variants', 'pics'])
    const all = await contents(zip)
    for (const path of messyFiles) expect(all[`messy/${path}`]!.equals(readFileSync(join(messy, path)))).toBe(true)
    expect(all['pics/goat.jpg']!.equals(picture)).toBe(true)
  })

  test('check each file the same way as the server', () => {
    for (const bytes of [Buffer.alloc(0), Buffer.from('A goat.'), randomBytes(100_000)])
      expect(crc32(bytes)).toBe(zlibCrc(bytes))
    expect(crc32(picture.subarray(1000), crc32(picture.subarray(0, 1000)))).toBe(zlibCrc(picture))
  })
})

// Damaged zips are only ever refused: reading one never fails another way, and never hangs.

import { readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { openZip, zipLimits } from '../../src/server/zip/read.ts'
import { writeZip } from '../../src/server/zip/write.ts'
import { Refused } from '../../src/shared/errors.ts'
import { inMemory, rawZip, toolZip, toolZips } from './zip-making.ts'

/** The same numbers every time, so that a case that fails can be tried again. */
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

async function bytesOf(parts: AsyncIterable<Uint8Array>) {
  const all: Uint8Array[] = []
  for await (const each of parts) all.push(each)
  return Buffer.concat(all)
}

/** Damages a copy, mostly in its headers, where a mistake does the most. */
function damage(zip: Buffer, random: () => number) {
  const pick = (most: number) => Math.floor(random() * most)
  let bytes = Buffer.from(zip)
  const headers: number[] = []
  for (let at = bytes.indexOf('PK'); at >= 0; at = bytes.indexOf('PK', at + 1)) headers.push(at)
  for (let n = 1 + pick(3); n > 0; n--) {
    const near = headers.length && random() < 0.7 ? headers[pick(headers.length)]! + pick(60) : pick(bytes.length)
    const at = Math.min(near, bytes.length - 1)
    switch (pick(6)) {
      case 0:
        bytes[at] = pick(256)
        break
      case 1:
        if (at + 4 <= bytes.length) bytes.writeUInt32LE([0, 0xffffffff, 0xffff, 1, 0x7fffffff][pick(5)]!, at)
        break
      case 2:
        if (at + 2 <= bytes.length) bytes.writeUInt16LE([0, 0xffff, 1, 0x0800, 0x0801, 8, 99][pick(7)]!, at)
        break
      case 3:
        bytes = bytes.subarray(0, at)
        break
      case 4:
        bytes = Buffer.concat([bytes.subarray(0, at), bytes.subarray(Math.min(bytes.length, at + 1 + pick(100)))])
        break
      default:
        bytes = Buffer.concat([bytes.subarray(0, at), bytes.subarray(at, at + pick(200)), bytes.subarray(at)])
    }
    if (!bytes.length) break
  }
  return bytes
}

/** Reads everything in it, as an import would. */
async function readAll(bytes: Buffer) {
  const zip = await openZip(inMemory(bytes), zipLimits(1024 * 1024))
  for (const file of zip.files) {
    await zip.read(file).catch(error => {
      if (!(error instanceof Refused)) throw error
    })
    try {
      for await (const _ of zip.stream(file));
    } catch (error) {
      if (!(error instanceof Refused)) throw error
    }
  }
}

test('damaged zips are only ever refused', { timeout: 60_000 }, async () => {
  const time = new Date('2026-12-25T10:30:00Z')
  const made = [
    { path: 'a', time, folder: true as const },
    { path: 'a/one.md', time, bytes: Buffer.from('---\ntitle: One\n---\n\nText.\n'.repeat(20)) },
    { path: 'a/two.bin', time, bytes: Buffer.from(Array.from({ length: 2000 }, (_, n) => n % 251)) },
  ]
  const bases = [
    ...readdirSync(toolZips)
      .filter(name => name.endsWith('.zip'))
      .map(toolZip),
    await bytesOf(writeZip(made)),
    await bytesOf(writeZip(made, true)),
    rawZip([{ name: 'x.md', data: Buffer.from('Some words.') }], { comment: 'A comment' }),
  ]
  const random = numbers(20261225)
  const seen = { read: 0, refused: 0 }
  for (let n = 0; n < 3000; n++) {
    const bytes = damage(bases[n % bases.length]!, random)
    const started = performance.now()
    try {
      await readAll(bytes)
      seen.read++
    } catch (error) {
      if (!(error instanceof Refused)) {
        throw new Error(`Case ${n} failed with “${(error as Error).message}”, not a refusal.`, { cause: error })
      }
      seen.refused++
    }
    expect(performance.now() - started, `case ${n}`).toBeLessThan(2000)
  }
  // Most damage is noticed, and some lands where it changes nothing that is read, such as a time.
  expect(seen.refused).toBeGreaterThan(1000)
  expect(seen.read).toBeGreaterThan(100)
})

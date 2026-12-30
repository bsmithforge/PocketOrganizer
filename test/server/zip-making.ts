// Zips built byte by byte, to have each thing that a zip can say, also what no tool would write.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import type { Source } from '../../src/server/zip/read.ts'

export const toolZips = join(import.meta.dirname, '../folders/zips')
export const messy = join(import.meta.dirname, '../folders/samples/messy-generated/files')

export interface RawItem {
  name: string | Buffer
  /** What it holds, which is packed with deflate unless `method` says otherwise. */
  data?: Buffer
  method?: number
  /** The bytes after its header, as they are, whatever `method` says. */
  bytes?: Buffer
  flags?: number
  /** Which kind of computer made it: 0 for Windows, 3 for Unix. */
  madeOn?: number
  attributes?: number
  extra?: Buffer
  /** Each takes the place of what would be written in the list of items. */
  size?: number
  packed?: number
  crc?: number
  offset?: number
}

/** A zip of these, in this order, with a comment at its end if given. */
export function rawZip(items: RawItem[], { comment = '', disk = 0 } = {}): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const item of items) {
    const name = typeof item.name === 'string' ? Buffer.from(item.name) : item.name
    const data = item.data ?? Buffer.alloc(0)
    const method = item.method ?? 8
    const stored = item.bytes ?? (method === 8 ? deflateRawSync(data) : data)
    const flags = item.flags ?? (typeof item.name === 'string' ? 0x0800 : 0)
    const extra = item.extra ?? Buffer.alloc(0)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(item.crc ?? crc32(data), 14)
    local.writeUInt32LE(item.packed ?? stored.length, 18)
    local.writeUInt32LE(item.size ?? data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, stored)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(((item.madeOn ?? 3) << 8) | 20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(item.crc ?? crc32(data), 16)
    central.writeUInt32LE(item.packed ?? stored.length, 20)
    central.writeUInt32LE(item.size ?? data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(extra.length, 30)
    central.writeUInt32LE(item.attributes ?? (0o100644 << 16) >>> 0, 38)
    central.writeUInt32LE(item.offset ?? offset, 42)
    centrals.push(central, name, extra)
    offset += 30 + name.length + stored.length
  }
  const list = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(disk, 4)
  end.writeUInt16LE(items.length, 8)
  end.writeUInt16LE(items.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(Buffer.byteLength(comment), 20)
  return Buffer.concat([...locals, list, end, Buffer.from(comment)])
}

/** Reads from bytes in memory, as from a file. */
export const inMemory = (bytes: Buffer): Source => ({
  size: bytes.length,
  read: async (from, length) => bytes.subarray(from, from + length),
})

export const toolZip = (name: string) => readFileSync(join(toolZips, name))

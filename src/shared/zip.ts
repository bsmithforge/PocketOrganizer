// How a zip is laid out, for the server, which writes exports, and the browser, which zips what someone brings.
// Each writes the data its own way, and both put the same headers around it, so a zip is only ever made here.

/** A file or folder as it goes into a zip. The data follows its header, `packed` bytes long. */
export interface ZipItem {
  path: string
  folder?: boolean
  time: Date
  /** 0 keeps the bytes as they are, and 8 packs them with deflate. */
  method: 0 | 8
  crc: number
  size: number
  packed: number
}

const textEndings = new Set(['md', 'markdown', 'mdx', 'txt', 'toml', 'yaml', 'yml', 'json', 'csv', 'html', 'svg'])

/** Text gets much smaller when packed. Pictures and most other files already are as small as they get. */
export const worthPacking = (path: string) => textEndings.has(path.slice(path.lastIndexOf('.') + 1).toLowerCase())

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

/** The check that a zip keeps of each file. Give the last one to go on from it. */
export function crc32(bytes: Uint8Array, last = 0) {
  let c = ~last
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return ~c >>> 0
}

/** The largest number the short fields can hold. Anything larger goes in the zip64 fields. */
const most32 = 0xffffffff
const most16 = 0xffff
/** Names are written in UTF-8, and it says so. */
const utf8 = 0x0800

function dosTime(time: Date) {
  const year = Math.min(Math.max(time.getUTCFullYear(), 1980), 2107)
  return {
    date: ((year - 1980) << 9) | ((time.getUTCMonth() + 1) << 5) | time.getUTCDate(),
    time: (time.getUTCHours() << 11) | (time.getUTCMinutes() << 5) | (time.getUTCSeconds() >> 1),
  }
}

class Writer {
  readonly bytes: Uint8Array
  private readonly view: DataView
  private at = 0
  constructor(length: number) {
    this.bytes = new Uint8Array(length)
    this.view = new DataView(this.bytes.buffer)
  }
  u16(n: number) {
    this.view.setUint16(this.at, n, true)
    this.at += 2
    return this
  }
  u32(n: number) {
    this.view.setUint32(this.at, n, true)
    this.at += 4
    return this
  }
  u64(n: number) {
    this.view.setBigUint64(this.at, BigInt(n), true)
    this.at += 8
    return this
  }
  put(bytes: Uint8Array) {
    this.bytes.set(bytes, this.at)
    this.at += bytes.length
    return this
  }
}

/** The time in seconds since 1970, which most tools read before the old one, because it has no zone. */
const unixTime = (time: Date) => Math.max(0, Math.min(Math.floor(time.getTime() / 1000), most32))

interface Written extends ZipItem {
  name: Uint8Array
  offset: number
}

/**
 * Lays out a zip. Give it each item before its data, write the header it gives and then the data, and end with what
 * `finish` gives. It switches to zip64 by itself, for files and zips over 4 GB and for more than 65,535 items.
 */
export class ZipLayout {
  private readonly items: Written[] = []
  private offset = 0
  private readonly always64: boolean

  /** Writes zip64 fields always, as some tools can, so that tests can read them without 4 GB. */
  constructor(always64 = false) {
    this.always64 = always64
  }

  add(item: ZipItem): Uint8Array {
    const path = item.folder ? `${item.path.replace(/\/$/, '')}/` : item.path
    const name = new TextEncoder().encode(path)
    if (name.length > most16) throw new Error('A path in a zip has to be shorter than 64 KB.')
    const big = this.always64 || item.size >= most32 || item.packed >= most32
    const { date, time } = dosTime(item.time)
    const header = new Writer(30 + name.length + 9 + (big ? 20 : 0))
      .u32(0x04034b50)
      .u16(big ? 45 : 20)
      .u16(utf8)
      .u16(item.method)
      .u16(time)
      .u16(date)
      .u32(item.crc)
      .u32(big ? most32 : item.packed)
      .u32(big ? most32 : item.size)
      .u16(name.length)
      .u16(9 + (big ? 20 : 0))
      .put(name)
      .u16(0x5455)
      .u16(5)
      .put(Uint8Array.of(1))
      .u32(unixTime(item.time))
    if (big) header.u16(0x0001).u16(16).u64(item.size).u64(item.packed)
    this.items.push({ ...item, path, name, offset: this.offset })
    this.offset += header.bytes.length + item.packed
    return header.bytes
  }

  finish(): Uint8Array {
    const parts: Uint8Array[] = []
    const start = this.offset
    for (const item of this.items) {
      const large = [item.size, item.packed, item.offset].map(n => this.always64 || n >= most32)
      const extra = large.filter(Boolean).length * 8
      const { date, time } = dosTime(item.time)
      const mode = item.folder ? 0o40755 : 0o100644
      const header = new Writer(46 + item.name.length + 9 + (extra ? 4 + extra : 0))
        .u32(0x02014b50)
        .u16((3 << 8) | 63)
        .u16(extra ? 45 : 20)
        .u16(utf8)
        .u16(item.method)
        .u16(time)
        .u16(date)
        .u32(item.crc)
        .u32(large[1] ? most32 : item.packed)
        .u32(large[0] ? most32 : item.size)
        .u16(item.name.length)
        .u16(9 + (extra ? 4 + extra : 0))
        .u16(0)
        .u16(0)
        .u16(0)
        .u32(((mode << 16) | (item.folder ? 0x10 : 0)) >>> 0)
        .u32(large[2] ? most32 : item.offset)
        .put(item.name)
        .u16(0x5455)
        .u16(5)
        .put(Uint8Array.of(1))
        .u32(unixTime(item.time))
      if (extra) {
        header.u16(0x0001).u16(extra)
        if (large[0]) header.u64(item.size)
        if (large[1]) header.u64(item.packed)
        if (large[2]) header.u64(item.offset)
      }
      parts.push(header.bytes)
      this.offset += header.bytes.length
    }
    const size = this.offset - start
    const count = this.items.length
    const big = this.always64 || count >= most16 || start >= most32 || size >= most32
    if (big)
      parts.push(
        new Writer(56 + 20)
          .u32(0x06064b50)
          .u64(44)
          .u16((3 << 8) | 63)
          .u16(45)
          .u32(0)
          .u32(0)
          .u64(count)
          .u64(count)
          .u64(size)
          .u64(start)
          .u32(0x07064b50)
          .u32(0)
          .u64(this.offset)
          .u32(1).bytes,
      )
    parts.push(
      new Writer(22)
        .u32(0x06054b50)
        .u16(0)
        .u16(0)
        .u16(big ? most16 : count)
        .u16(big ? most16 : count)
        .u32(big ? most32 : size)
        .u32(big ? most32 : start)
        .u16(0).bytes,
    )
    const all = new Uint8Array(parts.reduce((sum, each) => sum + each.length, 0))
    let at = 0
    for (const each of parts) {
      all.set(each, at)
      at += each.length
    }
    return all
  }
}

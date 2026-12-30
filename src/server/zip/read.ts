// Reads a zip that anyone could have made. Nothing in it is unpacked to disk: each path only becomes a name, and
// each file is read into memory, or streamed to wherever the caller keeps it, after every check below.

import { crc32, createInflateRaw, inflateRawSync } from 'node:zlib'
import { type Problem, Refused } from '../../shared/errors.ts'

/** Anything that can be read from at any place, such as a file that just arrived. */
export interface Source {
  size: number
  /** Gives fewer bytes when it ends before that. */
  read(from: number, length: number): Promise<Buffer>
}

export interface ZipLimits {
  /** The most files and folders. */
  files: number
  /** The most folders inside each other. */
  depth: number
  /** The most bytes of one Markdown file. */
  markdown: number
  /** The most bytes of any other file. */
  other: number
}

export const zipLimits = (mostUpload: number): ZipLimits => ({
  files: 50_000,
  depth: 20,
  markdown: 1024 * 1024,
  other: mostUpload,
})

/** What a zip may unpack to in all: ten times its size, which no folder of real files comes near, or 100 MB. */
export const mostUnpacked = (size: number) => Math.max(size * 10, 100 * 1024 * 1024)

export interface ZipFile {
  /** Its path in the zip, with `/` between folders, in Unicode's composed form. */
  path: string
  /** How many bytes it unpacks to. */
  size: number
}

export interface Zip {
  files: ZipFile[]
  /** Every folder, also those that are only part of a path, each without `/` at its end. */
  folders: string[]
  /** Reads a file into memory. Only for small ones, such as Markdown. */
  read(file: ZipFile): Promise<Buffer>
  /** Reads a file bit by bit. It fails with a refusal at the end if the file isn't what the zip says. */
  stream(file: ZipFile): AsyncIterable<Buffer>
}

const markdownEndings = /\.(md|markdown|mdx|mdown|mkd)$/i
const isMarkdown = (path: string) => markdownEndings.test(path)

interface Place {
  /** The length of its name as the zip has it, which can differ from the path's. */
  nameLength: number
  method: number
  crc: number
  packed: number
  offset: number
  /** Where the next item, or the list of items, begins. Its data has to end before that. */
  until: number
}

const megabytes = (bytes: number) => Math.floor(bytes / 1024 / 1024)

const damaged = (path?: string): Problem => ({
  code: 'zip_damaged',
  message: path ? `“${path}” is damaged in this zip.` : 'This isn’t a zip, or it is damaged.',
  ...(path ? { field: path } : {}),
})
const unsafe = (path: string, why: string): Problem => ({
  code: 'zip_unsafe',
  field: path,
  message: `“${path}” ${why}`,
})

/** For a name in a message, with what can't be shown taken out. */
const shown = (name: string) => name.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '\uFFFD')

const cp437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'
const strict = new TextDecoder('utf-8', { fatal: true })

/** A name is UTF-8 when the zip says so. Otherwise it may be, as on a Mac, or else it is in the oldest encoding. */
function nameOf(raw: Buffer, flags: number, extra: Map<number, Buffer>): string | undefined {
  if (flags & 0x0800) {
    try {
      return strict.decode(raw)
    } catch {
      return undefined
    }
  }
  // Some tools write the old name and the UTF-8 one beside it, with a check that it is of this name.
  const unicode = extra.get(0x7075)
  if (unicode && unicode.length > 5 && unicode[0] === 1 && unicode.readUInt32LE(1) === crc32(raw))
    try {
      return strict.decode(unicode.subarray(5))
    } catch {}
  try {
    return strict.decode(raw)
  } catch {
    return Array.from(raw, byte => (byte < 0x80 ? String.fromCharCode(byte) : cp437[byte - 0x80])).join('')
  }
}

function extraFields(bytes: Buffer) {
  const fields = new Map<number, Buffer>()
  let at = 0
  while (at + 4 <= bytes.length) {
    const id = bytes.readUInt16LE(at)
    const length = bytes.readUInt16LE(at + 2)
    if (at + 4 + length > bytes.length) break
    if (!fields.has(id)) fields.set(id, bytes.subarray(at + 4, at + 4 + length))
    at += 4 + length
  }
  return fields
}

function big(bytes: Buffer, at: number) {
  const n = bytes.readBigUInt64LE(at)
  return n > BigInt(Number.MAX_SAFE_INTEGER) ? Number.NaN : Number(n)
}

/** Why a path can't be used, if it can't. Paths only ever become names, but they still have to be plain ones. */
export function pathProblem(path: string, limits: Pick<ZipLimits, 'depth'>): string | undefined {
  if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path)) return 'has a character in its name that can’t be shown.'
  if (path.includes('\\')) return 'has a backslash, which some computers read as a folder.'
  if (path.startsWith('/') || /^[a-z]:/i.test(path)) return 'starts at the top of a disk, outside the zip.'
  const parts = path.split('/')
  if (parts.includes('..')) return 'leads outside the zip.'
  if (parts.some(part => part === '' || part === '.')) return 'has a folder with no name.'
  if (parts.some(part => Buffer.byteLength(part) > 255)) return 'has a name longer than computers allow.'
  if (parts.length - 1 > limits.depth) return `is more than ${limits.depth} folders deep.`
}

/** The same name to a computer that ignores capitals and the ways of writing an accent. */
const sameAs = (path: string) => path.normalize('NFC').toLowerCase().normalize('NFC')

/** Opens a zip, and refuses it with every reason it has, or gives what it holds. */
export async function openZip(source: Source, limits: ZipLimits): Promise<Zip> {
  const read = async (from: number, length: number) => {
    const bytes = await source.read(from, length)
    if (bytes.length < length) throw new Refused(damaged())
    return bytes
  }

  // The list of items is at the end, after which there can be a comment of up to 64 KB.
  if (source.size < 22) throw new Refused(damaged())
  const tailFrom = Math.max(0, source.size - 22 - 0xffff)
  const tail = await read(tailFrom, source.size - tailFrom)
  let end = -1
  for (let at = tail.length - 22; at >= 0; at--)
    if (tail.readUInt32LE(at) === 0x06054b50 && at + 22 + tail.readUInt16LE(at + 20) === tail.length) {
      end = at
      break
    }
  if (end < 0) throw new Refused(damaged())
  const endAt = tailFrom + end
  let disk = tail.readUInt16LE(end + 4) | tail.readUInt16LE(end + 6)
  let count = tail.readUInt16LE(end + 10)
  let listSize = tail.readUInt32LE(end + 12)
  let listAt = tail.readUInt32LE(end + 16)
  let listEnd = endAt

  // A zip64 zip says where its larger numbers are, just before the end.
  const locatorAt = endAt - 20
  if (locatorAt >= 0) {
    const locator = await read(locatorAt, 20)
    if (locator.readUInt32LE(0) === 0x07064b50) {
      const at = big(locator, 8)
      if (!(at >= 0 && at + 56 <= locatorAt)) throw new Refused(damaged())
      const record = await read(at, 56)
      if (record.readUInt32LE(0) !== 0x06064b50) throw new Refused(damaged())
      disk = record.readUInt32LE(16) | record.readUInt32LE(20) | (locator.readUInt32LE(16) > 1 ? 1 : 0)
      count = big(record, 32)
      listSize = big(record, 40)
      listAt = big(record, 48)
      listEnd = at
    }
  }
  if (disk)
    throw new Refused({ code: 'zip_unreadable', message: 'This zip is split into parts. Make it one zip first.' })
  if (count > limits.files)
    throw new Refused({
      code: 'too_large',
      most: limits.files,
      message: `A zip can hold up to ${limits.files.toLocaleString('en')} files and folders.`,
    })
  if (!(listAt >= 0 && listSize >= 0 && listAt + listSize <= listEnd) || listSize > 64 * 1024 * 1024)
    throw new Refused(damaged())

  const list = await read(listAt, listSize)
  const problems: Problem[] = []
  const files: (ZipFile & Place & { written: string })[] = []
  const folders = new Map<string, string>()
  const clashed = new Set<string>()
  const addFolder = (path: string) => {
    const same = sameAs(path)
    const had = folders.get(same)
    if (had === undefined) folders.set(same, path)
    else if (had !== path && !clashed.has(same)) {
      clashed.add(same)
      problems.push(unsafe(path, `and “${had}” would be one folder on many computers.`))
    }
  }
  let at = 0
  for (let n = 0; n < count; n++) {
    if (at + 46 > list.length || list.readUInt32LE(at) !== 0x02014b50) throw new Refused(damaged())
    const madeOn = list.readUInt8(at + 5)
    const flags = list.readUInt16LE(at + 8)
    const method = list.readUInt16LE(at + 10)
    const crc = list.readUInt32LE(at + 16)
    let packed = list.readUInt32LE(at + 20)
    let size = list.readUInt32LE(at + 24)
    const nameLength = list.readUInt16LE(at + 28)
    const extraLength = list.readUInt16LE(at + 30)
    const commentLength = list.readUInt16LE(at + 32)
    let itemDisk = list.readUInt16LE(at + 34)
    const attributes = list.readUInt32LE(at + 38)
    let offset = list.readUInt32LE(at + 42)
    const next = at + 46 + nameLength + extraLength + commentLength
    if (next > list.length) throw new Refused(damaged())
    const raw = list.subarray(at + 46, at + 46 + nameLength)
    const extra = extraFields(list.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength))
    at = next

    // Each number too large for its field is in the zip64 field instead, in this order.
    const wide = extra.get(0x0001)
    let w = 0
    const wider = () => {
      if (!wide || w + 8 > wide.length) return Number.NaN
      w += 8
      return big(wide, w - 8)
    }
    if (size === 0xffffffff) size = wider()
    if (packed === 0xffffffff) packed = wider()
    if (offset === 0xffffffff) offset = wider()
    if (itemDisk === 0xffff) itemDisk = wide && w + 4 <= wide.length ? wide.readUInt32LE(w) : 1

    const name = nameOf(raw, flags, extra)
    if (name === undefined) {
      problems.push({ code: 'zip_damaged', message: 'A name in this zip isn’t written as it says.' })
      continue
    }
    // What a Mac adds when it zips, beside each file. It isn't part of what was zipped.
    if (name === '__MACOSX' || name.startsWith('__MACOSX/')) continue
    if (Number.isNaN(size) || Number.isNaN(packed) || Number.isNaN(offset) || itemDisk !== 0)
      throw new Refused(damaged())
    const folder = name.endsWith('/')
    const path = (folder ? name.slice(0, -1) : name).normalize('NFC')
    const why = pathProblem(path, limits)
    if (why) {
      problems.push(unsafe(shown(path), why))
      continue
    }

    // On Unix and on a Mac, a zip keeps what kind of thing each was, and a link can't be told from its bytes.
    const kind = madeOn === 3 || madeOn === 19 ? (attributes >>> 16) & 0o170000 : 0
    if (kind === 0o120000) {
      problems.push(unsafe(path, 'is a link to somewhere else, not a file.'))
      continue
    }
    if (kind && kind !== 0o100000 && kind !== 0o040000) {
      problems.push(unsafe(path, 'isn’t a file or a folder.'))
      continue
    }
    if (folder || kind === 0o040000) {
      addFolder(path)
      continue
    }
    if (flags & 0x0041 || method === 99) {
      problems.push({
        code: 'zip_unreadable',
        field: path,
        message: `“${path}” is locked with a password. Zip it again without one.`,
      })
      continue
    }
    if (method !== 0 && method !== 8) {
      problems.push({
        code: 'zip_unreadable',
        field: path,
        message: `“${path}” is packed in a way PocketOrganizer can’t read. Zip it again with your computer’s own zip.`,
      })
      continue
    }
    const most = isMarkdown(path) ? limits.markdown : limits.other
    if (size > most) {
      problems.push({
        code: 'too_large',
        field: path,
        most: megabytes(most),
        message: `“${path}” is larger than ${megabytes(most)} MB, the most for ${isMarkdown(path) ? 'a Markdown file' : 'a file'}.`,
      })
      continue
    }
    // A stored file is as large as its data. Deflate can't pack more than about 1,000 times, and makes nothing more
    // than a little larger, so that what is read for a file is never much more than it unpacks to.
    const packedMost = size + Math.ceil(size / 100) + 1024
    if ((method === 0 && packed !== size) || (method === 8 && (size > packed * 1100 + 1024 || packed > packedMost))) {
      problems.push(damaged(path))
      continue
    }
    files.push({ path, size, nameLength, method, crc, packed, offset, until: 0, written: name })
  }

  // The data of each file has to come before the next one's, so that no two share it, as a zip bomb's do.
  const byPlace = [...files].sort((a, b) => a.offset - b.offset)
  byPlace.forEach((file, n) => {
    file.until = byPlace[n + 1]?.offset ?? listAt
    if (file.offset + 30 + file.nameLength + file.packed > file.until) problems.push(damaged(file.path))
  })

  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > mostUnpacked(source.size))
    problems.push({
      code: 'too_large',
      most: megabytes(mostUnpacked(source.size)),
      message: `This zip unpacks to more than ${megabytes(mostUnpacked(source.size))} MB, much more than a folder of files would.`,
    })

  // Folders that are only part of a path count too, so that a file can't have the name of a folder.
  for (const file of files) {
    const parts = file.path.split('/')
    for (let n = 1; n < parts.length; n++) addFolder(parts.slice(0, n).join('/'))
  }
  const seen = new Map<string, (typeof files)[number]>()
  for (const file of files) {
    const same = sameAs(file.path)
    const other = seen.get(same)
    if (folders.has(same)) problems.push(unsafe(file.path, 'is both a file and a folder.'))
    else if (!other) seen.set(same, file)
    else if (other.written === file.written) problems.push(unsafe(file.path, 'is in this zip twice.'))
    else problems.push(unsafe(file.path, `and “${other.path}” would be one file on many computers.`))
  }
  if (problems.length) throw new Refused(...(problems as [Problem, ...Problem[]]))

  const places = new Map<ZipFile, Place>()
  const given: ZipFile[] = []
  for (const { path, size, written: _, ...place } of files) {
    const file = { path, size }
    places.set(file, place)
    given.push(file)
  }

  /** Where the data of a file is, after its own header. */
  async function dataOf(file: ZipFile) {
    const place = places.get(file)
    if (!place) throw new Error('This file is from another zip.')
    const header = await read(place.offset, 30)
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Refused(damaged(file.path))
    const from = place.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    if (from + place.packed > place.until) throw new Refused(damaged(file.path))
    return { ...place, from }
  }

  return {
    files: given,
    folders: [...folders.values()].sort(),

    async read(file) {
      if (file.size > 16 * 1024 * 1024) throw new Error('Read a large file bit by bit.')
      const { method, crc, packed, from } = await dataOf(file)
      const data = await read(from, packed)
      let bytes: Buffer
      try {
        bytes = method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(file.size, 1) })
      } catch {
        throw new Refused(damaged(file.path))
      }
      if (bytes.length !== file.size || crc32(bytes) !== crc) throw new Refused(damaged(file.path))
      return bytes
    },

    async *stream(file) {
      const { method, crc, packed, from } = await dataOf(file)
      const step = 1024 * 1024
      let check = 0
      let count = 0
      const take = (bytes: Buffer) => {
        count += bytes.length
        if (count > file.size) throw new Refused(damaged(file.path))
        check = crc32(bytes, check)
        return bytes
      }
      if (method === 0)
        for (let at = 0; at < packed; at += step) yield take(await read(from + at, Math.min(step, packed - at)))
      else {
        const inflate = createInflateRaw()
        const feed = (async () => {
          for (let at = 0; at < packed && !inflate.destroyed; at += step) {
            const bytes = await read(from + at, Math.min(step, packed - at))
            if (!inflate.write(bytes))
              await new Promise(done => {
                inflate.once('drain', done)
                inflate.once('close', done)
              })
          }
          inflate.end()
        })()
        feed.catch(error => inflate.destroy(error))
        try {
          for await (const bytes of inflate) yield take(bytes as Buffer)
          await feed
        } catch (error) {
          throw error instanceof Refused ? error : new Refused(damaged(file.path))
        } finally {
          inflate.destroy()
        }
      }
      if (count !== file.size || check !== crc) throw new Refused(damaged(file.path))
    },
  }
}

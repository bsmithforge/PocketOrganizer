// Where the files themselves are. Only this knows that it is a folder, so another kind
// of storage could take its place.

import { createHash } from 'node:crypto'
import { createReadStream, mkdirSync, rmSync } from 'node:fs'
import { type FileHandle, mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { newId } from './ids.ts'

export type Bytes = ReadableStream<Uint8Array<ArrayBuffer>>

/** Something whose content can be looked at without reading all of it. */
export interface Content {
  size: number
  /** Gives fewer bytes when it ends before that. */
  read(from: number, length: number): Promise<Buffer>
}

/** What just arrived. It has to be kept or dropped. */
export interface Arrived extends Content {
  hash: string
  keep(id: string): Promise<void>
  drop(): Promise<void>
}

export interface Storage {
  /** Takes in a file, and gives nothing if it has more bytes than allowed. */
  take(content: ReadableStream<Uint8Array>, most: number): Promise<Arrived | undefined>
  /** Reads a file or a part of it, where both ends count. Gives nothing if it isn't there. */
  open(id: string, part?: { from: number; to: number }): Promise<Bytes | undefined>
  remove(id: string): Promise<void>
}

/** Spread over folders, because some disks get slow with many thousands of files in one. */
export const placeOfFile = (files: string, id: string) => join(files, id.slice(-2), id)

export function folderStorage({ files, uploads }: { files: string; uploads: string }): Storage {
  // Whatever was still arriving when the app stopped is of no use.
  rmSync(uploads, { recursive: true, force: true })
  mkdirSync(uploads, { recursive: true })
  const placeOf = (id: string) => placeOfFile(files, id)

  return {
    async take(content, most) {
      const place = join(uploads, newId())
      // A zip is read in many small parts, so it stays open until it is kept or dropped.
      let reading: Promise<FileHandle> | undefined
      const stopReading = async () => {
        const handle = reading
        reading = undefined
        await (await handle?.catch(() => undefined))?.close()
      }
      const drop = async () => {
        await stopReading()
        await rm(place, { force: true })
      }
      const hash = createHash('sha256')
      let size = 0
      const file = await open(place, 'wx')
      try {
        for await (const bytes of content) {
          size += bytes.length
          if (size > most) break
          hash.update(bytes)
          await file.writeFile(bytes)
        }
        // Something reported as saved has to be there after a power cut.
        await file.sync()
      } catch (error) {
        await file.close()
        await drop()
        throw error
      }
      await file.close()
      if (size > most) {
        await drop()
        return undefined
      }
      return {
        size,
        hash: hash.digest('hex'),
        async read(from, length) {
          reading ??= open(place)
          const { buffer, bytesRead } = await (await reading).read(Buffer.alloc(length), 0, length, from)
          return buffer.subarray(0, bytesRead)
        },
        async keep(id) {
          await stopReading()
          const to = placeOf(id)
          await mkdir(dirname(to), { recursive: true })
          await rename(place, to)
        },
        drop,
      }
    },

    async open(id, part) {
      const place = placeOf(id)
      if (!(await stat(place).catch(() => undefined))?.isFile()) return undefined
      const stream = createReadStream(place, part ? { start: part.from, end: part.to } : {})
      return Readable.toWeb(stream) as Bytes
    },

    remove: id => rm(placeOf(id), { force: true }),
  }
}

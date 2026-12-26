// Writes a zip as it is sent, so that an export of any size never has to be held whole.

import { crc32, deflateRawSync } from 'node:zlib'
import { worthPacking, ZipLayout } from '../../shared/zip.ts'
import { pathProblem } from './read.ts'

/** A folder, a file in memory, or a file that is read twice: once for its check and once to send it. */
export type ZipSource = { path: string; time: Date } & (
  | { folder: true }
  | { bytes: Uint8Array }
  | { size: number; open(): Promise<AsyncIterable<Uint8Array>> }
)

/** The zip of these, in their order. Gives its bytes as they are made. */
export async function* writeZip(sources: AsyncIterable<ZipSource> | Iterable<ZipSource>, always64 = false) {
  const layout = new ZipLayout(always64)
  for await (const source of sources) {
    const { path, time } = source
    // What the app writes is only ever made of keys and tidy names, and this makes sure no other path slips in.
    const problem = pathProblem(path, { depth: 100 })
    if (problem) throw new Error(`“${path}” ${problem}`)
    if ('folder' in source) {
      yield layout.add({ path, time, folder: true, method: 0, crc: 0, size: 0, packed: 0 })
    } else if ('bytes' in source) {
      const packed = worthPacking(path) ? deflateRawSync(source.bytes) : undefined
      const smaller = packed && packed.length < source.bytes.length ? packed : undefined
      yield layout.add({
        path,
        time,
        method: smaller ? 8 : 0,
        crc: crc32(source.bytes),
        size: source.bytes.length,
        packed: (smaller ?? source.bytes).length,
      })
      yield smaller ?? source.bytes
    } else {
      let crc = 0
      let size = 0
      for await (const bytes of await source.open()) {
        crc = crc32(bytes, crc)
        size += bytes.length
      }
      if (size !== source.size) throw new Error(`${path} changed while it was zipped.`)
      yield layout.add({ path, time, method: 0, crc, size, packed: size })
      let sent = 0
      for await (const bytes of await source.open()) {
        sent += bytes.length
        if (sent > size) throw new Error(`${path} changed while it was zipped.`)
        yield bytes
      }
      if (sent !== size) throw new Error(`${path} changed while it was zipped.`)
    }
  }
  yield layout.finish()
}

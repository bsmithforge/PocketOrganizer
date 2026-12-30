// Zips the files and folders that someone brings, keeping their paths, so that they reach the server as one zip.
// Loaded only when someone brings something in.

import { crc32, worthPacking, ZipLayout } from '../../shared/zip.ts'

export interface Brought {
  /** Its path in what was chosen, with `/` between folders, such as `docs/phase-3.md`. */
  path: string
  file: Blob
  /** When it last changed, in milliseconds. */
  time?: number
}

/** Text over this stays as it is, since the server refuses Markdown over 1 MB anyway. */
const mostPacked = 4 * 1024 * 1024

async function checkOf(file: Blob) {
  let crc = 0
  for await (const bytes of file.stream()) crc = crc32(bytes, crc)
  return crc
}

async function packedOf(file: Blob) {
  const packed = file.stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Response(packed).blob()
}

/** The zip of these files. Says how many are done after each. */
export async function pack(files: Brought[], done?: (count: number) => void): Promise<Blob> {
  const layout = new ZipLayout()
  const parts: BlobPart[] = []
  for (const [n, { path, file, time }] of files.entries()) {
    const crc = await checkOf(file)
    const packed = worthPacking(path) && file.size <= mostPacked ? await packedOf(file) : undefined
    const smaller = packed && packed.size < file.size ? packed : undefined
    const data = smaller ?? file
    const header = layout.add({
      path,
      time: new Date(time ?? Date.now()),
      method: smaller ? 8 : 0,
      crc,
      size: file.size,
      packed: data.size,
    })
    parts.push(header as Uint8Array<ArrayBuffer>, data)
    done?.(n + 1)
  }
  parts.push(layout.finish() as Uint8Array<ArrayBuffer>)
  return new Blob(parts, { type: 'application/zip' })
}

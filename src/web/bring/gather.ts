// What someone brings, as files with their paths: chosen one by one, a folder chosen, or dropped, folders and all.

import type { Brought } from '../files/pack.ts'

/** Never worth sending: what a computer or git keeps beside the files. */
const skipped = new Set(['.git', '.DS_Store', 'Thumbs.db', 'desktop.ini'])
/** More than a zip may hold, so gathering stops rather than packing what the server would refuse. */
export const mostFiles = 50_000

export class TooMany extends Error {}

const kept = (path: string) => !path.split('/').some(each => skipped.has(each))

/** Files chosen, with the folder each is in when a folder was chosen. */
export function chosenFiles(files: FileList | null): Brought[] {
  const found = [...(files ?? [])]
    .map(file => ({ path: file.webkitRelativePath || file.name, file, time: file.lastModified }))
    .filter(each => kept(each.path))
  if (found.length > mostFiles) throw new TooMany()
  return found
}

/** Whether what is held over the page is files, which can be dropped, rather than words or a link. */
export const holdsFiles = (data: DataTransfer | null) => Boolean(data?.types.includes('Files'))

/** What was dropped, with every file inside each folder. */
export async function droppedFiles(data: DataTransfer): Promise<Brought[]> {
  // Each has to be taken while the drop is still going on, before anything waits.
  const taken = [...data.items].flatMap(each =>
    each.kind === 'file' ? [{ entry: each.webkitGetAsEntry(), file: each.getAsFile() }] : [],
  )
  const found: Brought[] = []
  for (const { entry, file } of taken) {
    if (entry) await walk(entry, found)
    // Some things dropped are only a file, with nothing to walk.
    else if (file && kept(file.name)) found.push({ path: file.name, file, time: file.lastModified })
  }
  return found
}

async function walk(entry: FileSystemEntry, found: Brought[]) {
  if (skipped.has(entry.name)) return
  if (found.length >= mostFiles) throw new TooMany()
  if (entry.isFile) {
    const file = await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail))
    found.push({ path: entry.fullPath.replace(/^\/+/, ''), file, time: file.lastModified })
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  // A folder gives what it holds a hundred or so at a time, until it gives nothing.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail))
    if (!some.length) return
    for (const each of some) await walk(each, found)
  }
}

/** What it is called on the page: a zip or a folder by its name, or how many files there are. */
export function nameOf(found: Brought[]): { name?: string; count: number } {
  const tops = new Set(found.map(each => each.path.split('/')[0]!))
  if (tops.size === 1) return { name: [...tops][0]!, count: found.length }
  return { count: found.length }
}

/** A zip that is brought by itself goes as it is. */
export const isZip = (found: Brought[]) =>
  found.length === 1 && /\.zip$/i.test(found[0]!.path) && !found[0]!.path.includes('/')

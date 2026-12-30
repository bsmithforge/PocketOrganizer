// The files of a folder someone brought, written back in its own way. A file whose entry didn't change is given back
// exactly as it was kept. In one that changed, only what changed is written again: the value at the top, the heading,
// or the words, rows and items of the text, each the way the file writes it. Links follow the files they lead to.

import { posix } from 'node:path'
import { Refused } from '../../shared/errors.ts'
import { isDay, isMoment, localTime, type Moment } from '../../shared/fields/date.ts'
import { makeKey, plain } from '../../shared/keys.ts'
import { checkedMerge } from '../../shared/text/by-block.ts'
import { type Gap, mergeTexts } from '../../shared/text/merge.ts'
import type { Field } from '../../shared/types.ts'
import { type FolderShape, holds, layoutOf, leadOf, splitTop, topOf } from './folder.ts'
import { changeTop, type TopChange } from './folder-top.ts'
import type { EntryState } from './form.ts'
import { type Context, valueIn, valueOut } from './values.ts'
import type { Node, Out } from './yaml.ts'

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'

/** Where the files of a collection's entries are, as they were kept and as they go now, by the ID of each entry. */
export interface Places {
  was: Map<string, string>
  now: Map<string, string>
}

export interface FolderFileOut {
  folder: FolderShape
  fields: Field[]
  /** The file as it last matched its entry, where it was then, and what the app held then. */
  file: string
  path: string
  state: EntryState
  /** What the app holds now, and where the file goes now. */
  now: EntryState
  to: string
  context: Context
  places: Places
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** A file of a folder, with what changed in its entry since it was kept, or the file as it was when nothing did. */
export function writeFolderFile(given: FolderFileOut): string {
  const { folder, state, now } = given
  const bom = given.file.startsWith('\uFEFF') ? '\uFEFF' : ''
  const crlf = given.file.includes('\r\n') && !/(^|[^\r])\n/.test(given.file)
  const file = given.file.slice(bom.length).replace(/\r\n?/g, '\n')
  const moved = posix.dirname(given.path) !== posix.dirname(given.to)
  const followed = [...given.places.now].some(([id, path]) => given.places.was.get(id) !== path)
  if (same(state.values, now.values) && !moved && !followed) return given.file

  const byKey = (key: string | undefined) => given.fields.find(each => each.key === key)
  const changed = (field: Field | undefined): field is Field =>
    field !== undefined && !same(state.values[field.id], now.values[field.id])
  const title = byKey(folder.title?.field)
  const titleAtTop = title === undefined || Object.hasOwn(folder.names, title.key)
  const layout = layoutOf(file, folder, titleAtTop)
  const edits: { from: number; to: number; text: string }[] = []

  // ------------------------------------------------ the text
  const text = byKey(folder.text)
  const words = text && bodyBack(given, layout.words, text)
  if (words !== undefined && words !== layout.words) {
    const [from, to] = layout.at
    if (!layout.words) {
      // Words where there were none go after a blank line, and the file ends with one line break.
      const head = file.slice(0, from)
      const gap = !head || head.endsWith('\n\n') ? '' : head.endsWith('\n') ? '\n' : '\n\n'
      edits.push({ from, to: file.length, text: `${gap}${words}\n` })
    } else if (!layout.before) edits.push({ from, to, text: words })
    // Lines of HTML before the heading stay there, as long as they didn't change.
    else if (words.startsWith(`${layout.before}\n\n`))
      edits.push({ from, to, text: words.slice(layout.before.length + 2) })
    else {
      // Those that start the words now take their place, and the rest go below the heading, so that none is there twice.
      const lead = leadOf(`${words}\n`).slice(0, words.length)
      const [start, end] = layout.beforeAt
      const next = lead.trim()
      edits.push({ from: start, to: next ? end : end + (file[end] === '\n' ? 1 : 0), text: next })
      edits.push({ from, to, text: words.slice(lead.length).replace(/^\s+/, '') })
    }
  }

  // ------------------------------------------------ the name, as the first heading says it
  if (title && !titleAtTop && changed(title) && typeof now.values[title.id] === 'string') {
    const called = now.values[title.id] as string
    if (layout.heading) edits.push({ from: layout.heading.words[0], to: layout.heading.words[1], text: called })
    else if (folder.title?.heading && !folder.wiki)
      edits.push({ from: layout.textAt, to: layout.textAt, text: `# ${called}\n\n` })
  }

  // ------------------------------------------------ the values at the top
  const changes: TopChange[] = []
  const { top } = topOf(file)
  const pairs = top.is === 'names' ? top.pairs : []
  const writtenAs = (name: string) => pairs.find(each => each.name === name)?.node
  // One file can write a name with other capitals than the rest, as it is read.
  const spelled = (name: string) =>
    (pairs.find(each => each.name === name) ?? pairs.find(each => plain(each.name) === plain(name)))?.name ?? name
  // In the order of the type's fields, as a database may keep the names of a shape in another.
  for (const field of given.fields) {
    const wanted = Object.hasOwn(folder.names, field.key) ? folder.names[field.key] : undefined
    if (wanted === undefined) continue
    const name = spelled(wanted)
    if (field.kind === 'link' && folder.wiki) {
      const links = wikiFieldBack(given, field, writtenAs(name))
      if (links) changes.push({ name, out: links })
    } else if (changed(field)) changes.push(topChange(given, field, name))
  }
  // A list of one stays a single value where the file wrote one, as "categories: jekyll".
  for (const each of changes)
    if (Array.isArray(each.out) && each.out.length === 1 && writtenAs(each.name)?.is === 'value') each.out = each.out[0]
  if (!edits.length && !changes.length) return given.file
  let out = file
  for (const each of edits.sort((a, b) => b.from - a.from))
    out = out.slice(0, each.from) + each.text + out.slice(each.to)
  if (changes.length) {
    const top = splitTop(out)
    const inside = changeTop(top.inside, top.format ?? 'yaml', changes)
    const fence = top.format === 'toml' ? '+++' : '---'
    out = `${fence}\n${inside}${fence}\n${top.format ? top.text : `\n${top.text}`}`
  }
  out = bom + out
  return crlf ? out.replace(/\n/g, '\r\n') : out
}

/**
 * A link field of a folder of notes, as `[[Name]]` for each entry it leads to, when it changed or one of them was
 * renamed. Each link that was there before stays as it was written, with words or a heading, under its new name.
 */
function wikiFieldBack(given: FolderFileOut, field: Field, written: Node | undefined): Out | undefined {
  const { places } = given
  const was = (given.state.values[field.id] as string[] | undefined) ?? []
  const now = (given.now.values[field.id] as string[] | undefined) ?? []
  const renamed = (id: string) => stemOf(places.was.get(id) ?? '') !== stemOf(places.now.get(id) ?? '')
  if (same(was, now) && !now.some(renamed)) return undefined
  if (!now.length) return undefined
  const before = new Map<string, string>()
  const items = written?.is === 'list' ? written.items : written ? [written] : []
  for (const item of items) {
    if (item.is !== 'value' || typeof item.value !== 'string') continue
    const target = /^\[\[([^[\]|#\n]+)/.exec(item.value)?.[1]
    const id = target && was.find(each => stemOf(places.was.get(each) ?? '') === posix.basename(target))
    if (id && !before.has(id)) before.set(id, item.value)
  }
  const called = now.flatMap(id => {
    const path = places.now.get(id)
    if (!path) return []
    const old = before.get(id)
    const stem = stemOf(path)
    return [
      old ? old.replace(/^\[\[((?:[^[\]|#\n]*\/)?)[^[\]|#\n/]+/, (_, folder) => `[[${folder}${stem}`) : `[[${stem}]]`,
    ]
  })
  if (!called.length) return undefined
  return field.many ? called : called[0]
}

/** What changes at the top for one field: its value as the app writes it, in the way the file wrote the old one. */
function topChange(given: FolderFileOut, field: Field, name: string): TopChange {
  const value = given.now.values[field.id]
  const { context } = given
  const out = valueOut(field, value, context)
  // A day is written bare where the file wrote a time bare, as TOML can.
  const day = typeof value === 'string' && isDay(value) ? value : undefined
  return {
    name,
    out: out === '' || (Array.isArray(out) && !out.length) ? undefined : out,
    reads: node => {
      if (field.kind === 'link' || field.kind === 'file') return true
      const read = valueIn(field, node, context, value)
      return 'value' in read && same(read.value, value)
    },
    ...(isMoment(value) ? { like: (written: string) => timeLike(written, value) } : {}),
    ...(day ? { like: (written: string) => (/^\d{4}-\d\d-\d\d/.test(written) ? day : undefined) } : {}),
  }
}

/** A moment written the way another time was, such as "2016-05-20 22:21:36 +0200" or "2023-01-01T08:00:00Z". */
export function timeLike(written: string, value: Moment): string | undefined {
  const was = /^(\d{4}-\d\d-\d\d)([T ])(\d\d:\d\d)(:\d\d)?(\.\d+)?( ?)(Z|[+-]\d\d:?\d\d)?$/.exec(written)
  if (!was) return undefined
  const [, , between, , seconds, parts, space, offset] = was
  const local = localTime(value.at, value.zone)
  const minutes = Math.round((Date.parse(`${local.replace(' ', 'T')}Z`) - Date.parse(value.at)) / 60_000)
  if (!offset) return undefined
  const sign = minutes < 0 ? '-' : '+'
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')
  const rest = String(Math.abs(minutes) % 60).padStart(2, '0')
  const zone =
    offset === 'Z' && minutes === 0
      ? 'Z'
      : offset.includes(':') || offset === 'Z'
        ? `${sign}${hours}:${rest}`
        : `${sign}${hours}${rest}`
  const second = String(new Date(value.at).getUTCSeconds()).padStart(2, '0')
  const part = parts ? `.${String(new Date(value.at).getUTCMilliseconds()).padStart(3, '0')}` : ''
  return `${local.slice(0, 10)}${between}${local.slice(11, 16)}${seconds || second !== '00' ? `:${second}` : ''}${part}${space}${zone}`
}

const stemOf = (path: string) => posix.basename(path).replace(/\.(?:md|mdx|markdown)$/i, '')

// ---------------------------------------------------------------- the text

/** A link in a file and in the text the app keeps of it, which are written differently. */
interface Span {
  file: [number, number]
  kept: [number, number]
  to: string
  kind: 'entry' | 'file' | 'wiki'
}

/**
 * The links of a file's text that the app keeps another way, found by reading both side by side. Everything else in
 * them is the same, since the app changes only where links lead. Nothing when they differ otherwise.
 */
export function linksBetween(file: string, kept: string): Span[] | undefined {
  const spans: Span[] = []
  const wiki = /!?\[\[([^[\]|#\n]+)(#[^[\]|\n]+)?(?:\|([^[\]\n]+))?\]\]/y
  const made = new RegExp(String.raw`\[((?:\\.|[^\]\\\n])*)\]\(entry:(${uuid})(#[^)\s]*)?\)`, 'y')
  const address = new RegExp(String.raw`(entry|file):(${uuid})(#[^\s)>]*)?`, 'y')
  const written = /[^\s()<>]*/y
  let [i, j] = [0, 0]
  while (i < file.length || j < kept.length) {
    if (file.startsWith('[[', i) && kept[j] === '[') {
      wiki.lastIndex = i
      made.lastIndex = j
      const [w, m] = [wiki.exec(file), made.exec(kept)]
      if (w && m) {
        spans.push({ file: [i, i + w[0].length], kept: [j, j + m[0].length], to: m[2]!, kind: 'wiki' })
        ;[i, j] = [i + w[0].length, j + m[0].length]
        continue
      }
    }
    if (/(?:\]\(|\]:[ \t]*<?)$/.test(kept.slice(Math.max(0, j - 8), j))) {
      address.lastIndex = j
      const a = address.exec(kept)
      if (a && !file.startsWith(a[0], i)) {
        written.lastIndex = i
        const w = written.exec(file)![0]
        spans.push({ file: [i, i + w.length], kept: [j, j + a[0].length], to: a[2]!, kind: a[1] as 'entry' | 'file' })
        ;[i, j] = [i + w.length, j + a[0].length]
        continue
      }
    }
    if (file[i] !== kept[j]) return undefined
    i++
    j++
  }
  return spans
}

/** The text of a file with what changed in its entry, links following the files they lead to. */
function bodyBack(given: FolderFileOut, words: string, field: Field): string | undefined {
  const was = given.state.values[field.id]
  const now = given.now.values[field.id]
  const before = typeof was === 'string' ? was : ''
  const after = typeof now === 'string' ? now : ''
  const spans = linksBetween(words, before)
  const from = posix.dirname(given.path)
  const to = posix.dirname(given.to)
  // Each link as it is written now, following its file when that moved.
  let followed = ''
  let at = 0
  const differs: Gap[] = []
  // How each link the app keeps was written in the file, so that it is written the same way again.
  const addresses = new Map<string, string>()
  for (const span of spans ?? []) {
    const written = words.slice(...span.file)
    const again = follow(given, span, written, from, to)
    followed += words.slice(at, span.file[0])
    followed += again
    at = span.file[1]
    differs.push({ from: span.kept[0], to: span.kept[1], text: again })
    addresses.set(before.slice(...span.kept), again)
  }
  followed += words.slice(at)
  if (before === after) return followed
  const fresh = (text: string) => writtenIn(given, text, addresses, to)
  const merged = mergeTexts(before, after, followed, { ...(spans ? { differs } : {}), fresh })
  // Each block it changed reads as the text now does, or else is written again, as the editor's save does.
  return checkedMerge(merged, { original: followed, was: fresh(before), wanted: fresh(after) })
}

/** A link of a file, changed only when the file it leads to, or the file it is in, moved or was renamed. */
function follow(given: FolderFileOut, span: Span, written: string, from: string, to: string) {
  const { was, now } = given.places
  if (span.kind === 'wiki') {
    const [old, next] = [was.get(span.to), now.get(span.to)]
    if (!old || !next || stemOf(old) === stemOf(next)) return written
    return written.replace(
      /^(!?\[\[)([^[\]|#\n]+)/,
      (_, open, name) => `${open}${name.includes('/') ? next.replace(/\.(?:md|mdx|markdown)$/i, '') : stemOf(next)}`,
    )
  }
  const [path, hash = ''] = written.split(/(?=#)/) as [string, string?]
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || !path) return written
  const target = span.kind === 'entry' ? now.get(span.to) : undefined
  const old = span.kind === 'entry' ? was.get(span.to) : undefined
  if (span.kind === 'entry' && (!target || !old)) return written
  if (from === to && (span.kind === 'file' || old === target)) return written
  let plain = path
  try {
    plain = decodeURI(path)
  } catch {}
  const goal = span.kind === 'entry' ? target! : posix.join(from, plain.replace(/^\//, ''))
  return addressLike(path, goal, to) + hash
}

/** The way from a folder to a file, written as another address was: with "./", an ending, "%20" or "/" or not. */
function addressLike(like: string, goal: string, from: string) {
  let path = like.startsWith('/') ? `/${goal}` : posix.relative(from, goal)
  if (!like.startsWith('/') && like.startsWith('./') && !path.startsWith('.')) path = `./${path}`
  if (!/\.(?:md|mdx|markdown)$/i.test(like.replace(/[?#].*$/, '')) && /\.(?:md|mdx|markdown)$/i.test(goal))
    path = path.replace(/\.(?:md|mdx|markdown)$/i, '')
  return like.includes('%') || /\s/.test(path) ? encodeURI(path) : path
}

/** Text from the app written as the file writes links: [[Name]] or a path, or the address it had. */
function writtenIn(given: FolderFileOut, text: string, addresses: Map<string, string>, from: string) {
  const { now } = given.places
  let out = text
  if (given.folder.wiki)
    out = out.replace(
      new RegExp(String.raw`(?<!!)\[((?:\\.|[^\]\\\n])*)\]\(entry:(${uuid})(#[^)\s]*)?\)`, 'g'),
      (all, said: string, id: string, hash = '') => {
        const path = now.get(id)
        if (addresses.has(all)) return addresses.get(all)!
        if (!path) return all
        const name = stemOf(path)
        const words = said.replace(/\\([[\]\\])/g, '$1')
        const at = hash ? `#${hash.slice(1)}` : ''
        return `[[${name}${at}${words === name && !at ? '' : `|${words}`}]]`
      },
    )
  return out.replace(
    new RegExp(String.raw`(\]\(|\]:[ \t]*<?)((entry|file):(${uuid})(#[^\s)>]*)?)`, 'g'),
    (all, start: string, address: string, kind: string, id: string, hash = '') => {
      const had = addresses.get(address) ?? addresses.get(`${kind}:${id}`)
      if (had) return start + (addresses.has(address) ? had : had.replace(/#.*$/, '') + hash)
      if (kind === 'file') {
        const name = given.context.files.get(id)
        return name ? `${start}${addressLike('', `files/${id}/${name}`, from)}` : all
      }
      const path = now.get(id)
      return path ? `${start}${addressLike('', path, from)}${hash}` : all
    },
  )
}

// ---------------------------------------------------------------- where it goes

/** Where a file goes now: renamed when its short name, its day or its name in a notes app changed, moved with Folder. */
export function pathNow(
  given: Pick<FolderFileOut, 'folder' | 'fields' | 'state' | 'now' | 'file'> & {
    path: string
    key: { was: string; now: string }
    language: string
  },
): string {
  const { folder, state, now } = given
  const byKey = (key: string | undefined) => given.fields.find(each => each.key === key)
  const changed = (field: Field | undefined): field is Field =>
    field !== undefined && !same(state.values[field.id], now.values[field.id])
  let dir = posix.dirname(given.path)
  const base = posix.basename(given.path)
  const ending = /\.(?:md|mdx|markdown)$/i.exec(base)?.[0] ?? ''
  let stem = base.slice(0, base.length - ending.length)
  // Its language at the end of its name, as about.fr.md.
  const said = folder.languages?.by === 'name' && stem.toLowerCase().endsWith(`.${given.language.toLowerCase()}`)
  const code = said ? stem.slice(stem.length - given.language.length - 1) : ''
  stem = stem.slice(0, stem.length - code.length)
  const bundle = /^_?index$/i.test(stem)
  const dayAt = /^(\d{4}-\d{2}-\d{2})(?=[-_ ]|$)/.exec(stem)
  let day = dayAt?.[1] ?? ''
  let rest = stem.slice(day.length)
  // A name that only the file's name says, as in a notes app, renames the file.
  const title = byKey(folder.title?.field)
  const named =
    title &&
    !Object.hasOwn(folder.names, title.key) &&
    (folder.wiki || !layoutOf(given.file.replace(/\r\n?/g, '\n'), folder, false).heading)
  if (!bundle) {
    if (named && changed(title) && typeof now.values[title.id] === 'string') {
      const called = now.values[title.id] as string
      if (folder.wiki) [day, rest] = ['', safeName(called)]
      else rest = `${day ? (rest.match(/^[-_ ]/)?.[0] ?? '-') : ''}${makeKey(called, '-') || 'entry'}`
    } else if (!named && given.key.was !== given.key.now && makeKey(rest.replace(/^[-_ ]/, ''), '-') === given.key.was)
      rest = `${rest.match(/^[-_ ]/)?.[0] ?? ''}${given.key.now}`
    const date = byKey(folder.date)
    if (date && day && !Object.hasOwn(folder.names, date.key) && changed(date)) {
      const value = now.values[date.id]
      const next =
        typeof value === 'string'
          ? value.slice(0, 10)
          : isMoment(value)
            ? localTime(value.at, value.zone).slice(0, 10)
            : ''
      if (next) day = next
    }
  }
  const inFolder = byKey(folder.folder)
  if (inFolder && changed(inFolder) && !bundle) {
    const name = (id: unknown) => inFolder.options?.find(each => each.id === id)?.name
    const [old, next] = [name(state.values[inFolder.id]), name(now.values[inFolder.id])]
    const parts = dir === '.' ? [] : dir.split('/')
    const kept = old ? parts.slice(0, parts.length - old.split('/').length) : parts
    dir = [...kept, ...(next ? folderNamed(next) : [])].join('/') || '.'
  }
  return inside(posix.join(dir, `${day}${rest}${code}${ending}`))
}

/** The folders a Folder's name stands for. One that could lead out of the folder, or that a computer can't hold, is refused. */
function folderNamed(name: string): string[] {
  const parts = name.split('/')
  if (parts.some(each => !each.trim() || each === '.' || each === '..' || /[\p{Cc}\\]/u.test(each))) throw outside(name)
  return parts
}

/** A path inside the folder, written the one way it can be. */
function inside(path: string): string {
  const normal = posix.normalize(path)
  if (normal === '..' || normal.startsWith('../') || normal.startsWith('/') || /[\p{Cc}\\]/u.test(normal))
    throw outside(path)
  return normal
}

const outside = (name: string) =>
  new Refused({
    code: 'invalid_value',
    field: 'folder',
    message: `"${name}" can't be the name of a folder inside the folder. Rename it in Folder.`,
  })

/** Another name for a file whose name another already has: the same, with a number at its end, as "Ideas-2.md". */
export function numbered(path: string, n: number, language: string, folder: FolderShape) {
  const base = posix.basename(path)
  const ending = /\.(?:md|mdx|markdown)$/i.exec(base)?.[0] ?? ''
  let stem = base.slice(0, base.length - ending.length)
  const said = folder.languages?.by === 'name' && stem.toLowerCase().endsWith(`.${language.toLowerCase()}`)
  const code = said ? stem.slice(stem.length - language.length - 1) : ''
  stem = stem.slice(0, stem.length - code.length)
  return posix.join(posix.dirname(path), `${stem}-${n}${code}${ending}`)
}

/** A name a file can have on any computer. */
const safeName = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}/\\:*?"<>|]/gu, '-')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120) || 'Untitled'

// ---------------------------------------------------------------- new files

/** A file for an entry that the folder doesn't have yet: its values at the top, its name as a heading, its text. */
export function newFolderFile(
  given: Pick<FolderFileOut, 'folder' | 'fields' | 'now' | 'context' | 'places'> & {
    to: string
    toml: boolean
    /** The top of another file of the folder, to write values as it does. */
    example?: Node
  },
): string {
  const { folder, now } = given
  const byKey = (key: string | undefined) => given.fields.find(each => each.key === key)
  const blank = { ...given, file: '', path: given.to, state: { ...now, values: {} } }
  const example = given.example?.is === 'names' ? given.example.pairs : []
  const changes: TopChange[] = []
  for (const field of given.fields) {
    const name = Object.hasOwn(folder.names, field.key) ? folder.names[field.key] : undefined
    if (name === undefined || !holds(folder, field)) continue
    if (field.kind === 'link' && folder.wiki) {
      const out = wikiFieldBack(blank, field, undefined)
      if (out !== undefined) changes.push({ name, out })
      continue
    }
    const change = topChange(blank, field, name)
    if (change.out === undefined) continue
    // Written as the folder's other files write it, and a time with its offset when none does.
    const like = example.find(each => each.name === name)?.node
    const written = like?.is === 'value' ? like.written : undefined
    const time =
      field.kind === 'date_time' ? '2000-01-01T00:00:00+00:00' : field.kind === 'date' ? '2000-01-01' : undefined
    changes.push({ ...change, ...((written ?? time) ? { example: written ?? time } : {}) })
  }
  const title = byKey(folder.title?.field)
  const called =
    title && !Object.hasOwn(folder.names, title.key) && folder.title?.heading ? now.values[title.id] : undefined
  const text = byKey(folder.text)
  const words =
    text && typeof now.values[text.id] === 'string'
      ? writtenIn(
          { ...given, file: '', path: given.to, state: now },
          now.values[text.id] as string,
          new Map(),
          posix.dirname(given.to),
        )
      : ''
  const below = [typeof called === 'string' ? `# ${called}` : '', words].filter(Boolean).join('\n\n')
  const fence = given.toml ? '+++' : '---'
  const head = changes.length ? `${fence}\n${changeTop('', given.toml ? 'toml' : 'yaml', changes)}${fence}\n` : ''
  return `${head}${head && below ? '\n' : ''}${below ? `${below}\n` : ''}`
}

/** Where a file for a new entry goes: in its Folder, named by its short name, or by its name in a notes app. */
export function newPath(
  given: Pick<FolderFileOut, 'folder' | 'fields' | 'now'> & {
    root: string
    key: string
    language: string
    first: string
  },
) {
  const { folder, now } = given
  const byKey = (key: string | undefined) => given.fields.find(each => each.key === key)
  const title = byKey(folder.title?.field)
  const named =
    title && folder.wiki && !Object.hasOwn(folder.names, title.key) && typeof now.values[title.id] === 'string'
  // A day that only the file's name says, as Jekyll has it, starts the name.
  const date = byKey(folder.date)
  const value = date && !Object.hasOwn(folder.names, date.key) ? now.values[date.id] : undefined
  const day =
    typeof value === 'string' && isDay(value)
      ? value
      : isMoment(value)
        ? localTime(value.at, value.zone).slice(0, 10)
        : undefined
  const stem = `${day && !named ? `${day}-` : ''}${named ? safeName(now.values[title.id] as string) : given.key}`
  const inFolder = byKey(folder.folder)
  const place = inFolder?.options?.find(each => each.id === now.values[inFolder.id])?.name
  const other = given.language !== given.first
  const code = folder.languages?.by === 'name' && other ? `.${given.language}` : ''
  const lang = folder.languages?.by === 'folder' ? [given.language] : []
  return inside(posix.join(...lang, given.root || '.', ...(place ? folderNamed(place) : []), `${stem}${code}.md`))
}

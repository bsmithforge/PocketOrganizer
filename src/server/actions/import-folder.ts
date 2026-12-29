// A folder someone brought as it is, such as this project's docs, a Jekyll blog's posts or a notes vault: the type
// suggested from its files, or the one it was dropped on, and which entry each file is, with its links and pictures.
// Nothing is saved here, and nothing in the files is changed. See import-plan.ts.

import { posix } from 'node:path'
import type { ImportShape, ImportSuggested } from '../../shared/imports.ts'
import { freeKey, isEntryKey, makeKey, plain } from '../../shared/keys.ts'
import { codeOf } from '../../shared/languages.ts'
import type { Kind } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import type { StoredType } from '../data/types.ts'
import { type FolderShape, hasWikiLinks, headingOf, isNested, topOf, type Where } from '../markdown/folder.ts'
import { reserved } from '../markdown/shape.ts'
import type { Node } from '../markdown/yaml.ts'
import { tidyName } from './file-check.ts'
import { guessKind } from './file-compare.ts'
import type { AsIs } from './import-read.ts'
import type { TypeInput } from './types.ts'

/** One file of the folder, read once. */
export interface FolderFile {
  path: string
  within: string
  text: string
}

/** An entry of the folder: its files, one for each language, the first first. */
export interface FolderEntry {
  key: string
  files: (FolderFile & { where: Where })[]
}

export interface FolderPlan {
  shape: FolderShape
  /** What the preview says of the shape, and what makeType takes, for a type that is made. */
  suggested?: ImportSuggested
  input?: TypeInput
  entries: FolderEntry[]
  /** The languages of its files, each by its code, and the files in those the place won't have, which stay out. */
  languages: string[]
  out: string[]
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
/** A folder or the end of a file name that is a language, such as "fr" or "zh-cn". */
const languageIn = (text: string) => {
  const code = codeOf(text)
  return code && languageNames.of(code) ? code : undefined
}
const stem = (path: string) => posix.basename(path).replace(/\.(?:md|mdx|markdown)$/i, '')
const dayAtStart = /^(\d{4}-\d{2}-\d{2})(?:[-_ ]|$)/

/** How a type made from a folder looks, until it is changed where types are. */
export const folderLook = { icon: 'book', color: 'blue' }

/** A name as people write it, from one a file or a folder has: "linkTitle" and "link_title" become "Link title". */
export function nameFrom(written: string) {
  // One with spaces is written as people write names already, as notes apps name files, and a date stays a date.
  const tidy = tidyName(written).trim()
  if (/\s/.test(tidy) || /^[\d_-]+$/.test(tidy)) return tidy
  const words = tidy
    .replace(/^[_\d\s-]+(?=\D)/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const lower = /\s/.test(written) || /[A-Z]/.test(written.replace(/^\p{Lu}/u, '')) ? words : words.toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/** Works out the shape of a folder, and which entry each of its files is. */
export function planFolder(
  person: Person,
  asIs: AsIs,
  files: FolderFile[],
  into: StoredType | undefined,
  chosen: ImportShape = {},
  /** The shape the folder was brought into its type in before. */
  kept?: FolderShape,
): FolderPlan {
  const { brand } = person
  // ------------------------------------------------ languages: by folder, or by the end of the name
  const levels = files.map(each => each.within.split('/'))
  const byFolder =
    files.length > 1 &&
    levels.every(each => each.length > 1 && languageIn(each[0]!)) &&
    new Set(levels.map(each => languageIn(each[0]!))).size > 1
  const suffixed = files.map(each => /^(.+)\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)$/.exec(stem(each.within)))
  const byName =
    !byFolder &&
    suffixed.some((each, i) => {
      if (!each || !languageIn(each[2]!)) return false
      const base = posix.join(posix.dirname(files[i]!.within), each[1]!)
      return files.some(
        (one, j) => j !== i && posix.join(posix.dirname(one.within), suffixed[j]?.[1] ?? stem(one.within)) === base,
      )
    })
  const placed = files.map((file, i) => {
    let path = file.within
    let code: string | undefined
    if (byFolder) {
      const [first, ...rest] = path.split('/')
      code = languageIn(first!)
      path = rest.join('/')
    } else if (byName && suffixed[i] && languageIn(suffixed[i][2]!)) {
      code = languageIn(suffixed[i][2]!)
      path = posix.join(posix.dirname(path), `${suffixed[i][1]}.md`)
    }
    return { file, path, code }
  })
  const codes = [...new Set(placed.flatMap(each => (each.code ? [each.code] : [])))]
  const multilingual = byFolder || byName
  const count = (code: string) => placed.filter(each => each.code === code).length
  const first = !multilingual
    ? (into?.language ?? brand.language)
    : into
      ? into.language
      : codes.includes(brand.language)
        ? brand.language
        : [...codes].sort((a, b) => count(b) - count(a))[0]!
  for (const each of placed) each.code ??= first
  const languages = multilingual ? [first, ...codes.filter(each => each !== first)] : [first]

  // ------------------------------------------------ the folder that holds them all, and the folders below it
  const dirs = placed.map(each =>
    posix
      .dirname(each.path)
      .split('/')
      .filter(part => part !== '.'),
  )
  const common: string[] = []
  for (let i = 0; dirs.every(each => each.length > i && each[i] === dirs[0]![i]); i++) common.push(dirs[0]![i]!)
  const isIndex = (path: string) => /^_?index$/i.test(stem(path))
  const folderOf = (i: number) =>
    dirs[i]!.slice(common.length, isIndex(placed[i]!.path) ? -1 : undefined)
      .map(each => tidyName(each))
      .join('/') || undefined
  const left = new Set(chosen.leave ?? [])
  const leftOut = (folder: string | undefined) =>
    folder !== undefined && [...left].some(each => folder === each || folder.startsWith(`${each}/`))

  // ------------------------------------------------ which entry each file is
  const groups = new Map<string, (FolderFile & { where: Where })[]>()
  const out: string[] = []
  for (const [i, { file, path, code }] of placed.entries()) {
    const folder = folderOf(i)
    const name = stem(path)
    const index = /^_?index$/i.test(name)
    const own = index ? (posix.dirname(path) === '.' ? asIs.name : posix.basename(posix.dirname(path))) || name : name
    const day = dayAtStart.exec(own)?.[1]
    const named = nameFrom(day && own.length > day.length ? own.slice(day.length + 1) : own)
    if (leftOut(folder) || (multilingual && !languages.includes(code!))) {
      out.push(file.path)
      continue
    }
    const where: Where = { named, ...(day ? { day } : {}), ...(folder ? { folder } : {}), language: code! }
    const at = posix.join(posix.dirname(path), index ? '' : name)
    groups.set(at, [...(groups.get(at) ?? []), { ...file, where }])
  }
  // Each one's short name is its file name, and the folder's before it when two would have the same.
  const entries: FolderEntry[] = []
  const wanted = new Map<string, string>()
  const folderName = (at: string) => (at === '.' ? '' : posix.basename(at))
  for (const at of groups.keys()) {
    const own = folderName(at) || asIs.name || 'index'
    const day = dayAtStart.exec(own)?.[1]
    wanted.set(at, makeKey(day && own.length > day.length ? own.slice(day.length + 1) : own, '-') || 'entry')
  }
  const counts = new Map<string, number>()
  for (const key of wanted.values()) counts.set(key, (counts.get(key) ?? 0) + 1)
  const taken = new Set<string>()
  for (const [at, group] of groups) {
    let key = wanted.get(at)!
    if (counts.get(key)! > 1)
      key = makeKey(
        `${
          posix
            .dirname(at)
            .split('/')
            .filter(each => each !== '.')
            .pop() ?? ''
        }-${key}`,
        '-',
      )
    key = freeKey(key.slice(0, 60).replace(/-+$/, '') || 'entry', taken, '-')
    if (!isEntryKey(key)) key = makeKey(key, '-') || 'entry'
    taken.add(key)
    group.sort((a, b) => Number(b.where.language === first) - Number(a.where.language === first))
    entries.push({ key, files: group })
  }

  // ------------------------------------------------ what the tops hold
  const tops = entries.map(entry => entry.files.map(file => ({ file, ...topOf(file.text.replace(/\r\n?/g, '\n')) })))
  const seen = new Map<string, { nodes: Node[]; byEntry: Map<number, Map<string, string>> }>()
  const stays = new Set<string>()
  for (const [n, entry] of tops.entries())
    for (const { file, top } of entry)
      for (const pair of top.is === 'names' ? top.pairs : []) {
        if (isNested(pair.node)) {
          stays.add(pair.name)
          continue
        }
        const had = seen.get(pair.name) ?? { nodes: [] as Node[], byEntry: new Map<number, Map<string, string>>() }
        had.nodes.push(pair.node)
        const values = had.byEntry.get(n) ?? new Map()
        values.set(file.where.language!, JSON.stringify(pair.node.is === 'value' ? pair.node.written : pair.node))
        had.byEntry.set(n, values)
        seen.set(pair.name, had)
      }
  const all = tops.flat()
  const headings = all.filter(each => headingOf(each.text)).length
  const days = entries.filter(each => each.files[0]!.where.day).length
  const wiki = all.some(each => hasWikiLinks(each.text))
  const varies = (name: string) =>
    [...(seen.get(name)?.byEntry.values() ?? [])].some(values => new Set(values.values()).size > 1)

  const by = byFolder ? 'folder' : 'name'
  if (into)
    return {
      shape: kept ?? intoType(into, seen, headings > 0, days > 0, wiki, multilingual && by).shape,
      entries,
      languages,
      out,
    }

  // ------------------------------------------------ a type suggested from them
  const fields: TypeInput['fields'] = []
  const from: ImportSuggested['fields'] = []
  const keys = [...reserved]
  const leftNames: string[] = []
  const add = (
    wantedKey: string,
    name: string,
    kind: Kind,
    source: ImportSuggested['fields'][number]['from'],
    more: { perLanguage?: boolean; options?: string[]; title?: boolean; files: number },
  ) => {
    const change = chosen.fields?.[wantedKey]
    if (change?.leave && !more.title) {
      from.push({ key: wantedKey, name, kind, from: source, perLanguage: false, files: more.files, left: true })
      if ('top' in source) leftNames.push(source.top)
      return undefined
    }
    const key = freeKey(makeKey(wantedKey, '_').replace(/^[\d_]+/, '') || 'field', keys, '_')
    keys.push(key)
    const finalKind = more.title ? 'text' : (change?.kind ?? kind)
    const perLanguage = multilingual && (more.perLanguage ?? false)
    fields.push({
      key,
      name: change?.name?.trim() || name,
      kind: finalKind,
      title: more.title ?? false,
      help: '',
      required: false,
      inList: more.title ?? false,
      hidden: false,
      running: false,
      perLanguage,
      shared: false,
      ...(finalKind === 'choice' || finalKind === 'choices'
        ? { options: (more.options ?? []).map(each => ({ name: each, hidden: false })) }
        : {}),
      ...(finalKind === 'link' || finalKind === 'file' ? { many: true } : {}),
    })
    from.push({
      key: wantedKey,
      name: change?.name?.trim() || name,
      kind: finalKind,
      from: source,
      perLanguage,
      files: more.files,
      ...(more.options ? { options: more.options } : {}),
      ...(more.title ? { title: true as const } : {}),
    })
    return key
  }
  const shape: FolderShape = {
    names: {},
    wiki,
    ...(multilingual ? { languages: { by: byFolder ? 'folder' : 'name', first } } : {}),
  }
  // The name: from "title" at the top, where most have it, else the first heading, else the file name.
  const titleName = [...seen.keys()].find(
    each => /^(title|name)$/i.test(each) && (seen.get(each)?.nodes.length ?? 0) >= 1,
  )
  // Notes apps name each note by its file, and link to it by that name.
  const fromHeading = (chosen.title ? chosen.title === 'heading' : !wiki) && headings > 0
  const title = add(
    titleName ?? 'name',
    titleName ? nameFrom(titleName) : 'Name',
    'text',
    titleName ? { top: titleName } : fromHeading ? { heading: true } : { file: true },
    {
      title: true,
      perLanguage: titleName ? varies(titleName) : multilingual,
      files: titleName ? seen.get(titleName)!.nodes.length : all.length,
    },
  )!
  shape.title = { field: title, heading: fromHeading }
  if (titleName) shape.names[title] = titleName
  const text = add('text', 'Text', 'rich_text', { text: true }, { perLanguage: true, files: all.length })
  if (text) shape.text = text
  const dateName = [...seen.keys()].find(each => /^date$/i.test(each))
  if (days && !dateName) {
    const key = add('date', 'Date', 'date', { day: true }, { files: days })
    if (key) shape.date = key
  }
  for (const [name, { nodes }] of seen) {
    if (name === titleName) continue
    const kind = kindOf(nodes, varies(name))
    const options =
      kind === 'choice' ? [...new Set(nodes.map(each => (each.is === 'value' ? each.written : '')))] : undefined
    const key = add(
      name,
      nameFrom(name),
      kind,
      { top: name },
      { perLanguage: varies(name), ...(options ? { options } : {}), files: nodes.length },
    )
    if (!key) continue
    shape.names[key] = name
    if (name === dateName && days) shape.date = key
  }
  if (leftNames.length) shape.left = leftNames
  const folders = [...new Set(placed.map((_, i) => folderOf(i)).filter(each => each !== undefined))].sort()
  const inFolders = entries.map(each => each.files[0]!.where.folder)
  if (new Set(inFolders).size > 1) {
    const key = add(
      'folder',
      'Folder',
      'choice',
      { folder: true },
      { options: [...new Set(inFolders.flatMap(each => each ?? []))].sort(), files: inFolders.filter(Boolean).length },
    )
    if (key) shape.folder = key
  }
  const called = nameFrom(common.at(-1) ?? asIs.name ?? '') || 'Pages'
  const plural = chosen.plural?.trim() || called
  const name = chosen.name?.trim() || (plural.length > 3 && /[^s]s$/.test(plural) ? plural.slice(0, -1) : plural)
  // Someone's personal details, such as an email address, make it private at first.
  const personal = fields.some(each => each.kind === 'email' || each.kind === 'phone')
  const input: TypeInput = {
    name,
    plural,
    ...folderLook,
    private: chosen.private ?? personal,
    guidance: '',
    languages: multilingual,
    language: first,
    sending: false,
    channels: [],
    calendar: false,
    dates: [],
    fields,
  }
  const suggested: ImportSuggested = {
    fields: from,
    folders,
    title: titleName ? 'top' : shape.title.heading ? 'heading' : 'file',
    ...(multilingual ? { languages: { by: byFolder ? 'folder' : 'name', codes: languages } } : {}),
    stays: [...stays],
    private: personal,
  }
  return { shape, suggested, input, entries, languages, out }
}

/** The shape of a folder dropped on a type: each name at the top that is one of its fields, by its key or its name. */
function intoType(
  type: StoredType,
  seen: Map<string, unknown>,
  headings: boolean,
  days: boolean,
  wiki: boolean,
  by: 'folder' | 'name' | false,
): { shape: FolderShape } {
  const fields = type.fields.filter(each => !each.hidden)
  const shape: FolderShape = { names: {}, wiki, ...(by ? { languages: { by, first: type.language } } : {}) }
  for (const name of seen.keys()) {
    const field =
      fields.find(each => each.key === name) ??
      fields.find(
        each =>
          plain(each.name).trim() === plain(nameFrom(name)).trim() || plain(each.name).trim() === plain(name).trim(),
      )
    if (field && !Object.hasOwn(shape.names, field.key)) shape.names[field.key] = name
  }
  const title = fields.find(each => each.title)
  if (title) shape.title = { field: title.key, heading: headings }
  const text = fields.find(each => each.kind === 'rich_text')
  if (text && !Object.hasOwn(shape.names, text.key)) shape.text = text.key
  const date =
    fields.find(each => each.kind === 'date' && plain(each.name) === 'date') ??
    fields.find(each => each.kind === 'date')
  if (date && days) shape.date = date.key
  const folder = fields.find(each => each.kind === 'choice' && plain(each.name) === 'folder')
  if (folder) shape.folder = folder.key
  return { shape }
}

/**
 * The kind that suits every value a name has in the files, leaving out empty ones. Words that repeat, in a few ways
 * only, are a choice, unless they differ between languages. [[Name]] is a link, as notes apps make it, and one word
 * where the others are lists is a list of one.
 */
function kindOf(given: Node[], varies: boolean): Kind {
  const nodes = given.filter(each => !(each.is === 'value' && (each.value === null || each.written === '')))
  if (!nodes.length) return 'text'
  const wiki = (each: Node) => each.is === 'value' && /^\[\[[^[\]\n]+\]\]$/.test(each.written)
  if (nodes.every(each => wiki(each) || (each.is === 'list' && each.items.length && each.items.every(wiki))))
    return 'link'
  const kinds = new Set(nodes.map(guessKind))
  const one = kinds.size === 1 ? [...kinds][0]! : undefined
  if (one && one !== 'text') return one
  if (!one) {
    if ([...kinds].every(each => each === 'date' || each === 'date_time')) return 'date_time'
    if (kinds.has('tags') && [...kinds].every(each => each === 'tags' || each === 'text')) return 'tags'
    if ([...kinds].every(each => each === 'text' || each === 'long_text' || each === 'url' || each === 'email'))
      return kinds.has('long_text') ? 'long_text' : 'text'
    return 'text'
  }
  const words = nodes.map(each => (each.is === 'value' ? each.written : ''))
  const distinct = new Set(words)
  return !varies &&
    words.length > 1 &&
    distinct.size < words.length &&
    distinct.size <= 12 &&
    words.every(each => each.length <= 60)
    ? 'choice'
    : 'text'
}

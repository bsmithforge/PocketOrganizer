// A folder someone brought as it is, such as this project's docs, a Jekyll blog's posts or a notes vault: the type
// suggested from its files, or the one it was dropped on, and which entry each file is, with its links and pictures.
// Nothing is saved here, and nothing in the files is changed. See import-plan.ts.

import { posix } from 'node:path'
import { Refused } from '../../shared/errors.ts'
import type { ImportShape, ImportSuggested } from '../../shared/imports.ts'
import { keyGiver, makeKey, plain } from '../../shared/keys.ts'
import { codeOf } from '../../shared/languages.ts'
import { type Kind, most } from '../../shared/types.ts'
import type { Person } from '../access.ts'
import type { StoredType } from '../data/types.ts'
import { type FolderShape, hasWikiLinks, headingOf, isNested, topOf, type Where } from '../markdown/folder.ts'
import { reserved } from '../markdown/shape.ts'
import { mostNames, type Node, sizeOf } from '../markdown/yaml.ts'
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
  /** The languages of its files, each by its code, and the files that stay out. */
  languages: string[]
  out: string[]
  /** Each name that can be a field and each folder, also of files that stay out, since a choice may be older. */
  had: { names: Set<string>; folders: Set<string> }
  /** How many names stay out because a type can't have a field for each. */
  rare?: number
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
/** A folder or the end of a file name that is a language, such as "fr" or "zh-cn". */
const languageIn = (text: string) => {
  const code = codeOf(text)
  return code && languageNames.of(code) ? code : undefined
}
const stem = (path: string) => posix.basename(path).replace(/\.(?:md|mdx|markdown)$/i, '')
/** The most names and values that the tops of a folder's files hold together: 50 in each of 10,000 files. */
const mostHeld = 500_000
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

/**
 * Works out the shape of a folder, and which entry each of its files is. Only files that come in count, unless none
 * does.
 */
export async function planFolder(
  person: Person,
  asIs: AsIs,
  files: FolderFile[],
  into: StoredType | undefined,
  chosen: ImportShape = {},
  {
    kept,
    comesIn,
    pause,
  }: {
    /** The shape the folder was brought into its type in before. */
    kept?: FolderShape | undefined
    /** Whether files in a language come in, by its code. */
    comesIn: (code: string) => boolean
    pause: () => Promise<void>
  },
): Promise<FolderPlan> {
  const { brand } = person
  // ------------------------------------------------ languages: by folder, or by the end of the name
  const levels = files.map(each => each.within.split('/'))
  const byFolder =
    files.length > 1 &&
    levels.every(each => each.length > 1 && languageIn(each[0]!)) &&
    new Set(levels.map(each => languageIn(each[0]!))).size > 1
  const suffixed: (RegExpExecArray | null)[] = []
  /** How many files have each name, without the language at its end. */
  const named = new Map<string, number>()
  for (const { within } of files) {
    await pause()
    const found = /^(.+)\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)$/.exec(stem(within))
    const base = posix.join(posix.dirname(within), found?.[1] ?? stem(within))
    named.set(base, (named.get(base) ?? 0) + 1)
    suffixed.push(found && languageIn(found[2]!) ? found : null)
  }
  const byName =
    !byFolder &&
    suffixed.some((each, i) => each && named.get(posix.join(posix.dirname(files[i]!.within), each[1]!))! > 1)
  const placed = files.map((file, i) => {
    let path = file.within
    let code: string | undefined
    if (byFolder) {
      const [first, ...rest] = path.split('/')
      code = languageIn(first!)
      path = rest.join('/')
    } else if (byName && suffixed[i]) {
      code = languageIn(suffixed[i][2]!)
      path = posix.join(posix.dirname(path), `${suffixed[i][1]}.md`)
    }
    return { file, path, code }
  })
  const multilingual = byFolder || byName
  // Where others say their language, a file that doesn't is in the place's first, as its type is when it is here.
  const ours = into?.language ?? brand.language
  for (const each of placed) each.code ??= ours
  const count = new Map<string, number>()
  for (const { code } of placed) count.set(code!, (count.get(code!) ?? 0) + 1)
  const codes = [...count.keys()]
  const able = codes.some(comesIn) ? codes.filter(comesIn) : codes
  const first = into || able.includes(ours) ? ours : [...able].sort((a, b) => count.get(b)! - count.get(a)!)[0]!
  const languages = [first, ...codes.filter(each => each !== first)]
  /** One language that is left, in a place with no other, needs nothing said about languages. */
  const inLanguages = multilingual && (able.length > 1 || brand.languages.length > 1)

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
  const leftOut = (folder: string) =>
    left.size > 0 && folder.split('/').some((_, i, parts) => left.has(parts.slice(0, i + 1).join('/')))

  // ------------------------------------------------ which entry each file is, and what its top holds
  type Read = { file: FolderFile & { where: Where }; comes: boolean; top: Node; text: string }
  const groups = new Map<string, Read[]>()
  const out: string[] = []
  const had: FolderPlan['had'] = { names: new Set(['name', 'text', 'date', 'folder']), folders: new Set() }
  const folders = new Set<string>()
  let held = 0
  for (const [i, { file, path, code }] of placed.entries()) {
    await pause()
    const folder = folderOf(i)
    const { top, text } = topOf(file.text.replace(/\r\n?/g, '\n'))
    // Every top is kept until all are compared, so there is a limit to what they hold together.
    held += sizeOf(top)
    if (held > mostHeld)
      throw new Refused({
        code: 'too_large',
        message: 'There is too much at the top of these files to read at once. Bring in fewer files at a time.',
      })
    if (folder) had.folders.add(folder)
    if (folder && able.includes(code!)) folders.add(folder)
    if (top.is === 'names') for (const { name, node } of top.pairs) if (!isNested(node)) had.names.add(name)
    const comes = able.includes(code!) && !(folder && leftOut(folder))
    if (!comes) out.push(file.path)
    const name = stem(path)
    const index = isIndex(path)
    const own = index ? (posix.dirname(path) === '.' ? asIs.name : posix.basename(posix.dirname(path))) || name : name
    const day = dayAtStart.exec(own)?.[1]
    const called = nameFrom(day && own.length > day.length ? own.slice(day.length + 1) : own)
    const where: Where = { named: called, ...(day ? { day } : {}), ...(folder ? { folder } : {}), language: code! }
    const at = posix.join(posix.dirname(path), index ? '' : name)
    const group = groups.get(at) ?? []
    group.push({ file: { ...file, where }, comes, top, text })
    groups.set(at, group)
  }
  for (const [at, group] of groups) if (!group.some(each => each.comes)) groups.delete(at)
  // Each one's short name is its file name, and the folder's before it when two would have the same.
  const wanted = new Map<string, string>()
  const folderName = (at: string) => (at === '.' ? '' : posix.basename(at))
  for (const at of groups.keys()) {
    const own = folderName(at) || asIs.name || 'index'
    const day = dayAtStart.exec(own)?.[1]
    wanted.set(at, makeKey(day && own.length > day.length ? own.slice(day.length + 1) : own, '-') || 'entry')
  }
  const counts = new Map<string, number>()
  for (const key of wanted.values()) counts.set(key, (counts.get(key) ?? 0) + 1)
  const keyFor = keyGiver([], '-')
  const entries: FolderEntry[] = []
  const seen = new Map<string, { nodes: Node[]; byEntry: Map<string, Set<string>> }>()
  const stays = new Set<string>()
  for (const [at, group] of groups) {
    await pause()
    const own = wanted.get(at)!
    const above = folderName(posix.dirname(at))
    const key = keyFor(counts.get(own)! > 1 ? makeKey(`${above}-${own}`, '-') : own)
    group.sort((a, b) => Number(b.file.where.language === first) - Number(a.file.where.language === first))
    entries.push({ key, files: group.filter(each => each.comes).map(each => each.file) })
    for (const { top, comes } of group)
      for (const pair of top.is === 'names' ? top.pairs : []) {
        if (isNested(pair.node)) {
          if (comes) stays.add(pair.name)
          continue
        }
        const each = seen.get(pair.name) ?? { nodes: [] as Node[], byEntry: new Map<string, Set<string>>() }
        if (comes) each.nodes.push(pair.node)
        // What another language says tells whether a name differs between them, also when its file stays out.
        const values = each.byEntry.get(at) ?? new Set<string>()
        values.add(JSON.stringify(pair.node.is === 'value' ? pair.node.written : pair.node))
        each.byEntry.set(at, values)
        seen.set(pair.name, each)
      }
  }
  for (const [name, { nodes }] of seen) if (!nodes.length) seen.delete(name)
  const all = [...groups.values()].flat().filter(each => each.comes)
  let headings = 0
  let wiki = false
  for (const { text } of all) {
    await pause()
    if (headingOf(text)) headings++
    wiki ||= hasWikiLinks(text)
  }
  const days = entries.filter(each => each.files[0]!.where.day).length
  const varies = (name: string) => [...(seen.get(name)?.byEntry.values() ?? [])].some(values => values.size > 1)

  const by = byFolder ? ('folder' as const) : ('name' as const)
  if (into)
    return {
      shape: kept ?? intoType(into, seen, headings > 0, days > 0, wiki, multilingual && by).shape,
      entries,
      languages,
      out,
      had,
    }

  // ------------------------------------------------ a type suggested from them
  const fields: TypeInput['fields'] = []
  const from: ImportSuggested['fields'] = []
  const keyOf = keyGiver(reserved, '_')
  const leftNames: string[] = []
  // The name: from "title" at the top, where most have it, else the first heading, else the file name.
  const titleName = [...seen.keys()].find(each => /^(title|name)$/i.test(each))
  const dateName = [...seen.keys()].find(each => /^date$/i.test(each))
  const inFolders = entries.map(each => each.files[0]!.where.folder)
  const hasFolders = new Set(inFolders).size > 1
  // More names than a type can have fields: those that the fewest files use stay out, after any brought back by hand.
  const isBack = (name: string) => Number(chosen.fields?.[name]?.leave === false)
  const beside = ['text', ...(days && !dateName ? ['date'] : []), ...(hasFolders ? ['folder'] : [])]
  const room = most.fields - 1 - beside.filter(each => !chosen.fields?.[each]?.leave).length
  const byUse = [...seen]
    .filter(([name]) => name !== titleName && !chosen.fields?.[name]?.leave)
    .sort(([a, one], [b, other]) => isBack(b) - isBack(a) || other.nodes.length - one.nodes.length)
    .map(([name]) => name)
  const rare = new Set(byUse.slice(room))
  // Nobody looks through thousands to bring one back, so past those only their number is said.
  for (const name of byUse.slice(mostNames)) {
    seen.delete(name)
    leftNames.push(name)
  }
  const add = (
    wantedKey: string,
    name: string,
    kind: Kind,
    source: ImportSuggested['fields'][number]['from'],
    more: { perLanguage?: boolean; options?: string[]; title?: boolean; files: number },
  ) => {
    const change = chosen.fields?.[wantedKey]
    if (!more.title && (change?.leave || ('top' in source && rare.has(source.top)))) {
      from.push({ key: wantedKey, name, kind, from: source, perLanguage: false, files: more.files, left: true })
      if ('top' in source) leftNames.push(source.top)
      return undefined
    }
    const key = keyOf(makeKey(wantedKey, '_').replace(/^[\d_]+/, '') || 'field')
    const finalKind = more.title ? 'text' : (change?.kind ?? kind)
    const perLanguage = inLanguages && (more.perLanguage ?? false)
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
    ...(multilingual ? { languages: { by, first } } : {}),
  }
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
  if (hasFolders) {
    const options = [...new Set(inFolders.flatMap(each => each ?? []))].sort()
    const files = inFolders.filter(Boolean).length
    // More than a choice can have are words.
    const fits = options.length <= most.options
    const key = add(
      'folder',
      'Folder',
      fits ? 'choice' : 'text',
      { folder: true },
      { ...(fits ? { options } : {}), files },
    )
    if (key) shape.folder = key
  }
  // A folder with a page of its own, such as docs/home/index.md, is that page's, so the one around it names them all.
  const hasPage = placed.some((each, i) => isIndex(each.path) && dirs[i]!.length === common.length)
  const called = nameFrom(common.at(hasPage && common.length > 1 ? -2 : -1) ?? asIs.name) || 'Pages'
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
    languages: inLanguages,
    language: first,
    sending: false,
    channels: [],
    calendar: false,
    dates: [],
    fields,
  }
  const suggested: ImportSuggested = {
    fields: from,
    folders: [...folders].sort(),
    title: titleName ? 'top' : shape.title.heading ? 'heading' : 'file',
    ...(inLanguages ? { languages: { by, codes: languages } } : {}),
    stays: [...stays],
    private: personal,
  }
  return { shape, suggested, input, entries, languages, out, had, rare: rare.size }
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
  const byKey = new Map(fields.map(each => [each.key, each]))
  const called = (name: string) => plain(name).trim()
  const byName = new Map([...fields].reverse().map(each => [called(each.name), each]))
  for (const name of seen.keys()) {
    const field = byKey.get(name) ?? byName.get(called(name)) ?? byName.get(called(nameFrom(name)))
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

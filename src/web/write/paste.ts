// Cleans up what is pasted from elsewhere, before the editor reads it. The editor drops colors, fonts
// and sizes by itself. This puts right what would otherwise come out wrong, mostly from Word and Google Docs:
// lists that aren't lists, bold that isn't bold, and tables with more in a cell than Markdown can hold.

import { linkedFile } from '../../shared/text/links.ts'
import { addressFrom } from './address.ts'

const all = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]
/** The style as it was written. Browsers leave out what only Word understands. */
const styleOf = (element: Element) => element.getAttribute('style') ?? ''
const unwrap = (element: Element) => element.replaceWith(...element.childNodes)
const blocks = 'p, div, ul, ol, li, table, blockquote, pre, h1, h2, h3, h4, h5, h6'

/** Also gives the number of pictures that were left out. Those that are here already stay. */
export function tidyPasted(html: string): { html: string; pictures: number } {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  // What was copied here is in order already.
  const isOurs = Boolean(body.querySelector('[data-pm-slice]'))
  if (!isOurs) {
    for (const each of all(body, 'style, script, title, xml, [style*="mso-element:comment"], .MsoCommentReference'))
      each.remove()
    for (const each of all(body, '[style*="display:none"], [style*="display: none"], [style*="mso-hide:all"]'))
      each.remove()
    tidyLists(body)
    tidyBlocks(body)
  }
  const pictures = all(body, 'img').filter(each => {
    const address = addressFrom(each.getAttribute('src') ?? '')
    const isHere = address && linkedFile(address)
    if (isHere) each.setAttribute('src', address)
    else if (!isOurs) each.remove()
    return !isHere && !isOurs
  })
  tidyLinks(body)
  if (!isOurs) {
    for (const each of all(body, 'table')) tidyTable(each)
    tidySpaces(body)
  }
  return { html: body.innerHTML, pictures: pictures.length }
}

function tidyLinks(body: HTMLElement) {
  for (const link of all(body, 'a')) {
    const typed = link.dataset.address ?? link.getAttribute('href') ?? ''
    // Google sends people through its own address first.
    const through = URL.parse(typed)
    const isDetour = through && /(^|\.)google\.[a-z.]+$/.test(through.hostname) && through.pathname === '/url'
    const address = addressFrom((isDetour && through.searchParams.get('q')) || typed)
    link.removeAttribute('data-address')
    if (address && !/^#/.test(typed)) link.setAttribute('href', address)
    else unwrap(link)
  }
}

function tidyBlocks(body: HTMLElement) {
  // Google Docs wraps everything in bold text that isn't bold.
  for (const each of all(body, 'b, strong'))
    if (/(?<![\w-])font-weight:\s*(normal|[1-4]00)/.test(styleOf(each)) || each.querySelector(blocks)) unwrap(each)
  const rename = (element: Element, name: string) => {
    const now = document.createElement(name)
    now.append(...element.childNodes)
    element.replaceWith(now)
    return now
  }
  for (const each of all(body, 'p.MsoTitle')) rename(each, 'h1')
  // Word on the web only says that it is a heading.
  for (const each of all(body, 'p[role=heading]'))
    rename(each, `h${Math.min(Math.max(Number(each.getAttribute('aria-level')) || 1, 1), 6)}`)
  for (const each of all(body, 'p.MsoQuote, p.MsoIntenseQuote')) {
    const quote = document.createElement('blockquote')
    each.replaceWith(quote)
    quote.append(each)
  }
  // A heading looks like one without being bold as well.
  for (const heading of all(body, 'h1, h2, h3, h4, h5, h6')) {
    for (const each of all(heading, 'b, strong')) unwrap(each)
    for (const each of all(heading, '[style]')) each.style.removeProperty('font-weight')
  }
  // Empty lines only made space between paragraphs.
  for (const each of all(body, 'br'))
    if (each.parentElement === body || each.classList.contains('Apple-interchange-newline')) each.remove()
  for (const each of all(body, 'p, h1, h2, h3, h4, h5, h6'))
    if (!each.textContent!.replace(/\s/g, '') && !each.querySelector('img, input')) each.remove()
}

/** Keeps the spaces that French puts before some punctuation, and that numbers have. Others are only leftovers. */
function tidySpaces(body: HTMLElement) {
  const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const node = texts.currentNode as Text
    if (node.parentElement?.closest('pre, code')) continue
    node.data = node.data.replace(/[ \n\t]* [ \n\t ]*/g, (found, at: number, whole: string) => {
      const [before, after] = [whole[at - 1] ?? '', whole[at + found.length] ?? '']
      const isMeant = found === ' ' && (/[:;!?»%€$]/.test(after) || before === '«' || /\d/.test(before + after))
      return isMeant ? found : ' '
    })
  }
}

// ----------------------------------------------------------------------- lists

interface Item {
  level: number
  isOrdered: boolean
  start: number
  /** Starts a new list, even when it comes straight after another. */
  list: string
  content: Node[]
}

function tidyLists(body: HTMLElement) {
  fromWord(body)
  fromWordOnline(body)
  // Google Docs puts a list inside a list, instead of in the item it belongs to.
  for (const list of all(body, 'ul > ul, ul > ol, ol > ul, ol > ol')) {
    const before = list.previousElementSibling
    if (before?.tagName === 'LI') before.append(list)
  }
  for (const list of all(body, 'ul')) {
    const items = [...list.children] as HTMLElement[]
    const box = (item: HTMLElement) =>
      item.querySelector<HTMLInputElement>(
        ':scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]',
      )
    const isTask = (item: HTMLElement) => item.getAttribute('role') === 'checkbox' || Boolean(box(item))
    if (!items.length || !items.every(isTask)) continue
    list.dataset.type = 'taskList'
    for (const item of items) {
      const isChecked = item.getAttribute('aria-checked') === 'true' || box(item)?.checked
      item.dataset.type = 'taskItem'
      item.dataset.checked = String(Boolean(isChecked))
      for (const each of all(item, 'img, input')) if (each.closest('li') === item) each.remove()
    }
  }
}

/** Word writes the items of a list as paragraphs, with the bullet or the number as text. */
function fromWord(body: HTMLElement) {
  const marks = /mso-list:\s*(l\d+)\s+level(\d+)\s+(lfo\d+)/
  const items = all(body, 'p').filter(each => marks.test(styleOf(each)))
  const read = (element: HTMLElement): Item => {
    const [, , level, list] = marks.exec(styleOf(element))!
    const mark = element.querySelector('[style*="mso-list:Ignore"], [style*="mso-list: Ignore"]')
    const text = mark?.textContent?.trim() ?? ''
    mark?.remove()
    return {
      level: Number(level),
      // Second levels count with letters, which Markdown doesn't have.
      isOrdered: /^\(?([0-9]+|[a-z]{1,4})[.)]/i.test(text),
      start: Number.parseInt(text.replace('(', ''), 10) || 1,
      list: list!,
      content: [...element.childNodes],
    }
  }
  group(items, each => each, read)
}

/** Word on the web makes a list of its own for every item. */
function fromWordOnline(body: HTMLElement) {
  const items = all(body, 'li[data-aria-level]').filter(each => each.parentElement?.children.length === 1)
  const outer = (item: HTMLElement) => item.closest<HTMLElement>('.ListContainerWrapper') ?? item.parentElement!
  group(items, outer, item => ({
    level: Number(item.dataset.ariaLevel),
    isOrdered: item.parentElement!.tagName === 'OL',
    start: Number(item.parentElement!.getAttribute('start')) || 1,
    list: item.dataset.listid ?? '',
    content: [...item.childNodes],
  }))
}

/** Makes one list from items that follow each other. */
function group(items: HTMLElement[], outer: (item: HTMLElement) => HTMLElement, read: (item: HTMLElement) => Item) {
  let rest = items
  while (rest.length) {
    const run = [rest[0]!]
    while (rest[run.length] && outer(run.at(-1)!).nextElementSibling === outer(rest[run.length]!))
      run.push(rest[run.length]!)
    rest = rest.slice(run.length)
    const places = [...new Set(run.map(outer))]
    places[0]!.before(...build(run.map(read)))
    for (const each of places) each.remove()
  }
}

function build(items: Item[]): HTMLElement[] {
  const lists: HTMLElement[] = []
  /** The lists that are open, from the outside in. */
  let open: { element: HTMLElement; level: number; list: string }[] = []
  for (const { level, isOrdered, start, list, content } of items) {
    open = open.filter(each => each.level <= level)
    const tag = isOrdered ? 'OL' : 'UL'
    const last = open.at(-1)
    const isSame = last?.level === level && last.element.tagName === tag && (level > 1 || last.list === list)
    if (!isSame) {
      if (last?.level === level) open.pop()
      const element = document.createElement(tag)
      if (isOrdered && start !== 1) element.setAttribute('start', String(start))
      const parent = open.at(-1)?.element.lastElementChild
      if (parent) parent.append(element)
      else lists.push(element)
      open.push({ element, level, list })
    }
    const item = document.createElement('li')
    if (content.some(each => each instanceof Element && each.matches('p'))) item.append(...content)
    else {
      const text = document.createElement('p')
      text.append(...content)
      item.append(text)
    }
    open.at(-1)!.element.append(item)
  }
  return lists
}

// ---------------------------------------------------------------------- tables

/** In Markdown, every row is as long as the first, and a cell holds a single line. */
function tidyTable(table: HTMLElement) {
  if (!table.isConnected) return
  // Only the innermost of tables in tables. The others are there for how it looks.
  if (table.querySelector('table')) {
    const cells = all(table, 'td, th').filter(each => each.closest('table') === table)
    table.replaceWith(...cells.flatMap(each => [...each.childNodes]))
    return
  }
  // Otherwise it would be as wide as it was there, until it is opened again.
  table.removeAttribute('style')
  for (const each of all(table, 'colgroup')) each.remove()
  const rows = all(table, 'tr')
  for (const caption of all(table, 'caption')) table.before(...caption.childNodes, document.createElement('br'))
  for (const cell of all(table, 'td, th')) {
    const { colSpan, rowSpan } = cell as HTMLTableCellElement
    cell.removeAttribute('colspan')
    cell.removeAttribute('rowspan')
    const at = [...cell.parentElement!.children].indexOf(cell)
    const row = rows.indexOf(cell.closest('tr')!)
    const blank = () => document.createElement('td')
    // What was one large cell becomes one cell with empty ones around it.
    for (let i = 1; i < Math.min(colSpan, 100); i++) cell.after(blank())
    for (const below of rows.slice(row + 1, row + rowSpan))
      for (let i = 0; i < Math.min(colSpan, 100); i++) below.insertBefore(blank(), below.children[at] ?? null)
    for (const each of all(cell, 'br')) each.replaceWith(' ')
    for (const each of all(cell, blocks)) each.append(' ')
    for (const each of all(cell, blocks).reverse()) unwrap(each)
  }
}

// ------------------------------------------------------------------ plain text

/** Whether text was written as Markdown, as AI assistants and other editors give it. */
export const looksLikeMarkdown = (text: string) =>
  /^ {0,3}(#{1,6} \S|[-*+] \S|\d{1,9}[.)] \S|> ?\S|```|~~~|\|.+\|[ \t]*$)/m.test(text) ||
  /\*\*\S(.*?\S)?\*\*|\[[^\]\n]+\]\([^)\s]+\)|(^|\s)`[^`\n]+`/.test(text)

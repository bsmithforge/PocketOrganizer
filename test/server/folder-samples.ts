// The real sample folders and this project's docs, with what each should become. See test/folders/samples/.

import { join } from 'node:path'
import type { Kind } from '../../src/shared/types.ts'
import { filesIn, samples } from './folder-tools.ts'

export interface Sample {
  folder: string
  /** The folder inside it that someone would drop, and its name. */
  drop: string
  name: string
  entries: number
  unreadable: number
  /** How many suggested fields its tool agrees with, as measured on 26 December. Fewer means a suggestion got worse. */
  agree: number
  /**
   * Each field, by its key in the suggestion, with the kind that holds what the folder's own tool says it holds, from
   * that tool's documentation. The name also says where the tool takes it from.
   */
  tool: Record<string, Kind | `text from ${'top' | 'heading' | 'file'}`>
}

const docs = [...filesIn('docs').keys()].filter(path => path.endsWith('.md'))

export const samplesTried: Sample[] = [
  {
    // mdBook: no top, and each chapter's first heading is its name.
    ...{ folder: 'plain-rust-book', drop: 'src', name: 'src', entries: 24, unreadable: 0, agree: 2 },
    tool: { name: 'text from heading', text: 'rich_text' },
  },
  {
    // Jekyll: the day and the name come from the file's name when the top doesn't say them, and categories are a list.
    ...{ folder: 'blog-minima', drop: '_posts', name: '_posts', entries: 6, unreadable: 0, agree: 8 },
    tool: {
      ...{ title: 'text from top', text: 'rich_text', date: 'date', layout: 'text', categories: 'tags' },
      ...{ author: 'tags', comments: 'toggle', meta: 'text', modified_date: 'date' },
    },
  },
  {
    // Docusaurus blog: the day comes from the name, and authors and tags are lists.
    ...{ folder: 'blog-docusaurus', drop: 'examples/classic/blog', name: 'blog', entries: 4, unreadable: 0, agree: 6 },
    tool: { title: 'text from top', text: 'rich_text', date: 'date', slug: 'text', authors: 'tags', tags: 'tags' },
  },
  {
    // Docusaurus docs: the title at the top, or else the first heading, and the sidebar is made from the folders.
    ...{
      folder: 'components-docusaurus',
      drop: 'examples/classic',
      name: 'classic',
      entries: 5,
      unreadable: 0,
      agree: 4,
    },
    tool: { title: 'text from top', text: 'rich_text', sidebar_position: 'number', folder: 'choice' },
  },
  {
    // Hugo: taxonomies are lists.
    ...{ folder: 'components-hugo', drop: 'docs/content/en', name: 'en', entries: 3, unreadable: 0, agree: 6 },
    tool: {
      ...{ title: 'text from top', text: 'rich_text', linkTitle: 'text', description: 'text' },
      ...{ categories: 'tags', keywords: 'tags' },
    },
  },
  {
    // Hugo with TOML: dates are moments, and sections are folders.
    ...{
      folder: 'frontmatter-hugo',
      drop: 'create/skeletons/theme/content',
      name: 'content',
      entries: 5,
      unreadable: 0,
      agree: 6,
    },
    tool: {
      ...{ title: 'text from top', text: 'rich_text', date: 'date_time', draft: 'toggle', tags: 'tags' },
      folder: 'choice',
    },
  },
  {
    // Obsidian: a note is named by its file, and a property can link to another note. Its templates can't be read.
    ...{ folder: 'notes-para-vault', drop: '', name: 'para-starter-vault', entries: 17, unreadable: 3, agree: 12 },
    tool: {
      ...{ name: 'text from file', text: 'rich_text', type: 'text', captured: 'date', tags: 'tags', project: 'link' },
      ...{ created: 'date', status: 'text', due: 'date', reviewed: 'date', completed: 'date', folder: 'choice' },
    },
  },
  {
    ...{ folder: 'notes-daily-vault', drop: '', name: 'daily-note-template', entries: 10, unreadable: 1, agree: 4 },
    tool: { name: 'text from file', text: 'rich_text', date: 'date', type: 'text', folder: 'choice' },
  },
  {
    // A Jekyll collection: with no title at the top, Jekyll names each by its file.
    ...{ folder: 'recipes-cookbook', drop: '', name: 'cookbook', entries: 3, unreadable: 0, agree: 11 },
    tool: {
      ...{ name: 'text from file', text: 'rich_text', author: 'text', source: 'text', sourceUrl: 'url', date: 'date' },
      ...{ prep_time: 'number', cooking_time: 'number', servings: 'number', servingsUnit: 'text', tags: 'tags' },
      category: 'text',
    },
  },
  {
    // Hugo and Docsy, one folder for each language.
    ...{ folder: 'multilingual-kubernetes', drop: 'content', name: 'content', entries: 2, unreadable: 0, agree: 14 },
    tool: {
      ...{ title: 'text from top', text: 'rich_text', approvers: 'tags', noedit: 'toggle', layout: 'text' },
      ...{ body_class: 'text', linkTitle: 'text', main_menu: 'toggle', weight: 'number', hide_feedback: 'toggle' },
      ...{ notoc: 'toggle', description: 'text', overview: 'text', content_type: 'text' },
    },
  },
  {
    // Jekyll, with a byte order mark, CRLF, spaces in a name and an empty file. Jekyll takes folders as categories.
    ...{ folder: 'messy-generated', drop: '', name: 'messy', entries: 4, unreadable: 0, agree: 6 },
    tool: {
      title: 'text from top',
      text: 'rich_text',
      date: 'date',
      categories: 'tags',
      tags: 'tags',
      folder: 'choice',
    },
  },
  {
    // This project's docs, as GitHub shows them: the first heading is the name. Each page is an entry, however many
    // there are by now.
    ...{ folder: 'docs', drop: '', name: 'docs', entries: docs.length, unreadable: 0, agree: 3 },
    tool: { name: 'text from heading', text: 'rich_text', folder: 'choice' },
  },
]

/** Every file of a sample, by its path inside the folder someone would drop. */
export const sampleFiles = (each: Sample) =>
  filesIn(each.folder === 'docs' ? 'docs' : join(samples, each.folder, 'files', each.drop))

// What the tests of sends share.

import type { Database } from '../../src/server/data/database.ts'
import type { Entry } from '../../src/shared/entries.ts'
import type { Post, Send } from '../../src/shared/sending.ts'
import type { EntryType } from '../../src/shared/types.ts'
import type { Browser } from './browser.ts'
import { setUp as setUpChannels } from './channels-tools.ts'
import { makeType } from './history-tools.ts'

export const viewerWith = (permissions: string[]) => ({ role: 'viewer', usual: 'view', permissions, types: {} })
export const editorWith = (permissions: string[]) => ({ role: 'editor', usual: 'edit', permissions, types: {} })

const mood = [{ name: 'Happy' }, { name: 'Sad' }, { name: 'Calm' }]

/**
 * A place with English and French, two channels, and these types that send:
 * "Article", with fields of several kinds, linked to "Author", which varies in French and shares
 * its name, and "Mole", which shares nothing.
 */
export async function setUp(db: Database) {
  const world = await setUpChannels(db)
  const { owner, blog, social } = world
  const name = { name: 'Name', kind: 'text', title: true }
  const channels = [{ id: blog.id }, { id: social.id }]
  const author = await makeType(owner, {
    ...{ name: 'Author', plural: 'Authors', languages: true, sending: true, channels },
    fields: [
      name,
      { name: 'Bio', kind: 'text', perLanguage: true },
      { name: 'Pass', kind: 'text', shared: false },
      { name: 'Portrait', kind: 'file', many: false },
      { name: 'Friend', kind: 'link', many: true },
    ],
  })
  const mole = await makeType(owner, {
    ...{ name: 'Mole', plural: 'Moles', private: true, sending: true, channels },
    fields: [{ ...name, shared: false }],
  })
  const article = await makeType(owner, {
    ...{ name: 'Article', plural: 'Articles', languages: true, sending: true, channels },
    fields: [
      name,
      { name: 'Summary', kind: 'long_text' },
      { name: 'Body', kind: 'rich_text' },
      { name: 'Code', kind: 'text', required: true, perLanguage: true },
      { name: 'Mood', kind: 'choice', options: mood },
      { name: 'Note', kind: 'text', shared: false },
      { name: 'Mail', kind: 'email' },
      { name: 'Authors', kind: 'link', many: true },
      { name: 'Photos', kind: 'file', many: true },
      { name: 'Scans', kind: 'file', many: true, shared: false },
      { name: 'Hidden', kind: 'text' },
    ],
  })
  const option = (label: string) =>
    article.fields.find(each => each.name === 'Mood')!.options!.find(each => each.name === label)!.id
  const make = async (values: object, type: EntryType = article) => {
    const { status, json, codes } = await owner.ask('POST', '/entries', { type: type.id, values })
    if (status !== 201) throw new Error(`Not added: ${status} ${codes}`)
    return json as Entry
  }
  const write = async (id: string, values: object, language?: string, who: Browser = owner) => {
    const query = language ? `?language=${language}` : ''
    const { json } = await who.ask('GET', `/entries/${id}${query}`)
    const answer = await who.ask('PATCH', `/entries/${id}${query}`, { marker: json.marker, values })
    if (answer.status !== 200) throw new Error(`Not saved: ${answer.status} ${answer.codes}`)
    return answer.json as Entry
  }
  const marker = async (id: string, language: string, channel: string) =>
    (await world.cell(id, language, channel))?.marker ?? 0
  const url = (id: string, language: string, channel: string) => `/entries/${id}/releases/${language}/${channel}`
  /** Marks a cell as sent, with the marker it has now unless one is given. */
  const sendOf = async (
    who: Browser,
    id: string,
    language: string,
    channel: string,
    body: object = {},
    given?: number,
  ) =>
    who.ask('POST', `${url(id, language, channel)}/sends`, {
      marker: given ?? (await marker(id, language, channel)),
      ...body,
    })
  /** Marks a cell as sent, and says what is wrong if it can't. */
  const mark = async (id: string, language: string, channel: string, body: object = {}, who: Browser = owner) => {
    const { status, json, codes } = await sendOf(who, id, language, channel, body)
    if (status !== 201) throw new Error(`Not sent: ${status} ${codes}`)
    return json as Send
  }
  const sends = async (id: string, language: string, channel: string, who: Browser = owner) =>
    (await who.ask('GET', `${url(id, language, channel)}/sends`)).json.items as Send[]
  const post = async (id: string, language: string, channel: string, who: Browser = owner) =>
    (await who.ask('GET', `${url(id, language, channel)}/post`)).json as Post
  const correct = async (who: Browser, send: Send, body: object, given?: number) =>
    who.ask('PATCH', `/sends/${send.id}`, { marker: given ?? send.marker, ...body })
  const activity = async (action: string) =>
    ((await owner.ask('GET', '/activity?limit=100')).json.items as { action: string; entry?: { id: string } }[]).filter(
      each => each.action === action,
    )
  const retype = async (type: EntryType, change: (fields: EntryType['fields']) => unknown) => {
    const now = (await owner.ask('GET', `/types/${type.id}`)).json as EntryType
    const answer = await owner.ask('PATCH', `/types/${type.id}`, { marker: now.marker, fields: change(now.fields) })
    if (answer.status !== 200) throw new Error(`Not changed: ${answer.status} ${answer.codes}`)
    return answer.json as EntryType
  }
  /** Changes one field of the type as it is now, by its name. */
  const setField = (type: EntryType, label: string, change: object) =>
    retype(type, fields => fields.map(each => (each.name === label ? { ...each, ...change } : each)))
  return {
    ...world,
    author,
    mole,
    article,
    option,
    make,
    write,
    marker,
    url,
    sendOf,
    mark,
    sends,
    post,
    correct,
    activity,
    retype,
    setField,
  }
}
export type World = Awaited<ReturnType<typeof setUp>>

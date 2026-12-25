// A link in a text to an entry someone can't see: they are given only its words, wherever the text goes out, and the
// link goes back where those words still are when they save it.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { Log } from '../../src/shared/log.ts'
import { bringBack, download } from './as-file-tools.ts'
import { onBothEngines } from './engines.ts'
import { edit, history, longAgo, look, make, setUp, version } from './history-tools.ts'
import { editorWith, setUp as setUpSends } from './sends-tools.ts'

const kept = async (db: Database, { id }: { id: string }) =>
  (await db.selectFrom('texts').select('text').where('entry_id', '=', id).executeTakeFirst())?.text
const noteKept = async (db: Database, id: string) =>
  (await db.selectFrom('log').select(['text', 'translations']).where('id', '=', id).executeTakeFirst())!

onBothEngines('a link to what someone cannot see', db => {
  test('is only its words in what they are given, and comes back around them', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const secret = await make(keeper, vault, { name: 'Secret' })
    const ada = await make(ed, goats, { name: 'Ada' })
    const text = `Met [the keeper's secret](entry:${secret.id} "Vault") and [Ada](entry:${ada.id}) today.`
    const entry = await make(keeper, goats, { name: 'Juniper', body: text })
    expect((await look(keeper, entry)).values.body).toBe(text)

    const shown = `Met the keeper's secret and [Ada](entry:${ada.id}) today.`
    const seen = await look(ed, entry)
    expect(seen.values.body).toBe(shown)
    expect(JSON.stringify(seen)).not.toContain(secret.id)

    // Saving it as it was, or changing something else, keeps the text exactly.
    await edit(ed, entry, { body: shown, nick: 'June' })
    expect(await kept(db(), entry)).toBe(text)
    // Changed around its words, the link stays, and so does what it links to.
    const changed = await edit(ed, entry, { body: shown.replace('today', 'yesterday').replace('Met', 'We met') })
    expect(changed.values.body).toBe(`We met the keeper's secret and [Ada](entry:${ada.id}) yesterday.`)
    expect(await kept(db(), entry)).toBe(text.replace('today', 'yesterday').replace('Met', 'We met'))
    const backs = async () => (await keeper.ask('GET', `/entries/${secret.id}/linked-from`)).json.items
    expect(await backs()).toMatchObject([{ id: entry.id, fields: ['Body'] }])

    // Earlier versions give only the words too.
    const versions = await history(ed, entry)
    const old = await version(ed, entry, versions.items.length - 1)
    expect(JSON.stringify([versions, old])).not.toContain(secret.id)
    expect(old.values.body).toBe(shown)

    // Without its words, the link is gone.
    await edit(ed, entry, { body: `We met [Ada](entry:${ada.id}) yesterday.` })
    expect(await kept(db(), entry)).toBe(`We met [Ada](entry:${ada.id}) yesterday.`)
    expect(await backs()).toEqual([])
  })

  test('is only there again when going back to a version that had it', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const secret = await make(keeper, vault, { name: 'Secret' })
    const entry = await make(keeper, goats, { name: 'Juniper', body: 'One secret two.' })
    await longAgo(db(), entry.id)
    await edit(keeper, entry, { body: `One [secret](entry:${secret.id}) two.` })
    const { items } = await history(ed, entry)
    const restored = await ed.ask('POST', `/entries/${entry.id}/history/${items.at(-1)!.id}/restore`, {
      marker: (await look(ed, entry)).marker,
    })
    expect(restored.status).toBe(200)
    expect(await kept(db(), entry)).toBe('One secret two.')
  })

  test('in a note is only its words, also in its translations and what it said before', async () => {
    const world = await setUp(db())
    const { sam, ed, keeper, goats, vault } = world
    expect((await sam.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })).status).toBe(200)
    const secret = await make(keeper, vault, { name: 'Secret' })
    const entry = await make(keeper, goats, { name: 'Juniper' })
    const said = await keeper.ask('POST', `/entries/${entry.id}/log`, {
      text: `Saw [the vault](entry:${secret.id}) at noon`,
      translations: { fr: { text: `Vu [le coffre](entry:${secret.id}) à midi` } },
    })
    expect(said.status).toBe(201)
    const item = said.json.id as string
    const logOf = async () => ((await ed.ask('GET', `/entries/${entry.id}/log`)).json as Log).items[0]!
    const shown = await logOf()
    expect(shown).toMatchObject({ text: 'Saw the vault at noon', links: [] })
    expect(JSON.stringify(shown)).not.toContain(secret.id)

    // A correction keeps the link where its words are, in the note and in its translation.
    const corrected = await ed.ask('PATCH', `/entries/${entry.id}/log/${item}`, {
      marker: shown.marker,
      text: 'Saw the vault at one',
      translations: { fr: { text: 'Vu le coffre à une heure' } },
    })
    expect(corrected.status).toBe(200)
    expect(corrected.json.text).toBe('Saw the vault at one')
    expect(await noteKept(db(), item)).toMatchObject({ text: `Saw [the vault](entry:${secret.id}) at one` })
    expect(JSON.stringify((await noteKept(db(), item)).translations)).toContain(`[le coffre](entry:${secret.id})`)
    const now = await logOf()
    expect(now.earlier[0]).toMatchObject({ text: 'Saw the vault at noon' })
    expect(JSON.stringify(now)).not.toContain(secret.id)

    // A translation can't keep a link that the note let go.
    const again = await ed.ask('PATCH', `/entries/${entry.id}/log/${item}`, {
      marker: now.marker,
      text: 'Saw it at one',
      translations: { fr: { text: 'Vu le coffre à une heure !' } },
    })
    expect(again.status).toBe(200)
    expect(JSON.stringify(await noteKept(db(), item))).not.toContain(secret.id)
  })

  test('in a file is only its words, and comes back with the file', async () => {
    const world = await setUp(db())
    const { ed, keeper, goats, vault } = world
    const secret = await make(keeper, vault, { name: 'Secret' })
    const text = `One [secret](entry:${secret.id}) two.`
    const entry = await make(keeper, goats, { name: 'Juniper', body: text })
    await keeper.ask('POST', `/entries/${entry.id}/log`, { text: `Saw [it](entry:${secret.id})` })
    const file = await download(ed, entry.id)
    expect(file).not.toContain(secret.id)
    expect(file).toContain('One secret two.')
    expect(file).toContain('Saw it')

    expect((await bringBack(ed, entry.id, file.replace('two.', 'three.'))).status).toBe(200)
    expect(await kept(db(), entry)).toBe(`One [secret](entry:${secret.id}) three.`)
    const notes = await db().selectFrom('log').select('text').where('entry_id', '=', entry.id).execute()
    expect(notes).toEqual([{ text: `Saw [it](entry:${secret.id})` }])
  })
})

onBothEngines('a link to what someone cannot see, in what is sent', db => {
  test('is only its words in the text to post and in what went out', async () => {
    const world = await setUpSends(db())
    const { owner, add, make, mole, blog, post, mark, sends } = world
    const ed = await add('Ed', editorWith(['send']))
    const hidden = await make({ name: 'Mole' }, mole)
    const body = `See [the mole](entry:${hidden.id}).`
    const entry = await make({ name: 'Hi', code: 'C', body })
    expect((await post(entry.id, 'en', blog.id)).parts.at(-1)!.text).toBe(body)
    expect((await post(entry.id, 'en', blog.id, ed)).parts.at(-1)!.text).toBe('See the mole.')

    await mark(entry.id, 'en', blog.id, {}, owner)
    const [seen] = await sends(entry.id, 'en', blog.id, ed)
    expect(JSON.stringify(seen)).not.toContain(hidden.id)
    expect(seen!.copy.fields.find(each => each.key === 'body')!.value).toBe('See the mole.')
    const [whole] = await sends(entry.id, 'en', blog.id)
    expect(whole!.copy.fields.find(each => each.key === 'body')!.value).toBe(body)
  })
})

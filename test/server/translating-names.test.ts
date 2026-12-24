// Names and help in other languages: types, fields, options, views and files.

import { expect, test } from 'vitest'
import { startingAccess } from '../../src/shared/access.ts'
import type { FileDetails } from '../../src/shared/files.ts'
import type { EntryType, Option } from '../../src/shared/types.ts'
import type { View } from '../../src/shared/views.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import * as sample from './file-samples.ts'
import { upload } from './file-tools.ts'
import { makeType } from './history-tools.ts'
import { setUp } from './translating-tools.ts'

const { editor } = startingAccess
const name = { name: 'Name', kind: 'text', title: true }

const typeOf = async (world: Awaited<ReturnType<typeof setUp>>, id = world.type.id) =>
  (await world.owner.ask('GET', `/types/${id}`)).json as EntryType

onBothEngines('the names of a type in other languages', db => {
  test('are merged: languages that are not sent stay, and an empty part takes its translation away', async () => {
    const world = await setUp(db())
    const { type } = world
    expect(type.translations).toEqual({})
    const first = await world.retype({
      translations: { fr: { name: 'Document', plural: 'Documents', guidance: 'Écrire' }, de: { name: 'Dok' } },
    })
    expect(first.status).toBe(200)
    expect(first.json.translations).toEqual({
      fr: { name: 'Document', plural: 'Documents', guidance: 'Écrire' },
      de: { name: 'Dok' },
    })
    const second = await world.retype({ translations: { fr: { name: ' Doc ' } } })
    expect(second.json.translations).toEqual({
      fr: { name: 'Doc', plural: 'Documents', guidance: 'Écrire' },
      de: { name: 'Dok' },
    })
    const third = await world.retype({ translations: { fr: { plural: '' }, de: { name: '' } } })
    expect(third.json.translations).toEqual({ fr: { name: 'Doc', guidance: 'Écrire' } })
    expect((await typeOf(world)).translations).toEqual(third.json.translations)
    // A change that says nothing about them leaves them be.
    const quiet = await world.retype({ guidance: 'Write' })
    expect(quiet.json.translations).toEqual(third.json.translations)
  })

  test('are taken when a type is made, and refused for a language that is not there', async () => {
    const { owner } = await setUp(db())
    const made = await makeType(owner, {
      name: 'Song',
      plural: 'Songs',
      fields: [name],
      translations: { fr: { name: 'Chanson' } },
    })
    expect(made.translations).toEqual({ fr: { name: 'Chanson' } })
    const bad = await owner.ask('POST', '/types', {
      ...{ name: 'Z', plural: 'Zs', icon: 'star', color: 'green', private: false, fields: [name] },
      translations: { it: { name: 'Zeta' } },
    })
    expect(bad.codes).toEqual(['invalid_value translations.it'])
    expect(bad.status).toBe(400)
    // A part that does not exist is refused too.
    const odd = await owner.ask('PATCH', `/types/${made.id}`, {
      marker: made.marker,
      translations: { fr: { color: 'x' } },
    })
    expect(odd.status).toBe(400)
  })

  test('are refused for a language that is not there, on the type, a field or an option, and nothing is saved', async () => {
    const world = await setUp(db())
    const choice = await makeType(world.owner, {
      name: 'Pick',
      plural: 'Picks',
      fields: [name, { name: 'Mood', kind: 'choice', options: [{ name: 'Glad' }] }],
    })
    const codes = async (change: object) =>
      (await world.owner.ask('PATCH', `/types/${choice.id}`, { marker: choice.marker, ...change })).codes
    expect(await codes({ translations: { it: { name: 'x' } } })).toEqual(['invalid_value translations.it'])
    const [title, mood] = choice.fields
    expect(await codes({ fields: [title, { ...mood, translations: { it: { name: 'x' } } }] })).toEqual([
      'invalid_value fields.1.translations.it',
    ])
    const options = [{ ...mood!.options![0], translations: { it: { name: 'x' } } }]
    expect(await codes({ fields: [title, { ...mood, options }] })).toEqual([
      'invalid_value fields.1.options.0.translations.it',
    ])
    expect(await typeOf(world, choice.id)).toEqual(choice)
  })

  test('stay when a type is saved back as it was read', async () => {
    const world = await setUp(db())
    const { type } = world
    const [title, ...others] = type.fields
    const sent = [{ ...title, translations: { fr: { name: 'Nom', help: 'Court' } } }, ...others]
    const first = await world.retype({ fields: sent, translations: { fr: { name: 'Doc' } } })
    expect(first.status).toBe(200)
    expect(first.json.fields[0].translations).toEqual({ fr: { name: 'Nom', help: 'Court' } })
    // Fields without any have no part for it in the answer.
    expect(first.json.fields[1]).not.toHaveProperty('translations')
    const read = await typeOf(world)
    const again = await world.retype({ fields: read.fields, translations: read.translations })
    expect(again.status).toBe(200)
    expect(again.json.fields).toEqual(read.fields)
    expect(again.json.translations).toEqual({ fr: { name: 'Doc' } })
    // Fields sent without them keep them, and an empty part takes one away.
    const bare = await world.retype({ fields: read.fields.map(({ translations: _, ...each }) => each) })
    expect(bare.json.fields[0].translations).toEqual({ fr: { name: 'Nom', help: 'Court' } })
    const less = await world.retype({ fields: [{ ...read.fields[0], translations: { fr: { help: '' } } }, ...others] })
    expect(less.json.fields[0].translations).toEqual({ fr: { name: 'Nom' } })
  })

  test('of an option stay when it is hidden and brought back, and are gone when it was removed for good', async () => {
    const world = await setUp(db())
    const made = await makeType(world.owner, {
      name: 'Pick',
      plural: 'Picks',
      languages: true,
      fields: [name, { name: 'Mood', kind: 'choice', options: [{ name: 'Glad' }, { name: 'Sad' }] }],
    })
    const [title, mood] = made.fields
    const [glad, sad] = mood!.options! as [Option, Option]
    const change = async (options: object[]) => {
      const now = await typeOf(world, made.id)
      const answer = await world.owner.ask('PATCH', `/types/${made.id}`, {
        marker: now.marker,
        fields: [title, { ...now.fields[1], options }],
      })
      expect(answer.status).toBe(200)
      return answer.json.fields[1].options as { id: string; name: string; hidden: boolean; translations?: object }[]
    }
    const words = { fr: { name: 'Content' } }
    expect((await change([{ ...glad, translations: words }, sad]))[0]).toMatchObject({ translations: words })
    await world.owner.ask('POST', '/entries', { type: made.id, values: { name: 'One', mood: glad!.id } })
    // Used by an entry, so it is only hidden. The other one is gone, with what it said.
    const hidden = await change([sad])
    expect(hidden.map(each => [each.name, each.hidden])).toEqual([
      ['Sad', false],
      ['Glad', true],
    ])
    expect(hidden[1]).toMatchObject({ id: glad!.id, translations: words })
    const back = await change([{ name: 'Glad', hidden: false }, sad])
    expect(back[0]).toMatchObject({ id: glad!.id, hidden: false, translations: words })
    expect(back[1]).not.toHaveProperty('translations')
    // Sent with more, the new words are added to the old.
    const more = await change([{ ...back[0], translations: { fr: { name: 'Heureux' }, de: { name: 'Froh' } } }, sad])
    expect(more[0]!.translations).toEqual({ fr: { name: 'Heureux' }, de: { name: 'Froh' } })
    const gone = await change([{ ...more[0], hidden: false }])
    expect(gone.map(each => each.name)).toEqual(['Glad'])
    const fresh = await change([...gone, { name: 'Sad' }])
    expect(fresh[1]).not.toHaveProperty('translations')
  })

  test('of a field stay when it is hidden and shown again, and when its kind is converted', async () => {
    const world = await setUp(db())
    const { owner, type, make, read } = world
    const code = type.fields[1]!
    const words = { fr: { name: 'Numéro', help: 'Aide' } }
    const set = await world.retype({
      fields: type.fields.map(each => (each.id === code.id ? { ...each, translations: words } : each)),
    })
    expect(set.json.fields[1].translations).toEqual(words)
    const entry = await make({ name: 'One', code: 'A1' })

    const hide = async (hidden: boolean) => {
      const now = await typeOf(world)
      const answer = await world.retype({
        fields: now.fields.map(each => (each.id === code.id ? { ...each, hidden } : each)),
      })
      expect(answer.status).toBe(200)
      return answer.json.fields[1]
    }
    expect(await hide(true)).toMatchObject({ hidden: true, translations: words })
    expect(await hide(false)).toMatchObject({ hidden: false, translations: words })

    const now = await typeOf(world)
    const converted = await owner.ask('POST', `/types/${type.id}/fields/${code.id}/convert`, {
      kind: 'long_text',
      marker: now.marker,
      apply: true,
    })
    expect(converted.status).toBe(200)
    const after = await typeOf(world)
    expect(after.fields[1]).toMatchObject({ kind: 'long_text', translations: words })
    expect((await read(entry.id)).values.code).toBe('A1')
  })
})

onBothEngines('the names of a view in other languages', db => {
  test('are merged, refused for a language that is not there, and kept when it is changed otherwise', async () => {
    const { owner, type } = await setUp(db())
    const made = await owner.ask('POST', '/views', {
      type: type.id,
      name: 'Big',
      translations: { fr: { name: 'Gros' } },
    })
    expect(made.status).toBe(201)
    expect((made.json as View).translations).toEqual({ fr: { name: 'Gros' } })
    const change = (marker: number, body: object) => owner.ask('PATCH', `/views/${made.json.id}`, { marker, ...body })
    const more = await change(1, { translations: { de: { name: 'Groß' } } })
    expect(more.json.translations).toEqual({ fr: { name: 'Gros' }, de: { name: 'Groß' } })
    const other = await change(2, { name: 'Large', shared: true })
    expect(other.json).toMatchObject({ name: 'Large', translations: { fr: { name: 'Gros' }, de: { name: 'Groß' } } })
    const less = await change(3, { translations: { fr: { name: '' } } })
    expect(less.json.translations).toEqual({ de: { name: 'Groß' } })
    expect((await change(4, { translations: { it: { name: 'x' } } })).codes).toEqual(['invalid_value translations.it'])
    const bad = await owner.ask('POST', '/views', { type: type.id, name: 'x', translations: { it: { name: 'x' } } })
    expect(bad.codes).toEqual(['invalid_value translations.it'])
    const listed = (await owner.ask('GET', '/views')).json.items as View[]
    expect(listed.find(each => each.id === made.json.id)!.translations).toEqual({ de: { name: 'Groß' } })
  })

  test('cannot be changed in the view of someone else, shared or not', async () => {
    const { owner, type, add } = await setUp(db())
    const jo = await add('Jo', editor)
    const al = await add('Al', editor)
    const shared = (await jo.ask('POST', '/views', { type: type.id, name: 'Ours', shared: true })).json as View
    const own = (await jo.ask('POST', '/views', { type: type.id, name: 'Mine' })).json as View
    const translations = { fr: { name: 'Autre' } }
    const change = (who: Pick<Browser, 'ask'>, view: View) =>
      who.ask('PATCH', `/views/${view.id}`, { marker: 1, translations })
    expect((await change(al, shared)).codes).toEqual(['not_allowed'])
    // Someone else's own view is not there for them.
    expect((await change(al, own)).status).toBe(404)
    expect((await change(owner, own)).status).toBe(404)
    for (const view of [shared, own]) {
      const seen = ((await jo.ask('GET', '/views')).json.items as View[]).find(each => each.id === view.id)
      expect(seen!.translations).toEqual({})
    }
    expect((await change(jo, own)).json.translations).toEqual(translations)
  })
})

onBothEngines('the name of a file in other languages', db => {
  const read = async (who: Browser, id: string) => (await who.ask('GET', `/files/${id}`)).json as FileDetails

  test('keeps the ending of the file, and is merged', async () => {
    const world = await setUp(db())
    const { owner } = world
    const file = await upload(world, owner, 'beach.jpg', sample.jpeg())
    expect(file.translations).toEqual({})
    const ask = (body: object) => owner.ask('PATCH', `/files/${file.id}`, body)
    const first = await ask({ translations: { fr: { name: 'Plage', description: 'Une plage' } } })
    expect(first.status).toBe(200)
    expect(first.json.translations).toEqual({ fr: { name: 'Plage.jpg', description: 'Une plage' } })
    expect(first.json).toMatchObject({ name: 'beach.jpg', description: '' })
    // One that has the ending already is left as it is.
    expect((await ask({ translations: { de: { name: 'Strand.jpg' } } })).json.translations).toEqual({
      fr: { name: 'Plage.jpg', description: 'Une plage' },
      de: { name: 'Strand.jpg' },
    })
    const less = await ask({ translations: { fr: { description: '' }, de: { name: '' } } })
    expect(less.json.translations).toEqual({ fr: { name: 'Plage.jpg' } })
    expect((await read(owner, file.id)).translations).toEqual({ fr: { name: 'Plage.jpg' } })
    // Changing only the name leaves the translations.
    const renamed = await ask({ name: 'sea' })
    expect(renamed.json).toMatchObject({ name: 'sea.jpg', translations: { fr: { name: 'Plage.jpg' } } })
  })

  test('is made safe like the name is, and refused for a language that is not there, and nothing is saved', async () => {
    const world = await setUp(db())
    const { owner } = world
    const file = await upload(world, owner, 'beach.jpg', sample.jpeg())
    const ask = (translations: object) => owner.ask('PATCH', `/files/${file.id}`, { translations })
    // The ending of the file is added, so a name cannot make it into a program.
    const same = await owner.ask('PATCH', `/files/${file.id}`, { name: 'run.exe' })
    expect(same.json.name).toBe('run.exe.jpg')
    expect((await ask({ fr: { name: 'run.exe' } })).json.translations).toEqual({ fr: { name: 'run.exe.jpg' } })
    expect((await ask({ fr: { name: 'a/b\\c.svg' } })).json.translations.fr.name).toBe('c.svg.jpg')

    expect((await ask({ it: { name: 'Spiaggia' } })).codes).toEqual(['invalid_value translations.it'])
    expect((await ask({ de: { name: 'x'.repeat(300) } })).status).toBe(400)
    expect((await ask({ de: { color: 'x' } })).status).toBe(400)
    expect((await read(owner, file.id)).translations).toEqual({ fr: { name: 'c.svg.jpg' } })
  })
})

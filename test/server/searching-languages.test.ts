// Search through every language: what it finds, how it says where, and what it leaves alone.

import { expect, test } from 'vitest'
import { refreshCopies } from '../../src/server/data/copies.ts'
import { writeInstall } from '../../src/server/data/install.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { onBothEngines } from './engines.ts'
import { setUpDocs as setUp } from './lists-in-languages-tools.ts'

const ids = (found: { id: string }[]) => found.map(each => each.id).sort()

onBothEngines('search in other languages', db => {
  test('names the language of words that only another language has', async () => {
    const { found, write, banana, cherry, apple } = await setUp(db())
    await write(banana.id, 'fr', { note: 'note banane lanterne' })
    const [one, ...more] = await found('lanterne')
    expect(more).toEqual([])
    expect(one).toMatchObject({ id: banana.id, title: 'Banana', found: { field: 'Note', language: 'fr' } })
    expect(one!.found!.text).toContain('lanterne')
    // A word that is in a French title is quoted from it.
    const [title] = await found('pomme')
    expect(title).toMatchObject({ id: apple.id, title: 'Apple' })
    expect(title!.found).toMatchObject({ language: 'fr' })
    // Words of the first language don't name one.
    const [english] = await found('banana note')
    expect(english).toMatchObject({ id: banana.id })
    expect(english!.found).toMatchObject({ field: 'Note' })
    expect(english!.found).not.toHaveProperty('language')
    // Nothing is found where nothing is written.
    expect(await found('lanterne cherry')).toEqual([])
    expect(cherry.id).toBeDefined()
  })

  test('says German for German and French for French in one search', async () => {
    const { found, write, banana, cherry } = await setUp(db())
    await write(banana.id, 'fr', { note: 'xyzzy francais' })
    await write(cherry.id, 'de', { note: 'xyzzy deutsch' })
    const results = await found('xyzzy')
    expect(ids(results)).toEqual([banana.id, cherry.id].sort())
    const by = (id: string) => results.find(each => each.id === id)!.found
    expect(by(banana.id)).toMatchObject({ field: 'Note', language: 'fr' })
    expect(by(cherry.id)).toMatchObject({ field: 'Note', language: 'de' })
    expect(by(banana.id)!.text).toContain('francais')
    expect(by(cherry.id)!.text).toContain('deutsch')
  })

  test('finds entries by the canonical name of an option', async () => {
    const { found, apple, banana, cherry } = await setUp(db())
    expect(ids(await found('happy'))).toEqual([apple.id, banana.id].sort())
    expect(ids(await found('happy banana'))).toEqual([banana.id])
    expect(ids(await found('happy cherry'))).toEqual([])
    expect(cherry.id).toBeDefined()
  })

  test('finds an entry by an option that it has in any language that is shown, not in one that was taken away', async () => {
    const { owner, found, write, apple, banana, cherry, sad } = await setUp(db())
    // Apple is Happy in English and Sad in French. Cherry is only Sad in German.
    await write(cherry.id, 'de', { mood: sad.id })
    expect(ids(await found('sad'))).toEqual([apple.id, cherry.id].sort())
    expect(ids(await found('sad apple'))).toEqual([apple.id])
    expect(banana.id).toBeDefined()
    expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })).status).toBe(200)
    expect(ids(await found('sad'))).toEqual([apple.id])
  })

  test('finds a translation of a note', async () => {
    const { owner, found, apple, cherry } = await setUp(db())
    const made = await owner.ask('POST', `/entries/${cherry.id}/log`, {
      text: 'a plain note',
      translations: { fr: { text: 'un carnet secret' }, de: { text: 'ein geheimes heft' } },
    })
    expect(made.status).toBe(201)
    for (const [word, language] of [
      ['carnet', 'fr'],
      ['heft', 'de'],
      ['plain', undefined],
    ] as const) {
      const results = await found(word)
      expect(ids(results), word).toEqual([cherry.id])
      expect(results[0]!.found?.text, word).toContain(word)
      expect(results[0]!.found?.language, word).toBe(language)
    }
    expect(await found('carnet apple')).toEqual([])
    // A note on a value that runs says it beside the value.
    expect(apple.id).toBeDefined()
  })

  test('does not look in hidden fields or in languages that were taken away', async () => {
    const { owner, found, write, cherry, doc, retype, key } = await setUp(db())
    await write(cherry.id, 'fr', { secret: 'cachemot' })
    await write(cherry.id, 'de', { note: 'gutenmorgen' })
    expect(ids(await found('cachemot'))).toEqual([cherry.id])
    expect((await found('gutenmorgen'))[0]!.found).toMatchObject({ language: 'de' })
    const now = (await owner.ask('GET', `/types/${doc.id}`)).json as EntryType
    await retype(doc, {
      fields: now.fields.map(each => (each.id === key(doc, 'Secret').id ? { ...each, hidden: true } : each)),
    })
    expect(await found('cachemot')).toEqual([])
    // The hidden field is not quoted either, when other words are in the entry.
    await write(cherry.id, 'fr', { note: 'cachemot visible' })
    expect((await found('cachemot'))[0]!.found).toMatchObject({ field: 'Note', language: 'fr' })
    expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr'], language: 'en' })).status).toBe(200)
    expect(await found('gutenmorgen')).toEqual([])
    expect(ids(await found('cachemot'))).toEqual([cherry.id])
    // Put back, the German words are found again.
    expect((await owner.ask('PUT', '/languages', { languages: ['en', 'fr', 'de'], language: 'en' })).status).toBe(200)
    expect(ids(await found('gutenmorgen'))).toEqual([cherry.id])
  })

  test('does not look in the French of a field that stopped varying', async () => {
    const { owner, found, write, banana, doc, retype, key } = await setUp(db())
    await write(banana.id, 'fr', { code: 'zorglub' })
    expect((await found('zorglub'))[0]!.found).toMatchObject({ field: 'Code', language: 'fr' })
    const now = (await owner.ask('GET', `/types/${doc.id}`)).json as EntryType
    await retype(doc, {
      fields: now.fields.map(each => (each.id === key(doc, 'Code').id ? { ...each, perLanguage: false } : each)),
    })
    expect(await found('zorglub')).toEqual([])
  })

  test('finds a note translated before the search copies were made again', async () => {
    const { owner, found, cherry } = await setUp(db())
    const made = await owner.ask('POST', `/entries/${cherry.id}/log`, {
      text: 'a plain note',
      translations: { fr: { text: 'un carnet secret' } },
    })
    expect(made.status).toBe(201)
    expect(ids(await found('carnet'))).toEqual([cherry.id])
    // The way notes were copied before: without the translations.
    await db().updateTable('log').set({ words: 'a plain note' }).execute()
    expect(await found('carnet')).toEqual([])
    expect(ids(await found('plain'))).toEqual([cherry.id])
    await writeInstall(db(), 'copies', 2)
    await refreshCopies(db())
    expect(ids(await found('carnet'))).toEqual([cherry.id])
    expect(ids(await found('plain'))).toEqual([cherry.id])
  })
})

// Where the files of a folder go when it is written back: always inside it, never two in one place, and a folder
// with another name kept apart from the one brought before.

import { expect, test } from 'vitest'
import { folderOut } from '../../src/server/actions/collection-out.ts'
import { collectionFiles, collectionsOf } from '../../src/server/data/collections.ts'
import { listTypes } from '../../src/server/data/types.ts'
import type { FolderShape } from '../../src/server/markdown/folder.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { onBothEngines } from './engines.ts'
import { broughtIn, text } from './folder-again-tools.ts'
import { dropped, zipOf } from './folder-tools.ts'

onBothEngines('a folder written back', db => {
  async function vault() {
    const it = await broughtIn(db(), 'notes-para-vault')
    const [collection] = await collectionsOf(db(), it.person.brand.id, it.type.id)
    const shape = collection!.shape as FolderShape
    const type = (await it.owner.ask('GET', `/types/${it.type.id}`)).json as EntryType
    const folder = type.fields.find(each => each.key === shape.folder)!
    const title = type.fields.find(each => each.title)!
    /** Gives the Folder these options, by the names they had. */
    const name = async (names: Record<string, string>, added: string[] = []) => {
      const now = (await it.owner.ask('GET', `/types/${type.id}`)).json as EntryType
      const fields = now.fields.map(each =>
        each.id === folder.id
          ? {
              ...each,
              options: [
                ...each.options!.map(one => ({ ...one, name: names[one.name] ?? one.name })),
                ...added.map(one => ({ name: one })),
              ],
            }
          : each,
      )
      const changed = await it.owner.ask('PATCH', `/types/${type.id}`, { marker: now.marker, fields })
      expect([changed.status, changed.codes]).toEqual([200, []])
    }
    const add = async (called: string, inFolder: string) => {
      const added = await it.owner.ask('POST', '/entries', {
        type: type.id,
        values: { [title.key]: called, [folder.key]: inFolder },
      })
      expect([added.status, added.codes]).toEqual([201, []])
    }
    return { ...it, collection: collection!, folder, name, add }
  }

  test('never goes outside the folder, whatever a Folder of a new entry is called', async () => {
    const it = await vault()
    await it.name({}, ['../../x'])
    await it.add('Escaped', '../../x')
    await expect(it.written()).rejects.toThrow('"../../x" can\'t be the name of a folder inside the folder.')
  })

  test('never goes outside the folder, whatever the Folder an entry moves to is called', async () => {
    const it = await vault()
    await it.name({}, ['../../../../etc/cron.d'])
    await it.change(await it.entry('Career'), { [it.folder.key]: '../../../../etc/cron.d' })
    await expect(it.written()).rejects.toThrow('"../../../../etc/cron.d" can\'t be the name of a folder')
  })

  test('is only written for the type it was brought into', async () => {
    const it = await vault()
    const other = await it.owner.ask('POST', '/types', {
      ...{ name: 'Other', plural: 'Others', icon: 'star', color: 'blue', private: false },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const [, stored] = await listTypes(db(), it.person.brand.id)
    expect(stored?.id).toBe(other.json.id)
    const written = async () => {
      for await (const _ of folderOut(db(), it.person, stored!, it.collection));
    }
    await expect(written()).rejects.toThrow('There is nothing at this address.')
  })

  test('gives two files that would have one name, also with other capitals, names of their own', async () => {
    const it = await vault()
    const inbox = '00 Inbox'
    await it.change(await it.entry('Idea - learn basic woodworking'), { name: 'Ideas' })
    await it.add('Ideas', inbox)
    await it.add('home', '02 Areas')
    const out = await it.written()
    // A new note in a notes app is named by its file, so it holds nothing more.
    const ideas = [out.get(`${inbox}/Ideas.md`), out.get(`${inbox}/Ideas-2.md`)]
    expect(ideas.sort()).toEqual(['', expect.stringContaining('learn basic woodworking')])
    // One that stays where it was keeps its name.
    expect(out.get('02 Areas/Home.md')).toBe(text(it.files.get('02 Areas/Home.md')))
    expect(out.get('02 Areas/home-2.md')).toBe('')
    const names = [...out.keys()].map(each => each.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
  })

  test('with another name is another folder, and the one brought before stays as it was', async () => {
    const it = await vault()
    const brand = it.person.brand.id
    const before = await collectionFiles(db(), brand, it.collection.id)
    const other = await dropped(it.place, it.owner, await zipOf(it.files, 'Another vault'), it.type.id)
    const done = await it.owner.ask('POST', `/imports/${other.id}`, { marker: other.marker })
    expect(done.status).toBe(200)
    const collections = await collectionsOf(db(), brand, it.type.id)
    expect(collections.map(each => each.name)).toEqual([it.collection.name, 'Another vault'])
    expect(await collectionFiles(db(), brand, it.collection.id)).toEqual(before)
    expect((await collectionFiles(db(), brand, collections[1]!.id)).length).toBe(before.length)
  })
})

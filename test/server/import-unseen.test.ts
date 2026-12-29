// What an import never tells of: an entry that is hidden from whoever brings something in gives the same answer as one
// that isn't there. And what someone may no longer do stops an import that is already coming in.

import { expect, test } from 'vitest'
import { startingAccess } from '../../src/shared/access.ts'
import type { ImportCard, ImportPreview } from '../../src/shared/imports.ts'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import { dropped, zipOf as folderOf } from './folder-tools.ts'
import { edit, look, make, setUp, type World } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'

const titled = async (who: Browser, type: { id: string }, title: string) =>
  (await who.ask('GET', `/entries?type=${type.id}`)).json.items.find((each: { title: string }) => each.title === title)

/** A card without what says when it was looked at. */
const said = ({ path, is, changes, linked, mistakes, notices }: ImportCard) => ({
  ...{ path, is, changes, mistakes, notices },
  linked: linked?.map(each => [each.id, each.title]),
})
const allSaid = ({ place, counts, cards, types, notices }: ImportPreview) => ({
  ...{ place, counts, types, notices, cards: cards.map(said) },
})

onBothEngines('a folder that someone else brought before', db => {
  const note = (name: string, nick: string, more: string, body: string) =>
    `---\nname: ${name}\nnick: ${nick}\n${more}---\n\n${body}\n`

  /** Two goats that look the same to Ed, of which one links to a box that only Sam and the keeper can see. */
  async function start() {
    const world = await setUp(db())
    const { sam, goats, vault } = world
    const box = await make(sam, vault, { name: 'Box' })
    await make(sam, goats, { name: 'Old' })
    const bring = async (who: Browser, nick: string, more = 'home:\n', body = 'Hello') => {
      const files = ['Pip', 'Pop'].map(name => [`${name.toLowerCase()}.md`, note(name, nick, more, body)] as const)
      return dropped(world, who, await folderOf(new Map(files), 'goats'), goats.id)
    }
    await brought(sam, await bring(sam, 'A'))
    const [pip, pop] = [await titled(sam, goats, 'Pip'), await titled(sam, goats, 'Pop')]
    return { ...world, box, bring, pip, pop }
  }
  const clashes = (shown: { cards: ImportCard[] }) =>
    shown.cards.map(({ path, changes }) => [path, changes?.map(each => [each.part, each.was, Boolean(each.clash)])])

  test('never clashes over a link that is hidden, in a text, a field or a field of the entry’s own', async () => {
    const { sam, ed, box, bring, pip, pop } = await start()
    const own = (value: string[]) => ({ extra: [{ name: 'Den', kind: 'link', value }] })
    await edit(sam, pip, { body: `Hello [there](entry:${box.id})`, home: box.id }, own([box.id]))
    await edit(sam, pop, { body: 'Hello there' }, own([]))
    await brought(sam, await bring(sam, 'B'))
    expect((await look(ed, pip)).values).toEqual({ ...(await look(ed, pop)).values, name: 'Pip' })

    const shown = await bring(ed, 'B', 'home: goat/old\nden: goat/old\n', 'Hello there, goat')
    const same = [
      ['value:body', 'Hello there', false],
      ['value:home', undefined, false],
      ['extra:den', expect.anything(), false],
    ]
    expect(shown.counts).toMatchObject({ clashes: 0, changed: 2 })
    expect(clashes(shown)).toEqual([
      ['goats/pip.md', expect.arrayContaining(same)],
      ['goats/pop.md', expect.arrayContaining(same)],
    ])
    // Someone who can see the box is told what they always were: nobody changed it since.
    expect((await bring(sam, 'B', 'home: goat/old\n', 'Hello there, goat')).counts).toMatchObject({ clashes: 0 })
    // And the link that Ed doesn't know of stays, around its words.
    await brought(ed, await bring(ed, 'C', 'home:\n', 'Hello there, goat'))
    expect((await look(sam, pip)).values).toMatchObject({
      nick: 'C',
      body: `Hello [there](entry:${box.id}), goat`,
      home: [box.id],
    })
  })

  test('still clashes over what both sides changed', async () => {
    const { sam, ed, box, bring, pip } = await start()
    await edit(sam, pip, { body: `Hello [there](entry:${box.id}), and more` })
    expect(clashes(await bring(ed, 'A', 'home:\n', 'Hello goat'))[0]).toEqual([
      'goats/pip.md',
      [['value:body', 'Hello there, and more', true]],
    ])
  })
})

onBothEngines('an import by someone who can’t see everything', db => {
  test('says the same of the place whether or not it has entries that are hidden', async () => {
    const world = await setUp(db())
    const { sam, ed, boss, vault } = world
    const files = await unzipped(await exported(ed))
    files.set('settings.md', files.get('settings.md')!.replace(/^time_zone: .*$/m, 'time_zone: Asia/Tokyo'))
    files.set('content/goat/pip.md', '---\nname: Pip\n---\n')
    const zip = await zipOf(files)
    const both = async () => [allSaid(await sent(world, ed, zip)), allSaid(await sent(world, boss, zip))]
    const before = await both()
    expect((await sent(world, sam, zip)).place.timeZone).toBe('Asia/Tokyo')
    await make(sam, vault, { name: 'Box' })
    expect(await both()).toEqual(before)
    expect((await sent(world, sam, zip)).place.timeZone).toBeUndefined()
  })

  /** A zip of another place, with an entry of this type and a picture that it shows. */
  const given = { entry: '0190aaaa-0000-7000-8000-000000000001', file: '0190aaaa-0000-7000-8000-000000000002' }
  async function zipWith(world: World, type: string) {
    const files = await unzipped(await exported(world.keeper))
    const old = await titled(world.sam, world.goats, 'Old')
    const all = new Map([...files].filter(([path]) => /^(settings\.md|types\/)/.test(path)))
    const at = `../../files/${given.file}/a.txt`
    const photo = type === 'goat' ? `photos: [${at}]\n` : `picture: [${at}]\n`
    all.set(
      `content/${type}/crate.md`,
      `---\ntype: ${type}\nid: ${given.entry}\nkey: crate\nname: Crate\n${photo}---\n`,
    )
    all.set(`files/${given.file}/a.txt`, 'hello')
    if (type === 'goat')
      all.set(
        'content/goat/old.md',
        `---\ntype: goat\nid: ${old.id}\nkey: old\nname: Old\nfriends: [crate.md]\n${photo}---\n`,
      )
    return zipOf(all)
  }

  test('shows the same IDs each time, whether or not something hidden came from the same zip', async () => {
    const world = await setUp(db())
    const { sam, ed, keeper, goats, vault } = world
    await make(sam, goats, { name: 'Old' })
    const { marker, fields } = (await sam.ask('GET', `/types/${vault.id}`)).json
    const picture = { name: 'Picture', kind: 'file', many: true }
    expect((await sam.ask('PATCH', `/types/${vault.id}`, { marker, fields: [...fields, picture] })).status).toBe(200)

    const zip = await zipWith(world, 'goat')
    const see = async () => allSaid(await sent(world, ed, zip))
    const before = await see()
    const [change, photo] = before.cards.find(each => each.path.endsWith('old.md'))!.changes!
    expect(before.cards.find(each => each.path.endsWith('old.md'))!.linked).toEqual([
      [(change!.becomes as string[])[0], 'Crate'],
    ])
    expect(await see()).toEqual(before)
    // The keeper brings the same entry and the same picture in, where Ed can't see them.
    const theirs = await sent(world, keeper, await zipWith(world, 'vault'))
    expect(await brought(keeper, theirs)).toMatchObject({ added: 1 })
    expect(await see()).toEqual(before)

    // Ed's come in with just those IDs, and are found when the same zip comes in again.
    const done = await brought(ed, await sent(world, ed, zip))
    expect(done).toMatchObject({ added: 1, changed: 1 })
    const old = await titled(ed, goats, 'Old')
    expect((await look(ed, old)).values).toMatchObject({ friends: change!.becomes, photos: photo!.becomes })
    const again = await sent(world, ed, zip)
    expect([again.counts, again.files]).toEqual([
      { added: 0, changed: 0, clashes: 0, same: 2, missing: 0, unreadable: 0 },
      0,
    ])
  })

  test('gives an entry of a new type the same ID each time one zip is looked at, and finds it again', async () => {
    const world = await setUp(db())
    const { sam, boss, goats } = world
    await make(sam, goats, { name: 'Old' })
    const given = await unzipped(await zipWith(world, 'vault'))
    const files = new Map(
      [...given]
        .filter(([path]) => path !== 'types/goat.md')
        .map(([path, text]) => [path.replace('vault', 'shed'), text.replace('type: vault', 'type: shed')]),
    )
    const more =
      'fields:\n  on: { name: On, kind: link, many: true, to: [shed] }\n  picture: { name: Picture, kind: file, many: true }\n'
    files.set('types/shed.md', files.get('types/shed.md')!.replace(/^fields:\n/m, more))
    files.set('content/shed/lid.md', '---\ntype: shed\nname: Lid\non: [crate.md]\n---\n')
    const zip = await zipOf(files)
    const shown = await sent(world, boss, zip)
    const lid = (cards: ImportCard[]) => cards.find(each => each.path.endsWith('lid.md'))!.values
    expect(shown.counts).toMatchObject({ added: 2, unreadable: 0 })
    const looked = (await boss.ask('POST', `/imports/${shown.id}/choices`, {})).json as ImportPreview
    expect(lid(looked.cards)).toEqual(lid(shown.cards))
    await brought(boss, looked)
    expect((await sent(world, boss, zip)).counts).toMatchObject({ added: 0, changed: 0, same: 2 })
  })
})

onBothEngines('an import while its files arrive', db => {
  /** Runs this once the first file of an import is taken in, after everything was looked at. */
  function meanwhile(world: World, work: () => Promise<void>) {
    const { files } = world.tools
    const take = files.take.bind(files)
    let isFirst = true
    files.take = async (...given) => {
      if (isFirst) await work()
      isFirst = false
      return take(...given)
    }
    return () => {
      files.take = take
    }
  }

  async function start() {
    const world = await setUp(db())
    const { sam, keeper, goats } = world
    const picture = await upload(world, sam, 'a.txt', 'hello')
    await make(sam, goats, { name: 'Pip', photos: [picture.id] })
    const files = await unzipped(await exported(sam))
    // A file that isn't here, so that it is taken in.
    const other = '0190aaaa-0000-7000-8000-000000000002'
    const all = new Map(
      [...files].map(
        ([path, text]) => [path, text].map(each => each.replaceAll(picture.id, other)) as [string, string],
      ),
    )
    all.set('content/vault/box.md', '---\nname: Box\n---\n')
    const pip = all.get('content/goat/pip.md')!
    all.delete('content/goat/pip.md')
    all.set('content/goat/pop.md', pip.replace(/^id: .*\n/m, '').replace('key: pip', 'key: pop'))
    all.delete('.pocketorganizer/export.json')
    const shown = await sent(world, keeper, await zipOf(all))
    expect(shown.counts).toMatchObject({ unreadable: 0 })
    const bring = () => keeper.ask('POST', `/imports/${shown.id}`, { marker: shown.marker })
    const has = async () =>
      (await db().selectFrom('entries').innerJoin('types', 'types.id', 'type_id').select('types.key').execute())
        .map(each => each.key)
        .sort()
    return { ...world, bring, has }
  }

  test('brings nothing in once someone may no longer change a type that something comes into', async () => {
    const world = await start()
    const { sam, keeper, bring, has } = world
    const before = await has()
    const stop = meanwhile(world, async () => {
      const { marker } = (await sam.ask('GET', `/members/${keeper.id}`)).json
      const access = { ...startingAccess.editor, types: {} }
      expect((await sam.ask('PATCH', `/members/${keeper.id}`, { marker, access })).status).toBe(200)
    })
    const { status, codes, text } = await bring()
    stop()
    expect([status, codes]).toEqual([409, ['changed']])
    expect(text).not.toMatch(/vault/i)
    expect(await has()).toEqual(before)
  })

  test('brings nothing in for someone who was removed from the place', async () => {
    const world = await start()
    const { sam, keeper, bring, has } = world
    const before = await has()
    const stop = meanwhile(world, async () => {
      expect((await sam.ask('DELETE', `/members/${keeper.id}`)).status).toBeLessThan(300)
    })
    const { status } = await bring()
    stop()
    expect(status).toBe(404)
    expect(await has()).toEqual(before)
  })
})

// The cards of a preview, looked at later: each entry that is here is shown as it is then, and only to someone who may
// still see it. One they can't see any more is as one that isn't there.

import { expect, test } from 'vitest'
import { startingAccess } from '../../src/shared/access.ts'
import type { ImportCard } from '../../src/shared/imports.ts'
import { onBothEngines } from './engines.ts'
import { edit, make, setUp, type World } from './history-tools.ts'
import { exported, sent, unzipped, zipOf } from './import-tools.ts'

const changedSince = {
  is: 'unreadable',
  mistakes: [{ code: 'changed', message: 'This changed since it was looked at. Look at what it would do again.' }],
}

async function setAccess(world: World, who: { id: string }, types: Record<string, string>) {
  const found = (await world.sam.ask('GET', `/members/${who.id}`)).json
  const access = { ...startingAccess.editor, types }
  expect((await world.sam.ask('PATCH', `/members/${who.id}`, { marker: found.marker, access })).status).toBe(200)
}

const cardsOf = async (who: World['keeper'], id: string): Promise<{ cards: ImportCard[]; text: string }> => {
  const { status, json } = await who.ask('GET', `/imports/${id}/cards?after=0`)
  expect(status).toBe(200)
  return { cards: json.cards, text: JSON.stringify(json) }
}

onBothEngines('the cards of a preview', db => {
  test('no longer name what a change links to once someone may not see it', async () => {
    const world = await setUp(db())
    const { keeper, goats, vault } = world
    const pip = await make(keeper, goats, { name: 'Pip' })
    const box = await make(keeper, vault, { name: 'Box' })
    const files = await unzipped(await exported(keeper))
    const path = 'content/goat/pip.md'
    files.set(path, files.get(path)!.replace(/^(name: .*)$/m, '$1\nfriends: [vault/box]'))
    files.delete('content/vault/box.md')
    const preview = await sent(world, keeper, await zipOf(files))
    const card = (cards: ImportCard[]) => cards.find(each => each.path === path)!
    expect(card(preview.cards)).toMatchObject({ is: 'changed', entry: pip.id, linked: [{ id: box.id, title: 'Box' }] })

    await setAccess(world, keeper, {})
    const { cards, text } = await cardsOf(keeper, preview.id)
    expect(card(cards)).toMatchObject({ is: 'changed', entry: pip.id })
    expect(card(cards).linked).toBeUndefined()
    expect(text).not.toContain('Box')
  })

  test('show each entry as it is now, and none that someone may no longer see', async () => {
    const world = await setUp(db())
    const { sam, keeper, goats, vault } = world
    const pip = await make(keeper, goats, { name: 'Pip' })
    const box = await make(keeper, vault, { name: 'Box' })
    const lid = await make(keeper, vault, { name: 'Lid' })
    const files = await unzipped(await exported(keeper))
    files.set('content/vault/box.md', files.get('content/vault/box.md')!.replace('name: Box', 'name: Boxy'))
    files.delete('content/vault/lid.md')
    const preview = await sent(world, keeper, await zipOf(files))
    const at = (cards: ImportCard[], path: string) => cards.find(each => each.path === path)
    expect(at(preview.cards, 'content/vault/box.md')).toMatchObject({ is: 'changed', entry: box.id, title: 'Box' })
    expect(at(preview.cards, 'content/vault/lid.md')).toMatchObject({ is: 'missing', entry: lid.id, title: 'Lid' })

    // Keeper may no longer see vaults, and then the box is called something else, which lists show.
    await setAccess(world, keeper, {})
    await edit(sam, box, { name: 'Crate' })
    await edit(sam, pip, { name: 'Pipsqueak' })
    expect((await keeper.ask('GET', `/entries/${box.id}`)).status).toBe(404)
    const { cards, text } = await cardsOf(keeper, preview.id)
    for (const each of [box.id, lid.id, 'Crate', 'Boxy', '"Box"', 'Lid']) expect(text).not.toContain(each)
    expect(at(cards, 'content/vault/box.md')).toEqual({
      path: 'content/vault/box.md',
      type: 'vault',
      title: 'content/vault/box.md',
      ...changedSince,
    })
    expect(at(cards, 'content/vault/lid.md')).toBeUndefined()
    // The one they still see is called as it is now, above its card as it is now.
    expect(at(cards, 'content/goat/pip.md')).toMatchObject({ is: 'same', entry: pip.id, title: 'Pipsqueak' })
    expect(at(cards, 'content/goat/pip.md')?.card).toBeDefined()
  })

  test('show none that went to the trash to someone who may only look at its type', async () => {
    const world = await setUp(db())
    const { ed, keeper, vault } = world
    await setAccess(world, ed, { [vault.id]: 'view' })
    const box = await make(keeper, vault, { name: 'Box' })
    const preview = await sent(world, ed, await exported(keeper))
    const path = 'content/vault/box.md'
    expect(preview.cards.find(each => each.path === path)).toMatchObject({ entry: box.id, title: 'Box' })

    expect((await keeper.ask('DELETE', `/entries/${box.id}`)).status).toBe(204)
    const { cards, text } = await cardsOf(ed, preview.id)
    expect(text).not.toContain(box.id)
    expect(text).not.toContain('"Box"')
    expect(cards.find(each => each.path === path)).toEqual({ path, type: 'vault', title: path, ...changedSince })
  })
})

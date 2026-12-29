// Undo after an import never takes back what someone else did or came to rely on meanwhile.

import { expect, test } from 'vitest'
import type { Browser } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { edit, look, makeType, setUp } from './history-tools.ts'
import { brought, exported, sent, unzipped, zipOf } from './import-tools.ts'

const settingsWith = async (who: Browser, change: (text: string) => string) =>
  zipOf(new Map([['settings.md', change((await unzipped(await exported(who))).get('settings.md')!)]]))
const undo = async (who: Browser, id: string) => (await who.ask('POST', `/imports/${id}/undo`)).status

onBothEngines('undoing an import', db => {
  test('leaves a language that a type is first written in by now', async () => {
    const world = await setUp(db())
    const { sam, boss } = world
    const zip = await settingsWith(sam, text => text.replace(/^languages: .*$/m, 'languages: [en, fr]'))
    const preview = await sent(world, sam, zip)
    await brought(sam, preview)
    await makeType(boss, {
      ...{ name: 'Poem', plural: 'Poems', language: 'fr' },
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    expect(await undo(sam, preview.id)).toBe(409)
    expect((await sam.ask('GET', '/languages')).json.languages).toEqual(['en', 'fr'])
  })

  test('leaves a channel that was renamed, or that a type goes to by now', async () => {
    const world = await setUp(db())
    const { sam, boss, goats } = world
    const zip = await settingsWith(sam, text =>
      text.replace(/\n---\n/, '\nchannels:\n  - { name: Radio, formatted: true }\n---\n'),
    )
    const bring = async () => {
      const preview = await sent(world, sam, zip)
      await brought(sam, preview)
      return { id: preview.id, radio: (await sam.ask('GET', '/channels')).json.items[0] }
    }
    const first = await bring()
    const { marker } = (await boss.ask('GET', `/types/${goats.id}`)).json
    const using = { marker, sending: true, channels: [{ id: first.radio.id }] }
    expect((await boss.ask('PATCH', `/types/${goats.id}`, using)).status).toBe(200)
    expect(await undo(sam, first.id)).toBe(409)
    const type = (await boss.ask('GET', `/types/${goats.id}`)).json
    expect(type.channels.map((each: { id: string }) => each.id)).toEqual([first.radio.id])

    // Without the type, Undo takes it back, unless someone gave it another name.
    expect((await boss.ask('PATCH', `/types/${goats.id}`, { marker: type.marker, channels: [] })).status).toBe(200)
    expect(await undo(sam, first.id)).toBe(204)
    const second = await bring()
    const renamed = { marker: second.radio.marker, name: 'Radio West' }
    expect((await boss.ask('PATCH', `/channels/${second.radio.id}`, renamed)).status).toBe(200)
    expect(await undo(sam, second.id)).toBe(409)
  })

  test('leaves what someone writes as soon as it is in', async () => {
    const world = await setUp(db())
    const { sam, ed, goats, tools } = world
    const files = await unzipped(await exported(sam))
    files.delete('.pocketorganizer/export.json')
    files.set('content/goat/juniper.md', '---\nname: Juniper\n---\n')
    const preview = await sent(world, sam, await zipOf(files))
    const juniper = async () =>
      (await ed.ask('GET', `/entries?type=${goats.id}`)).json.items.find(
        (each: { title: string }) => each.title === 'Juniper',
      )
    // The zip is let go of right after everything is saved, and before the answer.
    const { content } = tools.held.get(preview.id)!
    const drop = content.drop.bind(content)
    content.drop = async () => {
      await edit(ed, await juniper(), { nick: 'What Ed wrote' })
      return drop()
    }
    await brought(sam, preview)
    expect(await undo(sam, preview.id)).toBe(409)
    expect((await look(ed, await juniper())).values).toMatchObject({ nick: 'What Ed wrote' })
  })
})

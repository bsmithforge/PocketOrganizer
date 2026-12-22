import { expect, test } from 'vitest'
import { changeChannel, setUp } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { setUp as sends, viewerWith } from './sends-tools.ts'

onBothEngines('planning together', db => {
  test('a language keeps every hold and text, and a stale cell stops the whole plan', async () => {
    const { owner, blog, social, make, gridOf, plan, cell } = await setUp(db())
    const { id } = await make()
    await plan(owner, id, 'fr', social.id, { hold: true, text: 'Salut' })
    const path = `/entries/${id}/releases`
    const first = { language: 'fr', channel: blog.id, marker: 0 }
    const second = { language: 'fr', channel: social.id, marker: 1 }
    const planned = '2027-04-05'
    const reply = await owner.ask('PATCH', path, { planned, cells: [first, second] })
    expect(reply.status).toBe(200)
    expect(reply.json).toEqual(await gridOf(owner, id))
    expect(await cell(id, 'fr', social.id)).toMatchObject({
      planned: { day: planned },
      marker: 2,
      hold: true,
      text: 'Salut',
    })
    expect(await cell(id, 'fr', blog.id)).toMatchObject({ planned: { day: planned }, marker: 1 })
    expect(await cell(id, 'en', blog.id)).toBeUndefined()
    const stale = await owner.ask('PATCH', path, { planned: null, cells: [{ ...first, marker: 1 }, second] })
    expect(stale.codes).toEqual(['changed'])
    expect(await gridOf(owner, id)).toEqual(reply.json)
    const both = await owner.ask('PATCH', path, {
      planned,
      cells: [
        { ...first, marker: 1 },
        { ...first, language: 'en' },
      ],
    })
    expect(both.status).toBe(200)
    expect(await cell(id, 'en', blog.id)).toMatchObject({ planned: { day: planned }, marker: 1 })
    expect(await cell(id, 'fr', blog.id)).toMatchObject({ planned: { day: planned }, marker: 2 })
  })

  test('only shown, eligible cells can be planned, once each', async () => {
    const { owner, blog, social, make, gridOf, plan, add } = await setUp(db())
    const { id } = await make()
    await plan(owner, id, 'fr', social.id, { going: false })
    await changeChannel(owner, blog.id, { languages: ['en'] })
    const path = `/entries/${id}/releases`
    const first = { language: 'en', channel: blog.id, marker: 0 }
    const planned = '2027-04-05'
    const before = await gridOf(owner, id)
    for (const other of [
      first,
      { ...first, anything: true },
      { ...first, language: 'fr' },
      { ...first, channel: 'missing' },
      { language: 'fr', channel: social.id, marker: 1 },
    ]) {
      const result = await owner.ask('PATCH', path, { planned, cells: [first, other] })
      expect(result.status).toBeGreaterThanOrEqual(400)
    }
    const viewer = await add('Rae', viewerWith([]))
    expect((await viewer.ask('PATCH', path, { planned, cells: [first] })).status).toBe(403)
    expect(await gridOf(owner, id)).toEqual(before)
  })
})

onBothEngines('recording a copy', db => {
  test('a shared edit after copying asks for another copy, even with the same cell marker', async () => {
    const { owner, blog, make, write, post, sendOf, sends: recorded } = await sends(db())
    const { id } = await make({ name: 'Before' })
    const before = await post(id, 'en', blog.id)
    await write(id, { name: 'After' })
    const result = await sendOf(owner, id, 'en', blog.id, { copied: before.version, anyway: true })
    expect(result.codes).toEqual(['changed copied'])
    expect(await recorded(id, 'en', blog.id)).toEqual([])
    const after = await post(id, 'en', blog.id)
    await write(id, { note: 'Only for us' })
    const sent = await sendOf(owner, id, 'en', blog.id, { copied: after.version, anyway: true })
    expect(sent.status).toBe(201)
    expect(sent.json.copy.fields[0].value).toBe('After')
  })
})

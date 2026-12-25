// Sends: marking a cell as sent, what is copied, and correcting and removing a send.

import { expect, test } from 'vitest'
import { changeChannel, changeType, makeChannel } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { makeType } from './history-tools.ts'
import { editorWith, setUp, viewerWith } from './sends-tools.ts'

const blind = { role: 'viewer', usual: 'none', permissions: ['send'], types: {} }
const fieldOf = (copy: { fields: { key: string }[] }, key: string) =>
  copy.fields.find(each => each.key === key) as never as {
    name: string
    value: unknown
    options?: { name: string }[]
  }

onBothEngines('the Shared setting', db => {
  test('is on for new fields of a type that sends, apart from email and phone, and off for other types', async () => {
    const { owner, article, blog } = await setUp(db())
    const shared = (type: { fields: { name: string; shared: boolean }[] }) =>
      Object.fromEntries(type.fields.map(each => [each.name, each.shared]))
    expect(shared(article)).toMatchObject({ Name: true, Summary: true, Mail: false, Note: false })
    const plain = await makeType(owner, {
      name: 'Plain',
      plural: 'Plains',
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Mail', kind: 'email' },
        { name: 'Tel', kind: 'phone' },
      ],
    })
    expect(shared(plain)).toEqual({ Name: false, Mail: false, Tel: false })
    const phone = await makeType(owner, {
      name: 'Phones',
      plural: 'Phones',
      sending: true,
      channels: [{ id: blog.id }],
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Tel', kind: 'phone' },
        { name: 'Age', kind: 'number' },
      ],
    })
    expect(shared(phone)).toEqual({ Name: true, Tel: false, Age: true })
  })

  test('keeps what was sent, and an existing field keeps its setting when it is left out', async () => {
    const { owner, article, setField, retype } = await setUp(db())
    const kept = await makeType(owner, {
      name: 'Kept',
      plural: 'Kepts',
      sending: true,
      fields: [
        { name: 'Name', kind: 'text', title: true, shared: false },
        { name: 'Mail', kind: 'email', shared: true },
      ],
    })
    expect(kept.fields.map(each => each.shared)).toEqual([false, true])
    const after = await setField(article, 'Summary', { shared: false })
    expect(after.fields.find(each => each.name === 'Summary')!.shared).toBe(false)
    // Saving again with "shared" left out changes nothing.
    const again = await retype(after, fields => fields.map(({ shared: _, ...each }) => each))
    expect(again.fields.map(each => [each.name, each.shared])).toEqual(
      after.fields.map(each => [each.name, each.shared]),
    )
    expect(again.fields.find(each => each.name === 'Mail')!.shared).toBe(false)
    const mail = await setField(again, 'Mail', { shared: true })
    expect(mail.fields.find(each => each.name === 'Mail')!.shared).toBe(true)
  })
})

onBothEngines('marking a cell as sent', db => {
  test('takes the permission to send and at least View of the type', async () => {
    const world = await setUp(db())
    const { article, make, blog, sendOf, add } = world
    const entry = await make({ name: 'Hi', code: 'C' })
    const viewer = await add('Vi', viewerWith(['send']))
    const editor = await add('Ed', editorWith([]))
    const nobody = await add('No', blind)
    expect((await sendOf(editor, entry.id, 'en', blog.id)).codes).toEqual(['not_allowed'])
    expect((await sendOf(editor, entry.id, 'en', blog.id)).status).toBe(403)
    expect((await sendOf(nobody, entry.id, 'en', blog.id)).status).toBe(404)
    const done = await sendOf(viewer, entry.id, 'en', blog.id)
    expect(done.status).toBe(201)
    expect(done.json).toMatchObject({ language: 'en', channel: blog.id, added: { by: { name: 'Vi' } } })
    void article
  })

  test('is not found for a type without Sending, a removed or unknown channel', async () => {
    const world = await setUp(db())
    const { owner, make, blog, social, sendOf, mark } = world
    const plain = await makeType(owner, {
      name: 'Plain',
      plural: 'Plains',
      fields: [{ name: 'N', kind: 'text', title: true }],
    })
    const other = await make({ n: 'x' }, plain)
    expect((await sendOf(owner, other.id, 'en', blog.id, {}, 0)).codes).toEqual(['not_found'])
    const entry = await make({ name: 'Hi', code: 'C' })
    expect((await sendOf(owner, entry.id, 'en', 'nothing', {}, 0)).codes).toEqual(['not_found'])
    await mark(entry.id, 'en', social.id)
    await changeChannel(owner, social.id, { removed: true })
    expect((await sendOf(owner, entry.id, 'en', social.id)).codes).toEqual(['not_found'])
  })

  test('is refused for a language that is not a row, or that the channel does not take', async () => {
    const world = await setUp(db())
    const { owner, make, blog, sendOf, article } = world
    const entry = await make({ name: 'Hi', code: 'C' })
    const none = await sendOf(owner, entry.id, 'xx', blog.id, {}, 0)
    expect([none.status, none.codes]).toEqual([400, ['invalid_value language']])
    const single = await makeType(owner, {
      name: 'One',
      plural: 'Ones',
      sending: true,
      channels: [{ id: blog.id }],
      fields: [{ name: 'N', kind: 'text', title: true }],
    })
    const one = await make({ n: 'x' }, single)
    // A language of the place that this type isn't written in is refused as a wrong language.
    expect((await sendOf(owner, one.id, 'fr', blog.id, {}, 0)).status).toBe(400)
    const french = await makeChannel(owner, { name: 'Lettre', languages: ['fr'] })
    await changeType(owner, article.id, { channels: [{ id: blog.id }, { id: french.id, since: null }] })
    const refused = await sendOf(owner, entry.id, 'en', french.id, {}, 0)
    expect([refused.status, refused.codes]).toEqual([400, ['invalid_value language']])
    expect((await sendOf(owner, entry.id, 'fr', french.id, { anyway: true })).status).toBe(201)
  })

  test('takes the marker of the cell, 0 for an untouched one', async () => {
    const { owner, make, blog, sendOf, plan, mark, cell } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const stale = await sendOf(owner, entry.id, 'en', blog.id, {}, 5)
    expect([stale.status, stale.codes]).toEqual([409, ['changed']])
    expect((await sendOf(owner, entry.id, 'en', blog.id, {}, 0)).status).toBe(201)
    // Recording it changed the cell, so the old marker is now old.
    const marker = (await cell(entry.id, 'en', blog.id))!.marker
    expect(marker).toBeGreaterThan(0)
    expect((await sendOf(owner, entry.id, 'en', blog.id, {}, 0)).codes).toEqual(['changed'])
    await plan(owner, entry.id, 'en', blog.id, { hold: true })
    expect((await sendOf(owner, entry.id, 'en', blog.id, {}, marker)).codes).toEqual(['changed'])
    expect((await mark(entry.id, 'en', blog.id)).id).toBeTruthy()
  })

  test('says which required fields are empty, and records it anyway when told to', async () => {
    const { owner, make, blog, sendOf, sends, write } = await setUp(db())
    const entry = await make({ name: 'Hi' })
    await write(entry.id, { code: '' }, 'fr')
    const refused = await sendOf(owner, entry.id, 'en', blog.id)
    expect([refused.status, refused.codes]).toEqual([400, ['required values.code']])
    expect(await sends(entry.id, 'en', blog.id)).toEqual([])
    // Only that language: French has its own Code.
    const fr = await sendOf(owner, entry.id, 'fr', blog.id)
    expect(fr.codes.sort()).toEqual(['required values.code', 'required values.name'])
    const done = await sendOf(owner, entry.id, 'en', blog.id, { anyway: true })
    expect(done.status).toBe(201)
    expect(done.json.missing).toEqual([{ id: expect.any(String), name: 'Code' }])
    expect((await sends(entry.id, 'en', blog.id))[0]!.missing).toHaveLength(1)
    // Field names are part of the interface, so they stay canonical in every content language.
    await write(entry.id, { code: 'C' })
    expect((await sendOf(owner, entry.id, 'en', blog.id)).json.missing).toEqual([])
  })

  test('has one problem for each required field that is empty', async () => {
    const { owner, article, make, blog, sendOf, setField } = await setUp(db())
    await setField(article, 'Summary', { required: true })
    const entry = await make({ name: 'Hi' })
    const refused = await sendOf(owner, entry.id, 'en', blog.id)
    expect(refused.codes.sort()).toEqual(['required values.code', 'required values.summary'])
    const done = await sendOf(owner, entry.id, 'en', blog.id, { anyway: true })
    expect(done.json.missing.map((each: { name: string }) => each.name).sort()).toEqual(['Code', 'Summary'])
    const fr = await sendOf(owner, entry.id, 'fr', blog.id, { anyway: true })
    expect(fr.json.missing.map((each: { name: string }) => each.name).sort()).toEqual(['Code', 'Name', 'Summary'])
  })
})

onBothEngines('the copy of a send', db => {
  test('has the shared fields that have something, named canonically and with the options used', async () => {
    const { make, write, blog, mark, option, setField, article } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C', note: 'secret', mail: 'a@b.co', mood: option('Happy') })
    await write(entry.id, { name: 'Salut', code: 'CF', summary: 'Court' }, 'fr')
    const en = (await mark(entry.id, 'en', blog.id)).copy
    expect(en.fields.map(each => each.key)).toEqual(['name', 'code', 'mood'])
    expect(fieldOf(en, 'mood')).toMatchObject({ name: 'Mood', value: option('Happy'), options: [{ name: 'Happy' }] })
    const fr = (await mark(entry.id, 'fr', blog.id)).copy
    expect(fr.fields.map(each => each.key)).toEqual(['name', 'summary', 'code', 'mood'])
    expect(fieldOf(fr, 'summary')).toMatchObject({ name: 'Summary', value: 'Court' })
    expect(fieldOf(fr, 'mood')).toMatchObject({
      name: 'Mood',
      options: [{ name: 'Happy' }],
      value: option('Happy'),
    })
    expect(fieldOf(fr, 'mood').options).toHaveLength(1)
    // A field that is no longer shared, or hidden, goes nowhere.
    await setField(article, 'Code', { shared: false })
    await setField(article, 'Summary', { hidden: true })
    expect((await mark(entry.id, 'fr', blog.id)).copy.fields.map(each => each.key)).toEqual(['name', 'mood'])
  })

  test('has the text of the channel when the cell has one', async () => {
    const { owner, make, blog, social, mark, plan } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await plan(owner, entry.id, 'en', blog.id, { text: 'Read this' })
    expect((await mark(entry.id, 'en', blog.id)).copy.text).toBe('Read this')
    expect(await mark(entry.id, 'en', social.id)).not.toHaveProperty('copy.text')
  })

  test('has linked entries with their title and shared fields, in the same language, without their links', async () => {
    const { make, write, author, blog, mark } = await setUp(db())
    const friend = await make({ name: 'Friend' }, author)
    const ann = await make({ name: 'Ann', bio: 'Writes', pass: 'hunter2', friend: [friend.id] }, author)
    await write(ann.id, { name: 'Anne', bio: 'Écrit' }, 'fr')
    const entry = await make({ name: 'Hi', code: 'C', authors: [ann.id] })
    await write(entry.id, { name: 'Salut', code: 'CF' }, 'fr')
    const en = (await mark(entry.id, 'en', blog.id)).copy
    expect(en.linked).toEqual([
      {
        id: ann.id,
        type: author.id,
        title: 'Ann',
        fields: [expect.objectContaining({ key: 'bio', name: 'Bio', value: 'Writes' })],
      },
    ])
    const fr = (await mark(entry.id, 'fr', blog.id)).copy
    expect(fr.linked).toMatchObject([{ id: ann.id, title: 'Anne', fields: [{ key: 'bio', value: 'Écrit' }] }])
    // Neither the secret field nor the author's own links are in it.
    for (const copy of [en, fr]) expect(copy.linked[0]!.fields.map(each => each.key)).toEqual(['bio'])
  })

  test('leaves out the title of a linked entry when its title is not shared', async () => {
    const { owner, make, setField, author, blog, mark } = await setUp(db())
    const ann = await make({ name: 'Ann', bio: 'Writes' }, author)
    await setField(author, 'Name', { shared: false })
    const entry = await make({ name: 'Hi', code: 'C', authors: [ann.id] })
    const { linked } = (await mark(entry.id, 'en', blog.id)).copy
    expect(linked[0]).not.toHaveProperty('title')
    expect(linked[0]).toMatchObject({ id: ann.id, fields: [{ key: 'bio' }] })
    void owner
  })

  test('has only the ID of a linked entry whose type shares nothing', async () => {
    const { make, mole, blog, mark } = await setUp(db())
    const dark = await make({ name: 'Mo' }, mole)
    const entry = await make({ name: 'Hi', code: 'C', authors: [dark.id] })
    expect((await mark(entry.id, 'en', blog.id)).copy.linked).toEqual([{ id: dark.id, fields: [] }])
  })

  test('has the type of a linked entry only for those who can see that type', async () => {
    const world = await setUp(db())
    const { owner, make, blog, mark, sends, add } = world
    const vault = await makeType(owner, {
      name: 'Vault',
      plural: 'Vaults',
      private: true,
      fields: [{ name: 'Name', kind: 'text', title: true, shared: true }],
    })
    const stored = await make({ name: 'Gold' }, vault)
    const entry = await make({ name: 'Hi', code: 'C', authors: [stored.id] })
    const viewer = await add('Vi', viewerWith([]))
    const sent = await mark(entry.id, 'en', blog.id)
    expect(sent.copy.linked).toEqual([{ id: stored.id, type: vault.id, title: 'Gold', fields: [] }])
    expect((await sends(entry.id, 'en', blog.id, viewer))[0]!.copy.linked[0]).toEqual({
      id: stored.id,
      title: 'Gold',
      fields: [],
    })
    expect((await sends(entry.id, 'en', blog.id))[0]!.copy.linked[0]).toHaveProperty('type', vault.id)
  })
})

onBothEngines('the plan of a cell and its sends', db => {
  test('is cleared by marking sent, and comes back when the last send is removed', async () => {
    const { owner, make, blog, plan, mark, cell } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await plan(owner, entry.id, 'en', blog.id, { planned: '2026-12-24T09:00:00+01:00' })
    const sent = await mark(entry.id, 'en', blog.id)
    expect(await cell(entry.id, 'en', blog.id)).toMatchObject({ going: true, planned: null })
    const back = await owner.ask('DELETE', `/sends/${sent.id}`)
    expect(back.status).toBe(200)
    expect(back.json).toMatchObject({
      language: 'en',
      channel: blog.id,
      planned: { day: '2026-12-24', at: '2026-12-24T08:00:00.000Z' },
    })
    expect(await cell(entry.id, 'en', blog.id)).toMatchObject({ planned: { day: '2026-12-24' } })
    expect(await cell(entry.id, 'en', blog.id)).not.toHaveProperty('sent')
  })

  test('does not come back when something was planned since', async () => {
    const { owner, make, blog, plan, mark, cell } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await plan(owner, entry.id, 'en', blog.id, { planned: '2026-12-24' })
    const sent = await mark(entry.id, 'en', blog.id)
    await plan(owner, entry.id, 'en', blog.id, { planned: '2026-12-30' })
    const back = await owner.ask('DELETE', `/sends/${sent.id}`)
    expect(back.json.planned).toEqual({ day: '2026-12-30' })
    expect((await cell(entry.id, 'en', blog.id))!.planned).toEqual({ day: '2026-12-30' })
  })

  test('does not come back when the send was not the last one', async () => {
    const { owner, make, blog, plan, mark, cell, sends } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await plan(owner, entry.id, 'en', blog.id, { planned: '2026-12-24' })
    const first = await mark(entry.id, 'en', blog.id)
    await mark(entry.id, 'en', blog.id)
    expect((await owner.ask('DELETE', `/sends/${first.id}`)).json.planned).toBeNull()
    expect((await cell(entry.id, 'en', blog.id))!.planned).toBeNull()
    expect(await sends(entry.id, 'en', blog.id)).toHaveLength(1)
  })

  test('does not plan a cell that is not going again, and gives the cell back', async () => {
    const { owner, make, blog, plan, mark } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    await plan(owner, entry.id, 'en', blog.id, { planned: '2026-12-24' })
    const sent = await mark(entry.id, 'en', blog.id)
    await plan(owner, entry.id, 'en', blog.id, { going: false })
    const back = (await owner.ask('DELETE', `/sends/${sent.id}`)).json
    expect(back).toMatchObject({ going: false, planned: null, language: 'en', channel: blog.id })
  })
})

onBothEngines('what a cell says about its sends', db => {
  test('counts the sends, and the last is the latest "at"', async () => {
    const { owner, make, blog, mark, gridOf } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    expect((await gridOf(owner, entry.id)).releases).toEqual([])
    await mark(entry.id, 'en', blog.id, { at: '2026-12-10T10:00:00Z' })
    await mark(entry.id, 'en', blog.id, { at: '2026-12-12T10:00:00Z' })
    await mark(entry.id, 'en', blog.id, { at: '2026-12-11T10:00:00Z' })
    const [cell] = (await gridOf(owner, entry.id)).releases
    expect(cell!.sent).toEqual({ times: 3, last: '2026-12-12T10:00:00.000Z', changed: false })
  })

  test('says changed once a shared field of that language changes, and not for others', async () => {
    const { owner, make, write, blog, social, mark, cell, article, setField, plan, option } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C', note: 'a', mood: option('Happy') })
    await mark(entry.id, 'en', blog.id)
    await write(entry.id, { name: 'Salut', code: 'CF' }, 'fr')
    await mark(entry.id, 'fr', blog.id)
    const changed = async (language = 'en', channel = blog.id) =>
      (await cell(entry.id, language, channel))!.sent!.changed
    expect(await changed()).toBe(false)
    // Not shared.
    await write(entry.id, { note: 'b', mail: 'a@b.co' })
    expect(await changed()).toBe(false)
    // French varies, English doesn't move.
    await write(entry.id, { code: 'CF2' }, 'fr')
    expect(await changed('fr')).toBe(true)
    expect(await changed('en')).toBe(false)
    // Shared.
    await write(entry.id, { name: 'Hello' })
    expect(await changed()).toBe(true)
    await mark(entry.id, 'en', blog.id)
    expect(await changed()).toBe(false)
    // The channel's own text, and only for its cell.
    await plan(owner, entry.id, 'en', blog.id, { text: 'Look' })
    expect(await changed()).toBe(true)
    await mark(entry.id, 'en', blog.id)
    await mark(entry.id, 'en', social.id)
    await plan(owner, entry.id, 'en', blog.id, { text: null })
    expect(await changed('en', blog.id)).toBe(true)
    expect(await changed('en', social.id)).toBe(false)
    await mark(entry.id, 'en', blog.id)
    // A field that stops being shared changes what would go out.
    await setField(article, 'Code', { shared: false })
    expect(await changed()).toBe(true)
  })

  test('does not change when a linked entry is renamed', async () => {
    const { make, write, author, blog, mark, cell } = await setUp(db())
    const ann = await make({ name: 'Ann', bio: 'Writes' }, author)
    const entry = await make({ name: 'Hi', code: 'C', authors: [ann.id] })
    await mark(entry.id, 'en', blog.id)
    await write(ann.id, { name: 'Anna', bio: 'Writes more' })
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(false)
    // A change to the link itself is a change of the entry.
    await write(entry.id, { authors: [] })
    expect((await cell(entry.id, 'en', blog.id))!.sent!.changed).toBe(true)
  })

  test('shows an old send exactly as it went out after the entry and its author changed', async () => {
    const { make, write, author, blog, mark, sends } = await setUp(db())
    const ann = await make({ name: 'Ann', bio: 'Writes' }, author)
    const entry = await make({ name: 'Hi', code: 'C', authors: [ann.id] })
    const sent = await mark(entry.id, 'en', blog.id)
    await write(entry.id, { name: 'Other' })
    await write(ann.id, { name: 'Anna', bio: 'x' })
    expect((await sends(entry.id, 'en', blog.id))[0]).toEqual(sent)
  })
})

onBothEngines('the time, link and note of a send', db => {
  test('takes a moment in the past, and refuses more than 5 minutes ahead and nonsense', async () => {
    const { owner, make, blog, sendOf } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const past = await sendOf(owner, entry.id, 'en', blog.id, { at: '2026-12-01T09:00:00+01:00' })
    expect([past.status, past.json.at]).toEqual([201, '2026-12-01T08:00:00.000Z'])
    const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
    const far = await sendOf(owner, entry.id, 'en', blog.id, { at: ahead(10) })
    expect([far.status, far.codes]).toEqual([400, ['invalid_value at']])
    expect((await sendOf(owner, entry.id, 'en', blog.id, { at: ahead(3) })).status).toBe(201)
    for (const at of ['soon', '2026-13-45', '', '2026-12-01'])
      expect([at, (await sendOf(owner, entry.id, 'en', blog.id, { at })).status]).toEqual([at, 400])
    expect((await sendOf(owner, entry.id, 'en', blog.id, { at: 5 })).status).toBe(400)
  })

  test('takes a link that is a web address, and null clears it', async () => {
    const { owner, make, blog, sendOf, mark, correct } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const bad = await sendOf(owner, entry.id, 'en', blog.id, { link: 'not a link' })
    expect([bad.status, bad.codes]).toEqual([400, ['invalid_value link']])
    expect((await sendOf(owner, entry.id, 'en', blog.id, { link: 'ftp://example.com/x' })).status).toBe(400)
    const sent = await mark(entry.id, 'en', blog.id, { link: 'https://example.com/post', note: 'Live' })
    expect(sent).toMatchObject({ link: 'https://example.com/post', note: 'Live' })
    expect((await correct(owner, sent, { link: 'nonsense' })).codes).toEqual(['invalid_value link'])
    const cleared = await correct(owner, sent, { link: null })
    expect(cleared.status).toBe(200)
    expect(cleared.json).toMatchObject({ link: null, note: 'Live' })
  })
})

onBothEngines('correcting and removing a send', db => {
  test('changes when, link and note with its own marker, and says who and when', async () => {
    const world = await setUp(db())
    const { owner, make, blog, mark, correct, sends, add } = world
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = await mark(entry.id, 'en', blog.id)
    expect(sent.marker).toBe(1)
    const ed = await add('Ed', editorWith(['send']))
    const done = await correct(ed, sent, { at: '2026-12-02T10:00:00Z', note: 'Late', link: 'https://example.com' })
    expect(done.status).toBe(200)
    expect(done.json).toMatchObject({
      at: '2026-12-02T10:00:00.000Z',
      note: 'Late',
      link: 'https://example.com',
      marker: 2,
      changed: { by: { name: 'Ed' } },
      added: { by: { name: 'Sam' } },
    })
    expect(Date.parse(done.json.changed.at)).toBeGreaterThanOrEqual(Date.parse(sent.changed.at))
    // The copy stays as it was. Anything left out stays as it is.
    expect(done.json.copy).toEqual(sent.copy)
    const stale = await correct(owner, sent, { note: 'Old' })
    expect([stale.status, stale.codes]).toEqual([409, ['changed']])
    expect((await correct(owner, done.json, { note: 'New' })).json).toMatchObject({
      note: 'New',
      link: 'https://example.com',
    })
    expect((await correct(owner, done.json, { at: '2099-01-01T00:00:00Z' }, 3)).codes).toEqual(['invalid_value at'])
    expect((await correct(owner, done.json, { colour: 'red' }, 3)).status).toBe(400)
    expect((await sends(entry.id, 'en', blog.id))[0]!.note).toBe('New')
  })

  test('lists the sends newest first by "at"', async () => {
    const { make, blog, mark, sends, correct, owner } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const early = await mark(entry.id, 'en', blog.id, { at: '2026-12-01T10:00:00Z' })
    const late = await mark(entry.id, 'en', blog.id, { at: '2026-12-10T10:00:00Z' })
    const middle = await mark(entry.id, 'en', blog.id, { at: '2026-12-05T10:00:00Z' })
    expect((await sends(entry.id, 'en', blog.id)).map(each => each.id)).toEqual([late.id, middle.id, early.id])
    await correct(owner, early, { at: '2026-12-15T10:00:00Z' })
    expect((await sends(entry.id, 'en', blog.id)).map(each => each.id)).toEqual([early.id, late.id, middle.id])
    expect(await sends(entry.id, 'fr', blog.id)).toEqual([])
  })

  test('is for those who can send; those who can only look can read', async () => {
    const world = await setUp(db())
    const { owner, make, blog, mark, correct, sends, post, sendOf, add } = world
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = await mark(entry.id, 'en', blog.id)
    const looker = await add('Look', viewerWith([]))
    const editor = await add('Ed', editorWith([]))
    for (const who of [looker, editor]) {
      expect(await sends(entry.id, 'en', blog.id, who)).toEqual([sent])
      expect((await post(entry.id, 'en', blog.id, who)).parts[0]!.text).toBe('Hi')
      expect((await sendOf(who, entry.id, 'en', blog.id)).status).toBe(403)
      expect((await correct(who, sent, { note: 'x' })).status).toBe(403)
      expect((await who.ask('DELETE', `/sends/${sent.id}`)).status).toBe(403)
    }
    expect(await sends(entry.id, 'en', blog.id)).toHaveLength(1)
    void owner
  })

  test('is not found for those who cannot see the entry', async () => {
    const { owner, make, blog, mark, correct, sends, add, post } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = await mark(entry.id, 'en', blog.id)
    const nobody = await add('No', blind)
    expect((await nobody.ask('GET', `/entries/${entry.id}/releases/en/${blog.id}/sends`)).status).toBe(404)
    expect((await post(entry.id, 'en', blog.id, nobody)) as unknown).toMatchObject({ errors: expect.anything() })
    expect((await correct(nobody, sent, { note: 'x' })).codes).toEqual(['not_found'])
    expect((await nobody.ask('DELETE', `/sends/${sent.id}`)).codes).toEqual(['not_found'])
    expect((await owner.ask('DELETE', '/sends/nothing')).codes).toEqual(['not_found'])
    expect(await sends(entry.id, 'en', blog.id)).toHaveLength(1)
  })

  test('of a removed channel give not found for correcting and removing', async () => {
    const { owner, make, blog, social, mark, correct, activity } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = await mark(entry.id, 'en', social.id)
    await changeChannel(owner, social.id, { removed: true })
    expect((await correct(owner, sent, { note: 'x' })).codes).toEqual(['not_found'])
    expect((await owner.ask('DELETE', `/sends/${sent.id}`)).codes).toEqual(['not_found'])
    await changeChannel(owner, social.id, { removed: false })
    expect((await owner.ask('DELETE', `/sends/${sent.id}`)).status).toBe(200)
    void blog
    void activity
  })

  test('is in the activity log, about the entry', async () => {
    const { owner, make, blog, mark, correct, activity } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C' })
    const sent = await mark(entry.id, 'en', blog.id)
    await correct(owner, sent, { note: 'x' })
    await owner.ask('DELETE', `/sends/${sent.id}`)
    for (const action of ['sent', 'send_changed', 'send_removed']) {
      const found = await activity(action)
      expect([action, found.length]).toEqual([action, 1])
      expect(found[0]).toMatchObject({ entry: { id: entry.id } })
    }
  })
})

onBothEngines('the text to post', db => {
  test('is the text of the channel as one plain part when there is one', async () => {
    const { owner, make, blog, social, plan, post } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C', summary: 'Long', body: '**x**' })
    await plan(owner, entry.id, 'en', social.id, { text: 'Own words' })
    expect(await post(entry.id, 'en', social.id)).toEqual({
      version: expect.any(String),
      formatted: false,
      parts: [{ markdown: false, text: 'Own words' }],
    })
    expect((await post(entry.id, 'en', blog.id)).formatted).toBe(true)
  })

  test('is otherwise the shared title, long text and formatted text of that language', async () => {
    const { make, write, blog, post, setField, article } = await setUp(db())
    const entry = await make({ name: 'Hi', code: 'C', summary: 'Long', body: '**bold**', note: 'private' })
    expect(await post(entry.id, 'en', blog.id)).toEqual({
      version: expect.any(String),
      formatted: true,
      parts: [
        { markdown: false, text: 'Hi' },
        { markdown: false, text: 'Long' },
        { markdown: true, text: '**bold**' },
      ],
    })
    await write(entry.id, { name: 'Salut', summary: 'Long fr' }, 'fr')
    expect((await post(entry.id, 'fr', blog.id)).parts).toEqual([
      { markdown: false, text: 'Salut' },
      { markdown: false, text: 'Long fr' },
    ])
    await setField(article, 'Summary', { shared: false })
    expect((await post(entry.id, 'en', blog.id)).parts.map(each => each.text)).toEqual(['Hi', '**bold**'])
  })
})

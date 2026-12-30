// Many cells that went out before, or never will, recorded at once, as bringing in a folder does: each is checked as
// recording it alone is, and writes what it writes alone.

import { expect, test } from 'vitest'
import type { Person } from '../../src/server/access.ts'
import { type PastCell, recordPast } from '../../src/server/actions/sends-many.ts'
import { save } from '../../src/server/data/database.ts'
import type { Refused } from '../../src/shared/errors.ts'
import { changeChannel, makeChannel } from './channels-tools.ts'
import { onBothEngines } from './engines.ts'
import { upload } from './file-tools.ts'
import { personOf } from './folder-tools.ts'
import { makeType } from './history-tools.ts'
import { editorWith, setUp, viewerWith } from './sends-tools.ts'

onBothEngines('recording many sends from before at once', db => {
  /** What is stored of an entry's cells, its sends and what they keep, and what was noted, apart from IDs and times. */
  async function storedOf(id: string) {
    const releases = await db().selectFrom('releases').selectAll().where('entry_id', '=', id).execute()
    const sends = await db().selectFrom('sends').selectAll().where('entry_id', '=', id).execute()
    const kept = await db()
      .selectFrom('send_files')
      .select(['send_id', 'file_id'])
      .where(
        'send_id',
        'in',
        sends.map(each => each.id),
      )
      .execute()
    const noted = await db().selectFrom('activity').select(['action', 'details']).where('subject', '=', id).execute()
    const sorted = <T>(rows: T[]) => rows.map(each => JSON.stringify(each)).sort()
    return {
      releases: sorted(releases.map(({ entry_id: _, changed_at: __, ...each }) => each)),
      sends: sorted(
        sends.map(({ id, entry_id: _, added_at: __, changed_at: ___, ...each }) => ({
          ...each,
          kept: kept.filter(file => file.send_id === id).map(file => file.file_id),
        })),
      ),
      noted: sorted(noted.filter(each => each.action !== 'entry_added' && each.action !== 'entry_changed')),
    }
  }

  test('writes for each cell what recording it alone writes', async () => {
    const world = await setUp(db())
    const { owner, author, blog, social, make, write, option, sendOf, plan } = world
    const portrait = await upload(world, owner, 'portrait.txt', 'a face')
    const photo = await upload(world, owner, 'photo.txt', 'a view')
    const writer = await make({ name: 'Ada', bio: 'Writes', pass: 'secret', portrait: [portrait.id] }, author)
    await write(writer.id, { bio: 'Écrit' }, 'fr')
    const values = {
      ...{ name: 'Hello', summary: 'Short', body: 'Some **words**', mood: option('Calm'), note: 'Ours' },
      ...{ authors: [writer.id], photos: [photo.id] },
    }
    // Its code is required, and only French has one.
    const [alone, many] = [await make(values), await make(values)]
    for (const each of [alone, many]) await write(each.id, { code: 'FR-1' }, 'fr')
    const at = '2026-03-04T12:00:00.000Z'

    for (const language of ['en', 'fr'])
      expect((await sendOf(owner, alone.id, language, blog.id, { at, anyway: true })).status).toBe(201)
    expect((await plan(owner, alone.id, 'fr', social.id, { going: false })).status).toBe(200)
    const cells: PastCell[] = [
      { entry: many.id, language: 'en', channel: blog.id, is: 'sent', at },
      { entry: many.id, language: 'fr', channel: blog.id, is: 'sent', at },
      { entry: many.id, language: 'fr', channel: social.id, is: 'not_going' },
    ]
    await recordPast(db(), await personOf(db(), owner), cells)

    const [one, all] = [await storedOf(alone.id), await storedOf(many.id)]
    expect(all).toEqual(one)
    expect([all.releases.length, all.sends.length, all.noted.length]).toEqual([3, 2, 3])
    // The copy has what the author shares in each language, and keeps the files of both.
    expect(all.sends.join()).toContain('Écrit')
    expect(all.sends.join()).not.toContain('secret')
    for (const each of [portrait.id, photo.id]) expect(all.sends.join()).toContain(each)
  })

  test('refuses what recording one alone refuses, and then writes nothing', async () => {
    const world = await setUp(db())
    const { owner, add, blog, social, mole, make, sendOf, cell } = world
    const post = await make({ name: 'Hello', code: 'A-1' })
    const hidden = await make({ name: 'Mole' }, mole)
    const trashed = await make({ name: 'Gone', code: 'A-2' })
    expect((await owner.ask('DELETE', `/entries/${trashed.id}`)).status).toBe(204)
    const quiet = await makeType(owner, {
      name: 'Note',
      plural: 'Notes',
      fields: [{ name: 'Name', kind: 'text', title: true }],
    })
    const note = await make({ name: 'Quiet' }, quiet)
    const paris = await makeChannel(owner, { name: 'Paris', languages: ['fr'] })
    const old = await makeChannel(owner, { name: 'Old' })
    expect((await changeChannel(owner, old.id, { removed: true })).status).toBe(200)
    expect((await sendOf(owner, post.id, 'en', social.id, { anyway: true })).status).toBe(201)
    const [me, sender, looker] = [
      await personOf(db(), owner),
      await personOf(db(), await add('Sid', editorWith(['send']))),
      await personOf(db(), await add('Ned', editorWith([]))),
    ]
    const viewer = await personOf(db(), await add('Vic', viewerWith(['send'])))
    const refused = async (who: Person, cells: PastCell[]) => {
      try {
        await save(db(), each => recordPast(each, who, cells))
        return []
      } catch (error) {
        return (error as Refused).problems.map(each => each.code)
      }
    }
    const sent = (entry: string, channel: string, more: Partial<PastCell> = {}): PastCell => ({
      ...{ entry, language: 'en', channel, is: 'sent' },
      ...more,
    })
    const fresh = sent(post.id, blog.id)
    expect(await refused(me, [fresh, sent(post.id, social.id)])).toEqual(['changed'])
    expect(await refused(me, [fresh, fresh])).toEqual(['changed'])
    expect(await refused(me, [fresh, sent(post.id, blog.id, { language: 'de' })])).toEqual(['invalid_value'])
    expect(await refused(me, [fresh, sent(post.id, blog.id, { at: '2099-01-01T00:00:00Z' })])).toEqual([
      'invalid_value',
    ])
    expect(await refused(me, [fresh, sent(post.id, 'no-such-channel')])).toEqual(['not_found'])
    expect(await refused(sender, [fresh, sent(hidden.id, blog.id)])).toEqual(['not_found'])
    expect(await refused(me, [fresh, sent(note.id, blog.id)])).toEqual(['not_found'])
    expect(await refused(me, [fresh, sent(post.id, old.id)])).toEqual(['not_found'])
    expect(await refused(me, [fresh, sent(post.id, paris.id)])).toEqual(['invalid_value'])
    expect(await refused(viewer, [fresh, sent(trashed.id, blog.id)])).toEqual(['not_found'])
    expect(await refused(looker, [fresh])).toEqual(['not_allowed'])
    expect(await refused(looker, [{ ...fresh, is: 'not_going' }])).toEqual(['not_allowed'])
    expect(await cell(post.id, 'en', blog.id)).toBeUndefined()
    expect((await sendOf(owner, hidden.id, 'en', blog.id, { anyway: true })).status).toBe(201)
    expect(await refused(me, [fresh, sent(hidden.id, blog.id)])).toEqual(['changed'])
    expect(await refused(me, [fresh])).toEqual([])
  })
})

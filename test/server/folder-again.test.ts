// A folder brought in again, and written back after changes here: the same collection is kept up to date, what was
// changed here stays, a file gone from the folder is offered for the trash, and the top, links and places follow.

import { expect, test } from 'vitest'
import type { Database } from '../../src/server/data/database.ts'
import type { ImportPreview } from '../../src/shared/imports.ts'
import { type Browser, setUpInstall } from './browser.ts'
import { onBothEngines } from './engines.ts'
import { sampleFiles, samplesTried } from './folder-samples.ts'
import { dropped, personOf, writtenBack, zipOf } from './folder-tools.ts'

async function brought(who: Browser, preview: ImportPreview, choices: object = {}) {
  const done = await who.ask('POST', `/imports/${preview.id}`, { marker: preview.marker, languages: true, ...choices })
  if (done.status !== 200) throw new Error(`Not brought in: ${done.status} ${done.codes}`)
  return done.json
}

interface Entry {
  id: string
  marker: string
  values: Record<string, unknown>
}

/** A sample folder brought into a new place, with ways to drop it again, change its entries and write it back. */
async function broughtIn(db: Database, folder: string) {
  const sample = samplesTried.find(each => each.folder === folder)!
  const place = await setUpInstall(db)
  const { owner } = place
  const files = sampleFiles(sample)
  await brought(owner, await dropped(place, owner, await zipOf(files, sample.name)))
  const person = await personOf(db, owner)
  const { type } = await writtenBack(db, person)
  return {
    files,
    owner,
    /** The folder dropped on its type again, with these files changed, added or, when undefined, left out. */
    again: async (changes: Record<string, string | undefined> = {}) => {
      const now = new Map<string, Buffer | string>(files)
      for (const [path, text] of Object.entries(changes)) text === undefined ? now.delete(path) : now.set(path, text)
      return dropped(place, owner, await zipOf(now, sample.name), type.id)
    },
    /** An entry by its title. */
    entry: async (title: string): Promise<Entry> => {
      const listed = (await owner.ask('GET', `/entries?type=${type.id}&limit=100`)).json.items as Entry[]
      const id = listed.find(each => (each as unknown as { title: string }).title === title)?.id
      if (!id) throw new Error(`No entry named ${title}`)
      return (await owner.ask('GET', `/entries/${id}`)).json
    },
    change: async (entry: Entry, values: Record<string, unknown>) => {
      const changed = await owner.ask('PATCH', `/entries/${entry.id}`, { marker: entry.marker, values })
      if (changed.status !== 200) throw new Error(`Not changed: ${changed.status} ${changed.codes}`)
    },
    written: async () => (await writtenBack(db, person)).out,
    type,
  }
}

/** The lines that differ between two texts, each with its number, as it was and as it is now. */
function linesChanged(was: string | undefined, now: string | undefined) {
  const [before, after] = [was?.split('\n') ?? [], now?.split('\n') ?? []]
  const changed: [number, string | undefined, string | undefined][] = []
  for (let i = 0; i < Math.max(before.length, after.length); i++)
    if (before[i] !== after[i]) changed.push([i + 1, before[i], after[i]])
  return changed
}

const text = (bytes: Buffer | string | undefined) => bytes?.toString() ?? ''

onBothEngines('a folder brought in again', db => {
  test('updates its collection, and keeps what was changed here when its file was not', async () => {
    const it = await broughtIn(db(), 'blog-minima')
    const long = '2016-05-20-super-long-article.md'
    const title = 'Some articles are just so long they deserve a really long title to see if things will break well'
    await it.change(await it.entry(title), { title: 'Some articles are long' })
    const same = await it.again()
    expect(same.counts).toMatchObject({ same: 6, changed: 0, added: 0, missing: 0 })

    const short = '2016-05-19-super-short-article.md'
    const longer = `${text(it.files.get(short))}\nOne more line.\n`
    const changed = await it.again({ [short]: longer })
    expect(changed.counts).toMatchObject({ same: 5, changed: 1 })
    await brought(it.owner, changed)
    expect(await db().selectFrom('collections').select('id').execute()).toHaveLength(1)
    const out = await it.written()
    expect(out.get(short)).toBe(longer)
    expect(linesChanged(text(it.files.get(long)), out.get(long))).toEqual([
      [3, `title: "${title}"`, 'title: "Some articles are long"'],
    ])

    // Undo puts back the file it kept, with the entry as it was.
    expect((await it.owner.ask('POST', `/imports/${changed.id}/undo`)).status).toBe(204)
    expect((await it.written()).get(short)).toBe(text(it.files.get(short)))
    expect((await it.again()).counts).toMatchObject({ same: 6, changed: 0 })
  })

  test('offers a file gone from the folder for the trash, and Undo brings it back', async () => {
    const it = await broughtIn(db(), 'blog-minima')
    const gone = '2016-05-20-super-long-article.md'
    const preview = await it.again({ [gone]: undefined })
    expect(preview.counts).toMatchObject({ same: 5, missing: 1 })
    const missing = preview.cards.find(card => card.is === 'missing')!
    expect(missing.path).toBe(gone)
    await brought(it.owner, preview, { trash: [missing.path] })
    expect([...(await it.written()).keys()]).not.toContain(gone)
    // Back in the folder, it waits until the entry is restored, as a change does in the app.
    const back = await it.again()
    expect(back.counts).toMatchObject({ same: 5, unreadable: 1, added: 0 })
    expect(back.cards.find(card => card.path.endsWith(gone))?.mistakes?.map(each => each.code)).toEqual(['in_trash'])
    expect((await it.owner.ask('POST', `/imports/${preview.id}/undo`)).status).toBe(204)
    expect((await it.written()).get(gone)).toBe(text(it.files.get(gone)))
    expect((await it.again()).counts).toMatchObject({ same: 6, added: 0 })
  })
})

onBothEngines('a folder written back after changes here', db => {
  test('a [[Name]] link field goes back as [[Name]], and links follow a note that was renamed', async () => {
    const it = await broughtIn(db(), 'notes-para-vault')
    const folder = '01 Projects/Japan Trip June 2026'
    await it.change(await it.entry('Japan Trip June 2026'), { name: 'Japan Trip July 2026' })
    await it.change(await it.entry('Japan Packing List'), { tags: ['project', 'travel', 'japan'] })
    const out = await it.written()
    expect(out.has(`${folder}/Japan Trip June 2026.md`)).toBe(false)
    // Its heading is part of what it says, as Obsidian has it, so it stays.
    expect(out.get(`${folder}/Japan Trip July 2026.md`)).toBe(text(it.files.get(`${folder}/Japan Trip June 2026.md`)))
    const packing = `${folder}/Japan Packing List.md`
    expect(linesChanged(text(it.files.get(packing)), out.get(packing))).toEqual([
      [3, 'project: "[[Japan Trip June 2026]]"', 'project: "[[Japan Trip July 2026]]"'],
      [5, 'tags: [project, travel]', 'tags: [project, travel, japan]'],
      [
        10,
        expect.stringContaining('Supporting note for [[Japan Trip June 2026]].'),
        expect.stringContaining('Supporting note for [[Japan Trip July 2026]].'),
      ],
    ])
    // A note that only links to it changes only where it does.
    const travel = '03 Resources/Travel MOC.md'
    expect(linesChanged(text(it.files.get(travel)), out.get(travel)).every(([, , now]) => now?.includes('July'))).toBe(
      true,
    )

    // Led somewhere else, the field names the other note.
    await it.change(await it.entry('Japan Packing List'), { project: [(await it.entry('Home')).id] })
    expect(linesChanged(text(it.files.get(packing)), (await it.written()).get(packing))[0]).toEqual([
      3,
      'project: "[[Japan Trip June 2026]]"',
      'project: "[[Home]]"',
    ])
  })

  test('the top keeps how each value was written, in TOML', async () => {
    const hugo = await broughtIn(db(), 'frontmatter-hugo')
    await hugo.change(await hugo.entry('Home'), {
      title: 'Start',
      draft: true,
      date: { at: '2024-02-03T16:30:00.000Z', zone: 'Europe/Paris' },
    })
    expect(linesChanged(text(hugo.files.get('_index.md')), (await hugo.written()).get('_index.md'))).toEqual([
      [2, "title = 'Home'", "title = 'Start'"],
      [3, 'date = 2023-01-01T08:00:00-07:00', 'date = 2024-02-03T17:30:00+01:00'],
      [4, 'draft = false', 'draft = true'],
    ])
  })

  test('the top keeps how each value was written, in YAML', async () => {
    const jekyll = await broughtIn(db(), 'blog-minima')
    const short = '2016-05-19-super-short-article.md'
    const styles = await jekyll.entry('This post demonstrates post content styles')
    await jekyll.change(await jekyll.entry('Some articles are just so short that we have to make the footer stick'), {
      categories: styles.values.categories,
      date: '2016-05-21',
    })
    // Jekyll takes the day from the name of the file, so the file is renamed.
    const out = await jekyll.written()
    expect(out.has(short)).toBe(false)
    expect(linesChanged(text(jekyll.files.get(short)), out.get('2016-05-21-super-short-article.md'))).toEqual([
      [4, 'categories: misc', 'categories: junk'],
    ])
  })

  test('an entry added here gets a file written as the folder writes its others, and comes back as the same', async () => {
    const hugo = await broughtIn(db(), 'frontmatter-hugo')
    const added = await hugo.owner.ask('POST', '/entries', {
      type: hugo.type.id,
      values: {
        title: 'Later',
        date: { at: '2024-02-03T16:30:00.000Z', zone: 'Europe/Paris' },
        draft: true,
        text: 'Soon.',
      },
    })
    expect(added.status).toBe(201)
    const out = await hugo.written()
    const later = out.get('later.md')
    expect(later).toBe('+++\ntitle = "Later"\ndate = 2024-02-03T17:30:00+01:00\ndraft = true\n+++\n\nSoon.\n')
    expect((await hugo.again({ 'later.md': later })).counts).toMatchObject({ same: 6, added: 0, changed: 0 })
  })

  test('an entry added to a Jekyll folder starts its file with its day', async () => {
    const jekyll = await broughtIn(db(), 'blog-minima')
    const post = await jekyll.owner.ask('POST', '/entries', {
      type: jekyll.type.id,
      values: { title: 'A new post', date: '2026-12-24', text: 'Hello.' },
    })
    expect(post.status).toBe(201)
    const name = '2026-12-24-a-new-post.md'
    const hello = (await jekyll.written()).get(name)
    expect(hello).toBe('---\ntitle: A new post\n---\n\nHello.\n')
    expect((await jekyll.again({ [name]: hello })).counts).toMatchObject({ same: 7, added: 0, changed: 0 })
  })

  test('an entry added here gets no file in a language it has nothing of its own in', async () => {
    const it = await broughtIn(db(), 'multilingual-kubernetes')
    const added = await it.owner.ask('POST', '/entries', { type: it.type.id, values: { title: 'Ships', weight: 3 } })
    expect(added.status).toBe(201)
    const made = [...(await it.written()).keys()].filter(each => each.includes('ships'))
    expect(made).toEqual(['en/docs/home/ships.md'])
  })

  test('a note moved to another folder takes its links with it, and a new name changes only its heading', async () => {
    const docs = await broughtIn(db(), 'docs')
    const calendar = await docs.entry('Calendar and dashboard')
    await docs.change(calendar, { folder: null, name: 'Calendar and home' })
    const out = await docs.written()
    expect(out.has('reference/calendar-and-dashboard.md')).toBe(false)
    const was = text(docs.files.get('reference/calendar-and-dashboard.md'))
    expect(linesChanged(was, out.get('calendar-and-dashboard.md'))).toEqual([
      [1, '# Calendar and dashboard', '# Calendar and home'],
      [3, expect.stringContaining('[phase 2](../phase-2.md)'), expect.stringContaining('[phase 2](phase-2.md)')],
    ])
    expect(linesChanged(text(docs.files.get('phase-2.md')), out.get('phase-2.md'))).toEqual([
      [
        58,
        expect.stringContaining('(reference/calendar-and-dashboard.md)'),
        expect.stringContaining('[Calendar and dashboard](calendar-and-dashboard.md)'),
      ],
    ])
    for (const path of ['reference/entries.md', 'reference/README.md', 'reference/admin-interface.md'])
      expect(linesChanged(text(docs.files.get(path)), out.get(path))).toEqual([
        [expect.any(Number), expect.anything(), expect.stringContaining('](../calendar-and-dashboard.md)')],
      ])
  })
})

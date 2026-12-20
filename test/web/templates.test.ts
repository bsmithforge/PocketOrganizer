import type { TFunction } from 'i18next'
import { expect, test } from 'vitest'
import type { Channel } from '../../src/shared/sending.ts'
import type { EntryType } from '../../src/shared/types.ts'
import { toSend } from '../../src/web/builder/draft.ts'
import { type Place, startFrom } from '../../src/web/builder/from-template.ts'
import { templates } from '../../src/web/builder/templates.ts'

// The words are their keys, so that the fields can be told apart.
const t = ((key: string) => key.split('.').pop()) as unknown as TFunction
const channel = (id: string, removed = false) => ({ id, name: id, removed }) as Channel
const place = (more: Partial<Place> = {}): Place => ({ types: [], channels: [], languages: ['en'], ...more })
const sent = (draft: ReturnType<typeof startFrom>) => toSend(draft)

test('a person has a birthday every year on the calendar, and sends nothing', () => {
  const person = sent(startFrom('person', t, place({ channels: [channel('blog')], languages: ['en', 'fr'] })))
  expect(person).toMatchObject({ calendar: true, sending: false, channels: [], languages: false, private: true })
  expect(person.dates).toEqual([{ field: 'birthday', yearly: true }])
  expect(person.fields.filter(each => each.shared)).toEqual([])
})

test('an event is on the calendar from its start until its end, with its place', () => {
  const event = sent(startFrom('event', t, place()))
  expect(event).toMatchObject({ calendar: true, sending: false })
  expect(event.dates).toEqual([{ field: 'start', end: 'end', place: 'location', yearly: false }])
})

test("a post goes to the place's channels in their order, and shares its fields", () => {
  const channels = [channel('blog'), channel('old', true), channel('social')]
  const post = sent(startFrom('post', t, place({ channels })))
  expect(post).toMatchObject({ sending: true, calendar: false, dates: [] })
  expect(post.channels).toEqual([
    { id: 'blog', since: null },
    { id: 'social', since: null },
  ])
  expect(post.fields.every(each => each.shared)).toBe(true)
  // Without any channel yet, it still starts sending, and its channels are added in the builder.
  expect(sent(startFrom('post', t, place())).channels).toEqual([])
})

test('a post is written in several languages only once the place has a second one', () => {
  expect(startFrom('post', t, place()).languages).toBe(false)
  expect(startFrom('post', t, place({ languages: ['en', 'fr'] })).languages).toBe(true)
  expect(startFrom('event', t, place({ languages: ['en', 'fr'] })).languages).toBe(false)
})

test('blank has only a name, and nothing switched on', () => {
  const blank = sent(startFrom('blank', t, place({ channels: [channel('blog')], languages: ['en', 'fr'] })))
  expect(blank).toMatchObject({ name: '', languages: false, sending: false, calendar: false, channels: [], dates: [] })
  expect(blank.fields.map(each => each.name)).toEqual(['name'])
})

test('links point to the people, when there is a type for them', () => {
  const people = { id: 'p1', key: 'person' } as EntryType
  const linked = (draft: ReturnType<typeof startFrom>) => draft.fields.filter(each => each.kind === 'link')
  expect(linked(startFrom('event', t, place({ types: [people] })))[0]!.to).toEqual(['p1'])
  expect(linked(startFrom('post', t, place()))[0]!.to).toEqual([])
})

test('every template makes a type with a title, and each field once', () => {
  for (const each of templates) {
    const { fields } = startFrom(each, t, place())
    expect(
      fields.filter(field => field.title),
      each,
    ).toHaveLength(1)
    expect(new Set(fields.map(field => field.name)).size, each).toBe(fields.length)
  }
})

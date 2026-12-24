// What a type starts with when it starts from a template. Using one makes an ordinary type, which can then be
// changed freely.

import type { TFunction } from 'i18next'
import { type Channel, sharedFirst } from '../../shared/sending.ts'
import type { EntryType, Field, Kind } from '../../shared/types.ts'
import { type Draft, newField } from './draft.ts'
import type { Template } from './templates.ts'

type Words = keyof typeof import('../text/en.json')['templates']['fields']
type Start = [name: Words, kind: Kind, more?: Partial<Field>]
/** A date on the calendar, with its fields named as above. */
interface Dated {
  field: Words
  end?: Words
  place?: Words
  yearly: boolean
}
interface Look {
  icon: string
  color: string
  private?: true
  /** Only once the place writes in more than one, so that nobody meets languages they don't use. */
  languages?: true
  sending?: true
  dates?: Dated[]
  fields: Start[]
}

const shown = { inList: true }
const looks: Record<Template, Look> = {
  blank: { icon: 'shapes', color: 'blue', fields: [] },
  person: {
    icon: 'user',
    color: 'teal',
    private: true,
    dates: [{ field: 'birthday', yearly: true }],
    fields: [
      ['organization', 'text', shown],
      ['role', 'text', shown],
      ['email', 'email'],
      ['phone', 'phone'],
      // A picture shown in the list makes it start as cards.
      ['photo', 'file', shown],
      ['bio', 'rich_text'],
      ['website', 'url'],
      ['birthday', 'date'],
    ],
  },
  event: {
    icon: 'calendar',
    color: 'orange',
    dates: [{ field: 'start', end: 'end', place: 'location', yearly: false }],
    fields: [
      ['description', 'rich_text'],
      ['start', 'date_time', shown],
      ['end', 'date_time'],
      ['location', 'text', shown],
      ['website', 'url'],
      ['speakers', 'link', { many: true }],
      ['cover', 'file', shown],
    ],
  },
  post: {
    icon: 'newspaper',
    color: 'purple',
    languages: true,
    sending: true,
    fields: [
      ['slug', 'text'],
      ['summary', 'long_text'],
      ['body', 'rich_text'],
      ['category', 'choice', shown],
      ['tags', 'tags', shown],
      ['author', 'link'],
      ['date', 'date', shown],
      ['cover', 'file'],
    ],
  },
}

export const lookOf = (template: Template) => looks[template]

/** What the place has already, which a template uses. */
export interface Place {
  types: EntryType[]
  /** In their order. Removed ones are left out. */
  channels: Channel[]
  /** The codes of its languages. */
  languages: string[]
}

/**
 * A type to start from. Links to people point to the type for people, if there is one. One that sends goes to every
 * channel there is, and one that is written in several languages is only so once the place has a second one.
 */
export function startFrom(template: Template, t: TFunction, place: Place): Draft {
  const { icon, color, private: closed = false, languages, sending = false, dates = [], fields } = looks[template]
  const people = place.types.find(each => each.key === 'person')
  const blank = template === 'blank'
  const made = fields.map(([name, kind, more]) =>
    newField(kind, {
      name: t(`templates.fields.${name}`),
      shared: sharedFirst(kind, sending),
      ...(kind === 'link' && people ? { to: [people.id] } : {}),
      ...more,
    }),
  )
  const idOf = (name: Words) => made[fields.findIndex(([each]) => each === name)]!.id
  return {
    key: '',
    name: blank ? '' : t(`templates.${template}.name`),
    plural: blank ? '' : t(`templates.${template}.plural`),
    icon,
    color,
    private: closed,
    guidance: '',
    languages: languages === true && place.languages.length > 1,
    language: '',
    translations: {},
    sending,
    channels: sending ? place.channels.filter(each => !each.removed).map(({ id }) => ({ id, since: null })) : [],
    calendar: dates.length > 0,
    dates: dates.map(({ field, end, place: where, yearly }) => ({
      field: idOf(field),
      ...(end ? { end: idOf(end) } : {}),
      ...(where ? { place: idOf(where) } : {}),
      yearly,
    })),
    fields: [
      newField('text', {
        name: t(template === 'post' ? 'templates.fields.title' : 'templates.fields.name'),
        title: true,
        required: true,
        inList: true,
        shared: sending,
      }),
      ...made,
    ],
  }
}

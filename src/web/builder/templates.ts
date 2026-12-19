// Starting points for common types. Using one makes an ordinary type, which can then be changed freely.

import type { TFunction } from 'i18next'
import type { EntryType, Field, Kind } from '../../shared/types.ts'
import { type Draft, newField } from './draft.ts'

export const templates = ['blank', 'person', 'event', 'post'] as const
export type Template = (typeof templates)[number]
export const isTemplate = (name: unknown): name is Template => templates.includes(name as Template)

type Words = keyof typeof import('../text/en.json')['templates']['fields']
type Start = [name: Words, kind: Kind, more?: Partial<Field>]

const shown = { inList: true }
const looks: Record<Template, { icon: string; color: string; private?: boolean; fields: Start[] }> = {
  blank: { icon: 'shapes', color: 'blue', fields: [] },
  person: {
    icon: 'user',
    color: 'teal',
    private: true,
    fields: [
      ['organisation', 'text', shown],
      ['role', 'text', shown],
      ['email', 'email'],
      ['phone', 'phone'],
      ['photo', 'file'],
      ['bio', 'rich_text'],
      ['website', 'url'],
      ['birthday', 'date'],
    ],
  },
  event: {
    icon: 'calendar',
    color: 'orange',
    fields: [
      ['description', 'rich_text'],
      ['start', 'date_time', shown],
      ['end', 'date_time'],
      ['location', 'text', shown],
      ['website', 'url'],
      ['speakers', 'link', { many: true }],
      ['cover', 'file'],
    ],
  },
  post: {
    icon: 'newspaper',
    color: 'purple',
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

/** A type to start from. Links to people point to the type for people, if there is one. */
export function startFrom(template: Template, t: TFunction, types: EntryType[]): Draft {
  const { icon, color, private: closed = false, fields } = looks[template]
  const people = types.find(each => each.key === 'person')
  const blank = template === 'blank'
  return {
    key: '',
    name: blank ? '' : t(`templates.${template}.name`),
    plural: blank ? '' : t(`templates.${template}.plural`),
    icon,
    color,
    private: closed,
    guidance: '',
    languages: false,
    language: '',
    translations: {},
    sending: false,
    channels: [],
    calendar: false,
    dates: [],
    fields: [
      newField('text', {
        name: t(template === 'post' ? 'templates.fields.title' : 'templates.fields.name'),
        title: true,
        required: true,
        inList: true,
      }),
      ...fields.map(([name, kind, more]) =>
        newField(kind, {
          name: t(`templates.fields.${name}`),
          ...(kind === 'link' && people ? { to: [people.id] } : {}),
          ...more,
        }),
      ),
    ],
  }
}

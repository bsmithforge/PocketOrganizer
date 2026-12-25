// Shows what was written in a field, for reading.

import { useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { useTypes } from '../api.ts'
import { PeekLink } from '../card/peek.tsx'
import { Files } from '../files/view.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { Formatted } from '../write/formatted.tsx'
import { type Kindly, useWords } from './words.ts'

const chip = {
  'data-slot': 'chip',
  className: 'inline-block max-w-full rounded-md bg-secondary px-2 py-0.5 text-sm break-words',
}

export function Value({
  field,
  value,
  linked = [],
  unnamed,
}: {
  field: Kindly
  value: unknown
  linked?: Linked[]
  /** What a link says when what it points at isn't among those linked. Otherwise it shows nothing. */
  unnamed?: string
}) {
  const words = useWords()
  const text = words(field, value, linked)
  const link = 'text-link underline underline-offset-4 break-words'
  switch (field.kind) {
    case 'rich_text':
      return <Formatted text={text} linked={linked} />
    case 'long_text':
      return <p className="max-w-prose break-words whitespace-pre-wrap">{text}</p>
    case 'choice':
      return <span {...chip}>{text}</span>
    case 'choices':
    case 'tags':
      return (
        <span className="flex flex-wrap gap-1.5">
          {((value ?? []) as string[]).map(each => (
            <span key={each} {...chip}>
              {words(
                { ...field, kind: field.kind === 'tags' ? 'tags' : 'choice' },
                field.kind === 'tags' ? [each] : each,
              )}
            </span>
          ))}
        </span>
      )
    case 'link':
      return (
        <span className="flex flex-col items-start gap-1">
          {((value ?? []) as string[]).map(id => (
            <LinkedName key={id} id={id} linked={linked} unnamed={unnamed} />
          ))}
        </span>
      )
    case 'file':
      return <Files ids={(value ?? []) as string[]} />
    case 'url':
      // Checked by the server too, so it can't be anything but a web address.
      return /^https?:/i.test(text) ? (
        <a href={text} target="_blank" rel="noreferrer" className={link}>
          {text}
        </a>
      ) : (
        text
      )
    case 'email':
      return (
        <a href={`mailto:${text}`} className={link}>
          {text}
        </a>
      )
    case 'phone':
      return (
        <a href={`tel:${text.replace(/[^\d+]/g, '')}`} className={link}>
          {text}
        </a>
      )
    default:
      return <span className="break-words">{text}</span>
  }
}

/** Something that is linked to, which leads there. What someone can't see shows nothing. */
export function LinkedName({ id, linked, unnamed }: { id: string; linked: Linked[]; unnamed?: string | undefined }) {
  const { t } = useTranslation()
  const { language } = useSearch({ strict: false })
  const { data: types = [] } = useTypes()
  const found = linked.find(each => each.id === id)
  const type = types.find(each => each.id === found?.type)
  if (!found) return unnamed ? <span className="text-muted-foreground">{unnamed}</span> : null
  return (
    <span className="flex min-w-0 max-w-full items-center gap-2">
      {type && <TypeIcon icon={type.icon} color={type.color} className="size-5 rounded" />}
      <PeekLink
        entry={{ ...found, language: type?.languages && language !== type.language ? language : undefined }}
        className="min-w-0 truncate text-link hover:underline"
      >
        {found.title || t('entry.untitled')}
      </PeekLink>
      {found.trashed && <span className="shrink-0 text-sm text-muted-foreground">{t('entry.inTrash')}</span>}
    </span>
  )
}

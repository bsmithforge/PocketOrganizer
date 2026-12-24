// A value at rest, as text in a line. Links are chips that lead to what they point at, and files are small
// pictures that open what is known about them.

import { useSearch } from '@tanstack/react-router'
import { LockIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Last, Linked } from '../../shared/entries.ts'
import { contentOf, shownAs } from '../../shared/files.ts'
import { useFile, useTypes } from '../api.ts'
import { PeekLink } from '../card/peek.tsx'
import { Details, Gone, IconOfFile } from '../files/view.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { formatShortDay, formatWhen, locale } from '../text/format.ts'
import type { LineField } from './line.tsx'
import { useWords } from './words.ts'

const chip = 'inline-flex max-w-full items-center rounded-md bg-secondary px-1.5 text-[13px] leading-6 break-words'
const link = 'text-link underline-offset-4 hover:underline break-words'

export function Rest({
  field,
  value,
  linked,
  empty,
  needed = false,
}: {
  field: LineField
  value: unknown
  linked: Linked[]
  /** What it says when there is nothing, such as "Needed". */
  empty?: string | undefined
  needed?: boolean | undefined
}) {
  const words = useWords()
  if (empty !== undefined)
    return (
      <span data-empty className={needed ? 'font-medium text-link' : 'text-muted-foreground'}>
        {empty}
      </span>
    )
  const text = words(field, value, linked)
  const list = (Array.isArray(value) ? value : []) as string[]
  switch (field.kind) {
    case 'tags':
      return (
        <span className="flex flex-wrap justify-end gap-1">
          {list.map(each => (
            <span key={each} data-slot="chip" className={chip}>
              {each}
            </span>
          ))}
        </span>
      )
    case 'link':
      return (
        <span className="flex flex-wrap justify-end gap-1.5">
          {list.map(id => (
            <LinkChip key={id} id={id} linked={linked} />
          ))}
        </span>
      )
    case 'file':
      return (
        <span className="flex flex-wrap justify-end gap-1.5">
          {list.map(id => (
            <FileThumb key={id} id={id} />
          ))}
        </span>
      )
    case 'url':
      // Checked by the server too, so it can't be anything but a web address.
      return /^https?:/i.test(text) ? (
        <a href={text} target="_blank" rel="noreferrer" className={link}>
          {text.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
        </a>
      ) : (
        <span className="break-words">{text}</span>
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
    case 'long_text':
      return <span className="line-clamp-3 text-start break-words whitespace-pre-wrap">{text}</span>
    default:
      return <span className="break-words">{text}</span>
  }
}

/** What a link points at, as a chip with its type's icon. What someone can't see is only mentioned. */
export function LinkChip({ id, linked }: { id: string; linked: Linked[] }) {
  const { t } = useTranslation()
  const { language } = useSearch({ strict: false })
  const { data: types = [] } = useTypes()
  const found = linked.find(each => each.id === id)
  const type = types.find(each => each.id === found?.type)
  const look = 'inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-secondary py-0.5 ps-0.5 pe-2.5'
  if (!found)
    return (
      <span data-slot="chip" className={`${look} ps-2 text-muted-foreground`}>
        <LockIcon aria-hidden className="size-3.5" />
        {t('entry.hidden')}
      </span>
    )
  return (
    <span data-slot="chip" className={look}>
      {type && <TypeIcon icon={type.icon} color={type.color} className="size-5 rounded-full" />}
      <PeekLink
        entry={{ ...found, language: type?.languages && language !== type.language ? language : undefined }}
        className="min-w-0 truncate hover:underline"
      >
        {found.title || t('entry.untitled')}
      </PeekLink>
      {found.trashed && <span className="shrink-0 text-xs text-muted-foreground">{t('entry.inTrash')}</span>}
    </span>
  )
}

/** A small picture, or the name of a file, which opens what is known about it. */
function FileThumb({ id }: { id: string }) {
  const { file, isGone } = useFile(id)
  if (isGone) return <Gone />
  if (!file) return <span className="size-10 rounded-lg bg-muted" />
  if (shownAs(file.type) === 'picture')
    return (
      <Details file={file} className="size-10 shrink-0 overflow-hidden rounded-lg">
        <img src={contentOf(file.id)} alt="" loading="lazy" className="size-full object-cover" />
      </Details>
    )
  return (
    <Details
      file={file}
      className="flex max-w-56 items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-[13px] hover:underline"
    >
      <IconOfFile type={file.type} className="size-4" />
      <span className="min-w-0 truncate">{file.name}</span>
    </Details>
  )
}

/** When a running field last got a value, in few letters. It leads to the others in the story. */
export function Since({ last, onShow }: { last: Last; onShow?: (() => void) | undefined }) {
  const { t } = useTranslation()
  const said = `${t('log.said', { time: formatWhen(last.at), name: last.by.name })}`
  const look = 'shrink-0 text-xs text-muted-foreground'
  if (!onShow)
    return (
      <span className={look} title={said}>
        {shortDay(last.at, t('page.today'))}
      </span>
    )
  return (
    <button
      type="button"
      className={`${look} rounded px-0.5 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring`}
      title={said}
      aria-label={`${said}. ${t('log.values', { count: last.count })}`}
      onClick={onShow}
    >
      {shortDay(last.at, t('page.today'))}
    </button>
  )
}

/** Such as "today" or "1 Dec", by the clock of whoever is looking. */
function shortDay(at: string, today: string) {
  const now = new Date()
  const here = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  const day = at.includes('T') ? here(new Date(at)) : at
  if (day === here(now)) return today
  if (day.slice(0, 4) !== String(now.getFullYear()))
    return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${day}T00:00:00Z`),
    )
  return formatShortDay(day)
}

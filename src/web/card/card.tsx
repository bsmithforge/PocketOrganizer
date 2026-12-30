// The card of an entry, the same wherever it shows: its picture, its name, a line of what is in it, and what
// comes next. A row in lists of lines, a tile in a grid of cards, and the face at the top of its page.

import { Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { contentOf, type FileInfo } from '../../shared/files.ts'
import type { EntryType } from '../../shared/types.ts'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { PeekLink } from './peek.tsx'

export interface Shown {
  id: string
  type: Pick<EntryType, 'icon' | 'color'> & { id?: string }
  picture?: FileInfo | undefined
  title: string
  /** The language of its title, when it has none yet in the one the rest is in. */
  titleIn?: string | undefined
  /** The line under its name. */
  line: string
  /** What comes next, if anything. */
  next?: string | undefined
  /** The language the entry opens in. */
  language?: string | undefined
  /** It isn't here yet, such as one that bringing files in would add, so it leads nowhere. */
  unlinked?: boolean | undefined
}

const sizes = {
  small: ['size-5 rounded-[5px]', '[&_svg]:size-3! text-sm'],
  row: ['size-10 rounded-[10px]', '[&_svg]:size-5! text-2xl'],
  peek: ['size-13 rounded-xl', '[&_svg]:size-6! text-3xl'],
  tile: ['aspect-[3/2] w-full', '[&_svg]:size-[30px]! text-4xl'],
  face: [
    'size-[104px] rounded-[20px] max-sm:size-[72px] max-sm:rounded-2xl',
    '[&_svg]:size-11! max-sm:[&_svg]:size-8! text-5xl max-sm:text-4xl',
  ],
}

/** Its first picture, or the icon of its type in the type's color. Only decoration: its name is beside it. */
export function CardPicture({ type, picture, size }: Pick<Shown, 'type' | 'picture'> & { size: keyof typeof sizes }) {
  return (
    <span
      data-slot="card-picture"
      data-tone={type.color}
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-(--tone-soft) ${sizes[size][0]}`}
    >
      {picture ? (
        <img
          src={contentOf(picture.id)}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <TypeIcon
          icon={type.icon}
          color={type.color}
          className={`size-full rounded-none bg-transparent ${sizes[size][1]}`}
        />
      )}
    </span>
  )
}

function Title({
  id,
  type,
  title,
  titleIn,
  language,
  unlinked,
  describedBy,
  className,
}: Shown & { describedBy?: string | undefined; className: string }) {
  const { t } = useTranslation()
  // The whole card leads there. Only the samples in /parts have no entry to preview. A long name takes two lines
  // before it is cut short.
  const look = `line-clamp-2 break-words outline-none after:absolute after:inset-0 focus-visible:underline ${className}`
  if (unlinked)
    return (
      <span data-slot="card-title" lang={titleIn} className={`line-clamp-2 break-words ${className}`}>
        {title || t('entry.untitled')}
      </span>
    )
  if (type.id)
    return (
      <PeekLink
        titleLink
        entry={{ id, type: type.id, title, language }}
        lang={titleIn}
        describedBy={describedBy}
        className={look}
      >
        {title || t('entry.untitled')}
      </PeekLink>
    )
  return (
    <Link
      to="/entries/$id"
      params={{ id }}
      search={language ? { language } : {}}
      viewTransition
      data-slot="card-title"
      lang={titleIn}
      className={look}
    >
      {title || t('entry.untitled')}
    </Link>
  )
}

const Line = ({ line, className }: { line: string; className: string }) => (
  <span data-slot="card-summary" className={`truncate text-muted-foreground ${className}`}>
    {/* Cards stay the same height, also with nothing to say. */}
    {line || ' '}
  </span>
)

function Next({ next, className }: { next: string; className: string }) {
  const { t } = useTranslation()
  return (
    <span data-slot="next" className={`flex min-w-0 items-center gap-1 text-link ${className}`}>
      <ArrowRightIcon aria-hidden className="size-[1.1em] shrink-0" />
      <span className="truncate">
        <span className="sr-only">{t('card.next')} </span>
        {next}
      </span>
    </span>
  )
}

/**
 * A card as one line among others. What "children" say comes below its line, and "end" stands at its end. What its
 * link is "describedBy" is said after its name, such as the keys that move it.
 */
export function CardRow({
  children,
  end,
  describedBy,
  loose,
  ...shown
}: Shown & {
  children?: ReactNode
  end?: ReactNode
  describedBy?: string | undefined
  /** Without an empty line when it has nothing to say, where it isn't one of a column of rows, as on a board. */
  loose?: boolean
}) {
  return (
    <div data-card="row" className="relative flex min-w-0 flex-1 items-center gap-3">
      <CardPicture {...shown} size="row" />
      <span className="flex min-w-0 flex-1 flex-col">
        <Title {...shown} describedBy={describedBy} className="font-medium" />
        {/* What comes next takes the place of a line with nothing to say. */}
        {(shown.line || (!shown.next && !loose)) && <Line line={shown.line} className="text-[13px]" />}
        {shown.next && <Next next={shown.next} className="text-[12.5px]" />}
        {children}
      </span>
      {end}
    </div>
  )
}

/** A card in a grid of them. "Corner" lies on its picture, above the link, such as a box to choose it with. */
export function CardTile({ corner, ...shown }: Shown & { corner?: ReactNode }) {
  return (
    <div
      data-card="tile"
      {...panel(
        'tile',
        'relative flex h-full flex-col overflow-hidden rounded-[11px] p-0 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring',
      )}
    >
      <CardPicture {...shown} size="tile" />
      {corner && <div className="absolute start-2 top-2 z-10 rounded bg-background">{corner}</div>}
      <span className="flex min-w-0 flex-col px-2.5 pt-1.5 pb-2">
        <Title {...shown} className="text-[14.5px] font-semibold" />
        <Line line={shown.line} className="text-[13px]" />
        {shown.next && <Next next={shown.next} className="mt-0.5 text-[12.5px]" />}
      </span>
    </div>
  )
}

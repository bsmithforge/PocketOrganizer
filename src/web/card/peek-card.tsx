// What the card shown while pointing at a link says. Apart, so that it only loads once someone points.

import { useQuery } from '@tanstack/react-query'
import { ArrowRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Entry } from '../../shared/entries.ts'
import type { FileInfo } from '../../shared/files.ts'
import type { Grid } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, useTypes } from '../api.ts'
import { typeIn } from '../entry/languages.tsx'
import { gridKey } from '../sending/read.ts'
import { CardPicture } from './card.tsx'
import type { Peeked } from './peek.tsx'
import { useCard } from './words.ts'

export default function Card({ peeked }: { peeked: Peeked }) {
  const type = useTypes().data?.find(each => each.id === peeked.type)
  const { data: entry } = useQuery({
    queryKey: ['peek', peeked.id, peeked.language],
    queryFn: () =>
      ask<Entry>(`/entries/${peeked.id}${peeked.language ? `?language=${encodeURIComponent(peeked.language)}` : ''}`),
    staleTime: 30_000,
  })
  const { data: grid } = useQuery({
    queryKey: gridKey(peeked.id),
    queryFn: () => ask<Grid>(`/entries/${peeked.id}/releases`),
    enabled: Boolean(type?.sending && entry && !entry.trashed),
  })
  if (!type) return null
  // Until it has come, what the link already knows.
  if (!entry || (type.sending && !entry.trashed && !grid)) return <Face type={type} title={peeked.title} line="" />
  return <Whole type={peeked.language ? typeIn(type, peeked.language) : type} entry={entry} grid={grid} />
}

function Whole({ type, entry, grid }: { type: EntryType; entry: Entry; grid: Grid | undefined }) {
  const { picture, line, said } = useCard(entry, type, { whole: true, grid })
  return (
    <>
      <Face type={type} title={entry.title} titleIn={entry.titleIn} picture={picture} line={line} />
      {said.length > 0 && (
        <p data-slot="next" className="flex gap-1.5 rounded-lg bg-accent px-3 py-2 text-accent-foreground">
          <ArrowRightIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-link" />
          <span>{said.join(' · ')}</span>
        </p>
      )}
    </>
  )
}

function Face({
  type,
  title,
  titleIn,
  picture,
  line,
}: {
  type: EntryType
  title: string
  titleIn?: string | undefined
  picture?: FileInfo | undefined
  line: string
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-3">
      <CardPicture type={type} picture={picture} size="peek" />
      <span className="flex min-w-0 flex-col">
        <span
          data-slot="card-title"
          lang={titleIn}
          className="line-clamp-2 font-heading text-lg leading-tight font-semibold break-words"
        >
          {title || t('entry.untitled')}
        </span>
        {line && (
          <span data-slot="card-summary" className="line-clamp-2 text-muted-foreground">
            {line}
          </span>
        )}
      </span>
    </div>
  )
}

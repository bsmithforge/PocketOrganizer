// The whole card of an entry, while someone points at a link to it or moves to it by keyboard. There is one for
// the whole app, and each link only says which entry it leads to.

import { PreviewCard } from '@base-ui/react/preview-card'
import { Link } from '@tanstack/react-router'
import { lazy, type ReactNode, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { rememberLink, useReturnFocus } from '../list/return.ts'

export type Peeked = Pick<Linked, 'id' | 'type' | 'title'> & { language?: string }

// A slow or failed download should never prevent someone following the link.
function Title({ peeked }: { peeked: Peeked }) {
  const { t } = useTranslation()
  return (
    <span data-slot="card-title" className="truncate">
      {peeked.title || t('entry.untitled')}
    </span>
  )
}

// Load the card during the wait before it opens, including for someone moving by keyboard.
const load = () => import('./peek-card.tsx').catch(() => ({ default: Title }))
const Card = lazy(load)

/** Opens the card of a link from elsewhere, such as Space on a row. */
export const peek = PreviewCard.createHandle<Peeked>()

/** A link to an entry that shows its card. */
export function PeekLink({
  entry,
  className,
  tabIndex,
  lang,
  titleLink,
  describedBy,
  children,
}: {
  entry: Peeked
  className?: string
  tabIndex?: number
  lang?: string
  titleLink?: boolean
  describedBy?: string | undefined
  children: ReactNode
}) {
  return (
    <PreviewCard.Trigger
      handle={peek}
      payload={entry}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') void load()
      }}
      onFocus={() => void load()}
      delay={500}
      render={
        <Link
          to="/entries/$id"
          params={{ id: entry.id }}
          search={entry.language ? { language: entry.language } : {}}
          viewTransition
          onClick={rememberLink}
        />
      }
      data-slot={titleLink ? 'card-title' : undefined}
      lang={lang}
      aria-describedby={describedBy}
      className={className}
      {...(tabIndex === undefined ? {} : { tabIndex })}
    >
      {children}
    </PreviewCard.Trigger>
  )
}

export function Peek() {
  useReturnFocus()
  return (
    <PreviewCard.Root
      handle={peek}
      onOpenChange={(open, details) => {
        // A card that is picked up, dragged or just dropped on a board is being moved, not read.
        if (open && document.querySelector('[data-holding], [data-dragging], [data-arrived] :is(:hover, :focus)'))
          details.cancel()
      }}
    >
      {({ payload }) => (
        <PreviewCard.Portal>
          <PreviewCard.Positioner sideOffset={8} className="isolate z-50 outline-none">
            <PreviewCard.Popup
              data-card="peek"
              className="flex w-75 max-w-[calc(100vw-2rem)] origin-(--transform-origin) flex-col gap-3 rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
            >
              <Suspense fallback={payload && <Title peeked={payload} />}>
                {payload && <Card peeked={payload} />}
              </Suspense>
            </PreviewCard.Popup>
          </PreviewCard.Positioner>
        </PreviewCard.Portal>
      )}
    </PreviewCard.Root>
  )
}

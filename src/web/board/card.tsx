// A card on a board: the one card, as a row, that can be picked up, and the keys that pick it up.

import { cn } from 'cn'
import { type ReactNode, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { CardRow } from '../card/card.tsx'
import { useLine } from '../card/line.ts'
import { useCard } from '../card/words.ts'
import type { Saver } from '../entry/saver.ts'
import { type Named, useColumnsLine } from '../list/parts.ts'
import { panel } from '../parts/panel.tsx'

const unheard = () => () => {}
const nothing = () => undefined

export function BoardCard({
  type,
  entry,
  field,
  lanes,
  columns,
  language,
  chooser,
  choosing,
  canMove,
  describedBy,
  saver,
  small = false,
}: {
  type: EntryType
  entry: ListedEntry
  field: Field
  lanes: string[]
  columns: Named[] | undefined
  language: string | undefined
  /** The box that chooses it, on a full board. The home screen leaves it out, and so leaves out what it needs. */
  chooser?: ReactNode
  choosing: boolean
  canMove: boolean
  describedBy: string | undefined
  saver: Saver | undefined
  /** On the home screen, where lanes are narrow. */
  small?: boolean
}) {
  // A list in another language shows each card in it, so its Next speaks for that language.
  const shown = language ? { ...entry, language } : entry
  const card = useCard(shown, type)
  const line = useLine()
  const columnsLine = useColumnsLine(type)
  const state = useSyncExternalStore(saver?.subscribe ?? unheard, saver?.state ?? nothing)
  // The lane says what the field is, unless its option was removed. Then the card still says what it was.
  const value = entry.values[field.key]
  const said = typeof value === 'string' && lanes.includes(value)
  const text = columns
    ? columnsLine(said ? columns.filter(each => each.ref !== field.id) : columns, entry)
    : line(said ? card.summary.filter(each => each.id !== field.id) : card.summary, shown, type)
  return (
    <div
      {...panel(
        'tile',
        cn(
          'group/card relative flex items-center gap-3 p-2.5 select-none [-webkit-touch-callout:none] has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring in-data-arrived:animate-[arrive_1.6s_ease-out] in-data-held:-rotate-[1.5deg] in-data-held:shadow-md in-data-held:ring-2 in-data-held:ring-ring data-lifted:border-dashed data-lifted:opacity-35 motion-reduce:in-data-held:rotate-0',
          // The name takes two lines, as in a table, and so does what comes next, because lanes are narrow.
          '*:data-[card=row]:static [&_[data-slot=next]]:items-start [&_[data-slot=next]>span]:line-clamp-2 [&_[data-slot=next]>span]:whitespace-normal [&_[data-slot=next]>svg]:mt-0.5',
          canMove && 'cursor-grab [&_[data-slot=card-title]]:cursor-[inherit]',
          // While it moves, the ring says where it is. Its name isn't a link to follow then.
          'in-data-dragging:[&_[data-slot=card-title]]:no-underline in-data-held:[&_[data-slot=card-title]]:no-underline',
          small && 'gap-2.5 p-2',
          state?.draft.clashes[field.id] && 'border-destructive/55',
        ),
      )}
      data-movable={canMove || undefined}
    >
      {chooser && (
        <span
          className={cn(
            'absolute start-1 top-1 z-10 rounded-[3px] bg-background opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100',
            choosing && 'opacity-100',
          )}
        >
          {chooser}
        </span>
      )}
      <CardRow
        type={type}
        id={entry.id}
        title={entry.title}
        titleIn={entry.titleIn}
        language={language}
        line={text}
        picture={card.picture}
        next={card.said[0]}
        describedBy={describedBy}
        loose
      />
    </div>
  )
}

/** The keys that move a card. On the home screen of a phone, those of a card picked up cover the name of the board. */
export function KeysHint({ held, spots, small = false }: { held: boolean; spots: boolean; small?: boolean }) {
  const { t } = useTranslation()
  const key = 'rounded border bg-background px-1 font-sans text-[11.5px] leading-4 text-foreground'
  return (
    <span
      aria-hidden
      data-slot="board-keys"
      className={cn(
        // On a phone it takes two lines rather than running off the screen.
        'pointer-events-none flex max-w-full shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 rounded-full border bg-popover px-2 text-xs leading-[18px] whitespace-nowrap text-muted-foreground max-sm:rounded-xl max-sm:py-0.5',
        !held && 'ms-auto',
        held && small && 'max-sm:absolute max-sm:inset-x-2 max-sm:top-2 max-sm:z-10 max-sm:py-1',
      )}
    >
      {held ? (
        <>
          <kbd className={key}>←</kbd>
          <kbd className={key}>→</kbd> {t('board.choosesLane')} ·{' '}
          {spots && (
            <>
              <kbd className={key}>↑</kbd>
              <kbd className={key}>↓</kbd> {t('board.choosesSpot')} ·{' '}
            </>
          )}
          <kbd className={key}>{t('board.space')}</kbd> {t('board.dropsIt')}
        </>
      ) : (
        <>
          <kbd className={key}>{t('board.space')}</kbd> {t('board.picksUp')}
        </>
      )}
    </span>
  )
}

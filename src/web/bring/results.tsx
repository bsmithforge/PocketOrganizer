// The cards of what bringing something in would do: what is new, changed, missing, can't be read and is the same, and
// what isn't brought in.

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImportCard, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { panel } from '../parts/panel.tsx'
import { Switch } from '../parts/switch.tsx'
import { Notes, Row, Tile, typeFor } from './cards.tsx'
import { ChangedCard } from './changed.tsx'
import type { Choices } from './said.ts'
import { Section } from './section.tsx'

export type Sections = 'added' | 'changed' | 'missing' | 'unreadable' | 'same'

interface Props {
  id: string
  name: string
  preview: ImportPreview
  types: EntryType[]
  total: Record<Sections, number>
  inSection: (section: Sections) => ImportCard[]
  /** Asks for more cards until the section has this many. */
  want: (section: Sections, count: number) => void
  isShort: boolean
  isAtEnd: boolean
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
  noun: (count: number) => string
}

export function Results({
  id,
  name,
  preview,
  types,
  total,
  inSection,
  want,
  isShort,
  isAtEnd,
  choices,
  onChoose,
  noun,
}: Props) {
  const { t } = useTranslation()
  const [isSameShown, setSameShown] = useState(false)
  const { counts } = preview
  const of = { types, made: preview.types }
  const showMore = (section: Sections) => {
    const has = inSection(section).length
    if (has >= total[section] || isAtEnd) return null
    return (
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={isShort}
        onClick={() => want(section, has + 1)}
      >
        {t(section === 'same' && !has ? 'bring.showThem' : 'bring.showMore')}
      </Button>
    )
  }
  const notBrought = preview.stays
  const changedCards = inSection('changed')
  const same = inSection('same')
  const missing = inSection('missing')
  const unreadable = inSection('unreadable')
  const trash = choices.trash
  const marked = counts.changed + counts.same + counts.missing > 0

  return (
    <>
      {counts.added > 0 && (
        <Section id={`${id}-added`} title={t('bring.new')} count={counts.added}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
            {inSection('added').map(card => (
              <li key={card.path}>
                <Tile
                  card={card}
                  of={of}
                  {...(marked
                    ? { corner: <span className="block px-1.5 py-0.5 text-xs font-medium">{t('bring.new')}</span> }
                    : {})}
                />
              </li>
            ))}
          </ul>
          {showMore('added')}
        </Section>
      )}

      {total.changed > 0 && (
        <Section id={`${id}-changed`} title={t('bring.changed')} count={total.changed}>
          <ul className="flex flex-col gap-3">
            {changedCards.map(card => {
              const { type } = typeFor(of, card)
              return type && <ChangedCard key={card.path} card={card} type={type} of={of} choices={choices} />
            })}
          </ul>
          {showMore('changed')}
        </Section>
      )}

      {counts.missing > 0 && (
        <Section id={`${id}-missing`} title={t('bring.missing', { name })} count={counts.missing}>
          <p className="text-muted-foreground">{t('bring.missingHint')}</p>
          <ul {...panel('list')}>
            {missing.map(card => (
              <li key={card.path} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                <span className="flex min-w-0 flex-1 basis-48">
                  <Row card={card} of={of} />
                </span>
                {/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is inside */}
                <label className="flex items-center gap-2">
                  <Switch
                    aria-label={t('bring.trashNamed', { name: card.title })}
                    checked={trash.includes(card.path)}
                    onCheckedChange={on =>
                      onChoose(had => ({
                        ...had,
                        trash: on ? [...had.trash, card.path] : had.trash.filter(path => path !== card.path),
                      }))
                    }
                  />
                  {t('bring.trash')}
                </label>
              </li>
            ))}
          </ul>
          {showMore('missing')}
        </Section>
      )}

      {counts.unreadable > 0 && (
        <Section id={`${id}-unreadable`} title={t('bring.unreadable')} count={counts.unreadable}>
          <p className="text-muted-foreground">{t('bring.unreadableHint')}</p>
          <ul {...panel('list')}>
            {unreadable.map(card => (
              <li key={card.path} className="flex flex-col gap-1 px-3 py-2">
                <span className="font-medium break-all">{card.path}</span>
                {card.mistakes?.map((each, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
                  <span key={i} className="flex gap-3 break-words">
                    {each.line && (
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {t('bring.line', { line: each.line })}
                      </span>
                    )}
                    <span className="min-w-0">{each.message}</span>
                  </span>
                ))}
              </li>
            ))}
          </ul>
          {showMore('unreadable')}
        </Section>
      )}

      {counts.same > 0 && (
        <Section id={`${id}-same`} title={t('bring.same')} count={counts.same}>
          <p className="text-muted-foreground">
            {t('bring.sameHint', { count: counts.same, one: noun(1), many: noun(counts.same) })}
          </p>
          {isSameShown ? (
            <>
              <ul {...panel('list')}>
                {same.map(card => (
                  <li key={card.path} className="flex px-3 py-2">
                    <Row card={card} of={of}>
                      <Notes card={card} />
                    </Row>
                  </li>
                ))}
              </ul>
              {showMore('same')}
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setSameShown(true)
                want('same', 1)
              }}
            >
              {t('bring.showThem')}
            </Button>
          )}
        </Section>
      )}

      {notBrought.length > 0 && (
        <Section id={`${id}-others`} title={t('bring.others')} count={notBrought.length}>
          <p className="text-muted-foreground">{t('bring.othersHint')}</p>
          <ul className="flex flex-col gap-1">
            {notBrought.map(each => (
              <li key={each} className="break-all">
                {each}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

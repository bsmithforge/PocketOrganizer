// The entries that are here and would change: those that wait for a choice, and the rest.

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImportCard, ImportType } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { Field, FieldContent, FieldLabel } from '../parts/field.tsx'
import { panel } from '../parts/panel.tsx'
import { RadioGroup, RadioGroupItem } from '../parts/radio-group.tsx'
import { Notes, Row, useChanges } from './cards.tsx'
import { type Choices, clashesOf, fieldIn, keptOf } from './said.ts'

interface Props {
  card: ImportCard
  type: EntryType
  of: { types: EntryType[]; made: ImportType[] }
}

function Plain({ card, type }: Pick<Props, 'card' | 'type'>) {
  const row = useChanges(card, type)
  const changes = card.changes?.filter(each => !each.clash) ?? []
  if (!changes.length) return null
  return (
    <ul className="divide-y">
      {changes.map((change, i) => {
        const { label, body, sub } = row(change)
        return (
          // Two files of one entry can change the same part, so the part alone doesn't tell them apart.
          // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
          <li key={i} className="grid gap-1 py-2 sm:grid-cols-[11rem_1fr] sm:gap-4">
            <div className="text-muted-foreground">{label}</div>
            <div className="min-w-0 break-words">
              {body}
              {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function ChangedCard({ card, type, of }: Props) {
  return (
    <li {...panel('box', 'flex flex-col gap-2')}>
      <Row card={card} of={of}>
        <Notes card={card} />
      </Row>
      <div className="sm:ps-13">
        <Plain card={card} type={type} />
      </div>
    </li>
  )
}

export function ClashCard({
  card,
  type,
  of,
  choices,
  onKeep,
}: Props & { choices: Choices; onKeep: (file: string, part: string, side: 'file' | 'here') => void }) {
  const { t } = useTranslation()
  const id = useId()
  const row = useChanges(card, type)
  const waiting = clashesOf(card).some(each => !keptOf(choices, card, each))
  return (
    <li {...panel('box', `flex flex-col gap-3 ${waiting ? 'border-destructive/40' : ''}`)}>
      <Row card={card} of={of}>
        <Notes card={card} />
      </Row>
      {clashesOf(card).map((change, i) => {
        const { name, was, becomes, isValue } = row(change)
        const asked = t('bring.changedBoth', { field: fieldIn(t, card, change, name) })
        return (
          <RadioGroup
            // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
            key={i}
            aria-label={`${card.title}: ${asked}`}
            className="gap-2 sm:ps-13"
            value={keptOf(choices, card, change) ?? null}
            onValueChange={side => onKeep(change.file ?? card.path, change.part, side as 'file' | 'here')}
          >
            <p>{asked}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['file', 'here'] as const).map(side => (
                <FieldLabel key={side} htmlFor={`${id}-${i}-${side}`}>
                  <Field orientation="horizontal">
                    <FieldContent className="min-w-0">
                      <span className="text-xs text-muted-foreground">
                        {t(side === 'file' ? 'bring.theFile' : 'bring.here')}
                      </span>
                      <span className="font-medium break-words">{side === 'file' ? becomes : was}</span>
                    </FieldContent>
                    <RadioGroupItem id={`${id}-${i}-${side}`} value={side} />
                  </Field>
                </FieldLabel>
              ))}
            </div>
            {isValue && <p className="text-xs text-muted-foreground">{t('bring.notKept', { name: card.title })}</p>}
          </RadioGroup>
        )
      })}
      <div className="sm:ps-13">
        <Plain card={card} type={type} />
      </div>
    </li>
  )
}

// The entries on the page that shows what bringing files in would do, each with the app's own card. Nothing on them
// leads anywhere, so that a press doesn't lose what was chosen.

import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { FileChange } from '../../shared/as-file.ts'
import { summaryOf } from '../../shared/cards.ts'
import type { Entry } from '../../shared/entries.ts'
import type { ImportCard, ImportType } from '../../shared/imports.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { CardRow, CardTile, type Shown } from '../card/card.tsx'
import { cardOf } from '../card/content.ts'
import { useLine } from '../card/line.ts'
import { useChangeRow } from '../entry/file-changes.tsx'
import { useMe } from '../screens/shell.tsx'

/** What a card shows of an entry, here or coming. */
function useShown() {
  const { timeZone } = useMe()
  const line = useLine()
  return (card: ImportCard, type: EntryType | undefined, made: ImportType | undefined): Shown => {
    const shown: Shown = {
      id: card.entry ?? card.path,
      // One that would be made looks as it will. A type that nothing is known of has a plain page.
      type: { icon: type?.icon ?? made?.icon ?? 'file-text', color: type?.color ?? made?.color ?? 'blue' },
      title: card.title,
      line: '',
      unlinked: true,
    }
    if (type && card.card) {
      const found = cardOf(card.card, type, { zone: timeZone, listed: true })
      return { ...shown, picture: found.picture, line: line(found.summary, card.card, type) }
    }
    // The fields of one that would be made have no IDs yet, so their keys stand for them, as its dates name them.
    const typed =
      type ??
      (made?.fields && {
        fields: made.fields.map(each => ({ ...each, id: each.key }) as Field),
        dates: made.dates!,
        language: made.language!,
      })
    if (!typed) return { ...shown, line: made ? '' : card.path }
    // A new one has only its values, and the names of what it links to. Its files aren't here yet, so they can't be
    // said.
    const values = (card.values ?? {}) as Entry['values']
    const fields = summaryOf({ values }, typed).filter(each => !['file', 'rich_text'].includes(each.kind))
    return { ...shown, line: line(fields, { values, linked: card.linked ?? [], files: [], extra: [] }, typed) }
  }
}

interface Of {
  types: EntryType[]
  made: ImportType[]
}

/** The type of a card here, and what the preview says of it. */
export function typeFor({ types, made }: Of, card: ImportCard) {
  const said = made.find(each => each.key === card.type)
  return { type: types.find(each => each.id === said?.id), said }
}

export function Row({ card, of, end, children }: { card: ImportCard; of: Of; end?: ReactNode; children?: ReactNode }) {
  const shown = useShown()
  const { type, said } = typeFor(of, card)
  return (
    <CardRow {...shown(card, type, said)} end={end}>
      {children}
    </CardRow>
  )
}

export function Tile({ card, of, corner }: { card: ImportCard; of: Of; corner?: ReactNode }) {
  const shown = useShown()
  const { type, said } = typeFor(of, card)
  return <CardTile {...shown(card, type, said)} corner={corner} />
}

/** What the card itself says beside what it changes, such as a file that doesn't say which copy it was made from. */
export const Notes = ({ card }: { card: ImportCard }) =>
  card.notices?.map(each => (
    <p key={each} className="text-xs text-muted-foreground">
      {each}
    </p>
  ))

/** Says each change to one entry. The preview names everything that it links to. */
export function useChanges(card: ImportCard, type: EntryType) {
  const { t } = useTranslation()
  const linked = [...(card.linked ?? []), ...(card.card?.linked ?? [])]
  const row = useChangeRow(type, { extra: card.card?.extra ?? [], linked })
  return (change: FileChange) => {
    const shown = row(change)
    const kind =
      change.about === 'value'
        ? type.fields.find(each => each.key === change.field)?.kind
        : change.about === 'extra'
          ? (change.becomes ?? change.was)?.kind
          : undefined
    // Files that aren't here yet can't be shown, so only how many there are is said.
    if (kind === 'file' && (change.about === 'value' || change.about === 'extra')) {
      const count = (value: unknown) => t('bring.fileCount', { count: Array.isArray(value) ? value.length : 0 })
      const [was, becomes] =
        change.about === 'value' ? [change.was, change.becomes] : [change.was?.value, change.becomes?.value]
      return {
        ...shown,
        was: count(was),
        becomes: count(becomes),
        body: `${count(was)} → ${count(becomes)}`,
      }
    }
    const added = (change.about === 'log' || change.about === 'sent') && !change.was
    return added ? { ...shown, sub: t('bring.addedAsYours') } : shown
  }
}

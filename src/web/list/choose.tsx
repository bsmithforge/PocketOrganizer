// The boxes that choose entries of a list, to do the same to all of them. A board has them too, so they stand apart
// from the table.

import { useTranslation } from 'react-i18next'
import { type ListedEntry, mostAtOnce } from '../../shared/entries.ts'
import type { Choice } from './several.tsx'

export function Choose({ choice, entry }: { choice: Choice; entry: ListedEntry }) {
  const { t } = useTranslation()
  return (
    <input
      type="checkbox"
      // Above the link that covers the row or tile.
      className="relative z-10 block size-4 accent-primary"
      aria-label={t('several.choose', { name: entry.title || t('entry.untitled') })}
      checked={choice.chosen.has(entry.id)}
      readOnly
      onClick={event => choice.onToggle(entry.id, event.shiftKey)}
    />
  )
}

/** Chooses every entry that is shown, up to as many as can be changed at once, or none. */
export function ChooseAll({ choice, items }: { choice: Choice; items: ListedEntry[] }) {
  const { t } = useTranslation()
  const shown = new Set(items.map(each => each.id)).size
  const { size } = choice.chosen
  const isAll = size > 0 && size === Math.min(shown, mostAtOnce)
  return (
    <input
      id="choose-shown"
      type="checkbox"
      className="block size-4 accent-primary"
      aria-label={t('several.chooseAll')}
      checked={isAll}
      ref={node => {
        if (node) node.indeterminate = size > 0 && !isAll
      }}
      onChange={() => choice.onAll(!isAll)}
    />
  )
}

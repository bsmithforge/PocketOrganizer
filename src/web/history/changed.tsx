// The value of a field in one version, with what is different from the one before marked in it.

import { MinusIcon, PlusIcon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { same } from '../../shared/same.ts'
import { Value } from '../entry/value.tsx'
import type { Kindly } from '../entry/words.ts'
import { Formatted } from '../write/formatted.tsx'
import { compareLists, compareWords, type How } from './compare.ts'
import { Mark } from './mark.tsx'

/** Something on its own line, with a sign that doesn't depend on seeing colors. */
function Line({ how, children }: { how: How; children: ReactNode }) {
  const { t } = useTranslation()
  const Sign = how === 'added' ? PlusIcon : MinusIcon
  return (
    <div className="flex items-start gap-2">
      <Sign
        role="img"
        aria-label={t(how === 'added' ? 'history.added' : 'history.removed')}
        className={`mt-1 size-4 shrink-0 ${how === 'added' ? 'text-added' : 'text-destructive'}`}
      />
      <div
        className={`min-w-0 ${how === 'removed' ? 'line-through decoration-destructive [&_img]:opacity-50 [&>span]:line-through [&>span]:decoration-destructive' : ''}`}
      >
        {children}
      </div>
    </div>
  )
}

/** The value of a field, with what it said before beside it. Texts are compared word by word. */
export function Changed({ field, was, now, linked }: { field: Kindly; was: unknown; now: unknown; linked: Linked[] }) {
  const value = (value: unknown) => <Value field={field} value={value} linked={linked} />
  if (same(was, now)) return value(now)
  switch (field.kind) {
    case 'rich_text':
      return <Formatted text={String(now ?? '')} was={String(was ?? '')} linked={linked} />
    case 'text':
    case 'long_text':
      return (
        <p className="max-w-prose break-words whitespace-pre-wrap">
          {compareWords(String(was ?? ''), String(now ?? '')).map(({ how, text }, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
            <Fragment key={i}>{how ? <Mark how={how}>{text}</Mark> : text}</Fragment>
          ))}
        </p>
      )
    case 'choices':
    case 'tags':
    case 'link':
    case 'file':
      return (
        <div className="flex flex-col gap-2">
          {compareLists((was ?? []) as string[], (now ?? []) as string[], each => each).map(
            ({ same, removed, added }, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: nothing here moves
              <div key={i} className="contents">
                {same.length > 0 && value(same)}
                {removed.length > 0 && <Line how="removed">{value(removed)}</Line>}
                {added.length > 0 && <Line how="added">{value(added)}</Line>}
              </div>
            ),
          )}
        </div>
      )
    default:
      return (
        <div className="flex flex-col gap-1">
          {!isEmpty(was) && <Line how="removed">{value(was)}</Line>}
          {!isEmpty(now) && <Line how="added">{value(now)}</Line>}
        </div>
      )
  }
}

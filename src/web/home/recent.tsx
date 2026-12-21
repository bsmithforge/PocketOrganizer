// What changed lately, and who did it.

import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { HistoryIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RecentChange } from '../../shared/home.ts'
import type { List } from '../../shared/people.ts'
import { ask, useTypes } from '../api.ts'
import { PeekLink } from '../card/peek.tsx'
import { ProblemText } from '../parts/form.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { formatAgo, formatTime } from '../text/format.ts'
import { Frame, lead, line, Waiting } from './frame.tsx'

export function RecentWidget() {
  const { t } = useTranslation()
  const { data: types = [] } = useTypes()
  const { data, error } = useQuery({
    queryKey: ['entries', 'recent'],
    queryFn: () => ask<List<RecentChange>>('/recent'),
  })
  return (
    <Frame
      kind="recent"
      icon={<HistoryIcon aria-hidden className="m-1 size-4 text-muted-foreground" />}
      title={t('home.recent')}
    >
      {error && !data ? (
        <div className="px-4">
          <ProblemText error={error} />
        </div>
      ) : !data ? (
        <Waiting lines={5} />
      ) : data.items.length ? (
        <ul>
          {data.items.map(({ id, title, type: typeId, action, by, at }) => {
            const type = types.find(each => each.id === typeId)
            return (
              <li key={id} data-slot="line" className={line}>
                {type && <TypeIcon {...type} className="size-5 shrink-0 rounded" />}
                <PeekLink entry={{ id, type: typeId, title }} className={lead}>
                  {title || t('entry.untitled')}
                </PeekLink>
                <span className="flex max-w-3/5 min-w-0 gap-1">
                  <span className="truncate">{t(`home.did.${action}`, { name: by.name })}</span>
                  <time dateTime={at} title={formatTime(at)} className="shrink-0">
                    {formatAgo(at)}
                  </time>
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-4 text-muted-foreground">{t('home.nothingRecent')}</p>
      )}
      {data && data.items.length > 0 && (
        <Link to="/activity" className="self-start px-4 text-link hover:underline">
          {t('home.allActivity')}
        </Link>
      )}
    </Frame>
  )
}

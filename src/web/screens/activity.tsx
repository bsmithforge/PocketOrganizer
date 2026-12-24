// Who did what, the newest first.

import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { SettingsIcon, UserIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type ActivityItem, type Subject, signInDays, subjects } from '../../shared/activity.ts'
import { useTypes } from '../api.ts'
import { lead, line } from '../home/frame.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { panel } from '../parts/panel.tsx'
import { Select } from '../parts/select.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { formatClock, formatDate, formatList, formatTime } from '../text/format.ts'
import { Page, useMe } from './shell.tsx'

export interface ActivityAddress {
  about?: Subject
  /** The ID of a person. */
  by?: string
}

export function ActivityScreen() {
  const { t } = useTranslation()
  const { access } = useMe()
  const { about, by } = useSearch({ from: '/inside/activity' })
  const navigate = useNavigate()
  const go = (search: ActivityAddress) => navigate({ to: '/activity', search, replace: true })
  const query = new URLSearchParams({ ...(about ? { about } : {}), ...(by ? { by } : {}) })
  const list = useList<ActivityItem>('activity', `/activity?${query}`, true, true)
  const may = { entries: true, types: true, people: can(access, 'people'), settings: can(access, 'settings') }
  const days = Map.groupBy(list.items ?? [], each => formatDate(each.at))
  return (
    <Page title={t('activity.title')}>
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label={t('activity.about')}
          className="w-auto"
          value={about ?? ''}
          onChange={({ target }) =>
            go({ ...(target.value ? { about: target.value as Subject } : {}), ...(by ? { by } : {}) })
          }
        >
          <option value="">{t('activity.everything')}</option>
          {subjects
            .filter(each => may[each])
            .map(each => (
              <option key={each} value={each}>
                {t(`activity.subjects.${each}`)}
              </option>
            ))}
        </Select>
        {by && (
          <Button variant="outline" onClick={() => go(about ? { about } : {})}>
            {t('activity.byEveryone')}
          </Button>
        )}
      </div>
      <ProblemText error={list.error} />
      {list.items?.length === 0 && <p className="text-muted-foreground">{t('activity.nothing')}</p>}
      {[...days].map(([day, items]) => (
        <section key={day} className="flex flex-col gap-3">
          <h2 className="font-medium">{day}</h2>
          <ul {...panel('list', 'divide-y-0 py-2 text-sm')}>
            {items.map(each => (
              <Happened key={each.id} item={each} />
            ))}
          </ul>
        </section>
      ))}
      <ShowMore list={list} />
      {may.people && <p className="text-sm text-muted-foreground">{t('activity.kept', { count: signInDays })}</p>}
    </Page>
  )
}

function Happened({ item }: { item: ActivityItem }) {
  const { t } = useTranslation()
  const { data: types = [] } = useTypes()
  const { action, at, by, entry, person, email, changed = [] } = item
  const type = types.find(each => each.id === (entry?.type ?? item.type))
  const name = by?.name ?? t('activity.nobody')
  const settings = changed.map(each => t(`activity.settings.${each}` as 'activity.settings.name'))
  // Whoever signs in, or changes their own password, did it to nobody else.
  const about = person ?? (entry || type || email || action === 'settings_changed' ? undefined : by)
  const key =
    !by && action === 'entry_deleted' ? 'activity.did.entry_deleted_late' : (`activity.did.${action}` as const)
  return (
    <li className={line}>
      {type ? (
        <TypeIcon icon={type.icon} color={type.color} className="size-5 shrink-0 rounded" />
      ) : action === 'settings_changed' ? (
        <SettingsIcon aria-hidden className="mx-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <UserIcon aria-hidden className="mx-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <About item={item} type={type} about={about} />
      <span className="flex max-w-3/5 min-w-0 gap-2">
        <span className="truncate">{t(key, { name, what: formatList(settings) })}</span>
        <time dateTime={at} title={formatTime(at)} className="shrink-0 tabular-nums">
          {formatClock(at)}
        </time>
      </span>
    </li>
  )
}

/** What it happened to, which leads there if it still exists. */
function About({
  item: { action, entry, email },
  type,
  about,
}: {
  item: ActivityItem
  type: { id: string; key: string; plural: string } | undefined
  about: { id: string; name: string } | null | undefined
}) {
  const { t } = useTranslation()
  const { access } = useMe()
  if (entry)
    return (
      <Link to="/entries/$id" params={{ id: entry.id }} className={lead}>
        {entry.title || t('entry.untitled')}
      </Link>
    )
  if (type)
    return (
      <Link to="/t/$key" params={{ key: type.key }} className={lead}>
        {type.plural}
      </Link>
    )
  if (action === 'settings_changed')
    return (
      <Link to="/settings" className={lead}>
        {t('settings.title')}
      </Link>
    )
  if (about && action !== 'person_removed' && can(access, 'people'))
    return (
      <Link to="/members/$id" params={{ id: about.id }} className={lead}>
        {about.name}
      </Link>
    )
  return <span className="min-w-0 flex-1 truncate">{about?.name ?? email ?? t('activity.gone')}</span>
}

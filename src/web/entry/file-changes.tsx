// How each change that a file makes is said: what it is about, what it was and what it becomes.

import { ArrowRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { FileCell, FileChange, FileItem } from '../../shared/as-file.ts'
import type { Entry } from '../../shared/entries.ts'
import { isDay, momentAt } from '../../shared/fields/date.ts'
import type { EntryType } from '../../shared/types.ts'
import { Changed } from '../history/changed.tsx'
import { compareWords } from '../history/compare.ts'
import { useMe } from '../screens/shell.tsx'
import { planText } from '../sending/label.ts'
import { useChannels } from '../sending/read.ts'
import { formatDay, formatMoment, inSentence, languageName } from '../text/format.ts'
import { Value } from './value.tsx'
import { type Kindly, useWords } from './words.ts'

function fileWhen(at: string, zone: string) {
  if (isDay(at)) return formatDay(at)
  const [day, time, own = zone] = at.split(' ')
  if (!day || !time) return at
  return formatMoment({ at: momentAt(`${day} ${time}`, own), zone: own }, zone)
}

/**
 * Says how one change a file makes looks: what it is about, what it was and what it becomes. The same for one file and
 * for many brought in at once.
 */
export function useChangeRow(
  type: EntryType,
  { extra, linked, unnamed }: Pick<Entry, 'extra' | 'linked'> & { unnamed?: string },
) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const words = useWords()
  const { data: channels = [] } = useChannels()
  const badge = (code: string | undefined) =>
    code && (
      <span className="ms-1.5 rounded-full border px-1.5 py-px text-xs whitespace-nowrap text-muted-foreground">
        {languageName(code)}
      </span>
    )
  const fieldOf = (key: string | undefined) =>
    type.fields.find(each => each.key === key) ?? extra.find(each => each.id === key)
  const value = (field: Kindly, shown: unknown) =>
    shown === undefined || shown === null ? (
      <span className="text-muted-foreground">{t('fromFile.empty')}</span>
    ) : (
      <Value field={field} value={shown} linked={linked} {...(unnamed ? { unnamed } : {})} />
    )
  /** Texts that keep some of their words are compared word by word. Anything else is struck out and then given. */
  const between = (field: Kindly, was: unknown, becomes: unknown): ReactNode => {
    const isText =
      field.kind === 'rich_text' ||
      ((field.kind === 'text' || field.kind === 'long_text') &&
        compareWords(String(was ?? ''), String(becomes ?? '')).some(part => !part.how && part.text.trim()))
    if (isText && was !== undefined && becomes !== undefined)
      return (
        <div className="max-h-60 overflow-y-auto">
          <Changed field={field} was={was} now={becomes} linked={linked} />
        </div>
      )
    return (
      <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
        {was !== undefined && <del className="max-h-60 overflow-y-auto">{value(field, was)}</del>}
        {was !== undefined && <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        {becomes === undefined ? (
          value(field, null)
        ) : (
          <ins className="max-h-60 overflow-y-auto">{value(field, becomes)}</ins>
        )}
      </span>
    )
  }
  const item = (each: FileItem | undefined) => {
    if (!each) return undefined
    const field = fieldOf(each.field)
    const said = field ? `${field.name}: ${words(field, each.value, linked)}` : each.text
    return `${fileWhen(each.at, timeZone)} · ${said}`
  }
  const cell = (each: FileCell | undefined) => {
    if (!each) return undefined
    const planned = each.planned
      ? isDay(each.planned)
        ? { day: each.planned }
        : { day: each.planned.slice(0, 10), at: momentAt(each.planned.slice(0, 16), timeZone) }
      : undefined
    const said = !each.going
      ? t('sending.not_going')
      : planned
        ? t('sending.planned', { day: planText(planned, timeZone, t) })
        : t('sending.to_do')
    const label = each.hold ? t('sending.onHold', { label: said }) : said
    return each.text ? `${label} · ${each.text}` : label
  }
  const plainly = (was: string | undefined, becomes: string | undefined) => (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      {was !== undefined && <del>{was}</del>}
      {was !== undefined && becomes !== undefined && (
        <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      )}
      {becomes !== undefined && <ins>{becomes}</ins>}
    </span>
  )
  return (change: FileChange) => {
    const own = badge(change.language)
    switch (change.about) {
      case 'value': {
        const field = type.fields.find(each => each.key === change.field) ?? {
          kind: 'text' as const,
          name: change.field,
          options: [],
        }
        return {
          name: field.name,
          label: (
            <>
              {field.name}
              {own}
            </>
          ),
          was: value(field, change.was),
          becomes: value(field, change.becomes),
          isValue: true,
          body: between(field, change.was, change.becomes),
          sub: change.running
            ? t('fromFile.running', { name: inSentence(field.name) })
            : change.everyLanguage
              ? t('fromFile.everyLanguage')
              : undefined,
        }
      }
      case 'extra': {
        const field = { kind: (change.becomes ?? change.was)!.kind, unit: (change.becomes ?? change.was)!.unit }
        return {
          name: change.name,
          label: change.name,
          was: value(field, change.was?.value),
          becomes: value(field, change.becomes?.value),
          isValue: true,
          body: between(field, change.was?.value, change.becomes ? (change.becomes.value ?? null) : undefined),
          sub: undefined,
        }
      }
      case 'log':
        return {
          name: t('story.title'),
          label: t('story.title'),
          was: item(change.was),
          becomes: item(change.becomes),
          isValue: false,
          body: plainly(item(change.was), item(change.becomes)),
          sub: change.was ? (change.becomes ? undefined : t('fromFile.removed')) : t('fromFile.added'),
        }
      case 'release':
      case 'sent': {
        const channel = channels.find(each => each.id === change.channel)
        const name = channel?.name ?? ''
        const shown =
          change.about === 'release'
            ? { was: cell(change.was), becomes: cell(change.becomes) }
            : {
                was: undefined,
                becomes:
                  change.becomes &&
                  t('fromFile.sent', {
                    when: formatMoment({ at: change.becomes.at, zone: timeZone }, timeZone),
                  }),
              }
        return {
          name,
          label: (
            <>
              {name}
              {own}
            </>
          ),
          ...shown,
          isValue: false,
          body: plainly(shown.was, shown.becomes),
          sub: change.about === 'sent' ? (change.becomes?.link ?? undefined) : undefined,
        }
      }
    }
  }
}

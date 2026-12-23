// biome-ignore-all lint/a11y/noRedundantRoles: browsers forget what a table is once it is shown in another way
// biome-ignore-all lint/a11y/useSemanticElements: for the same reason
// A list has the same groups, order and selection in both displays.

import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react'
import { Fragment, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { type ListedEntry, mostAtOnce } from '../../shared/entries.ts'
import { canPlan, untouched } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import type { Group, GroupValue, Order, Shape } from '../../shared/views.ts'
import { cellOf } from '../../shared/views.ts'
import { CardPicture, CardTile } from '../card/card.tsx'
import { pictureOf } from '../card/content.ts'
import { PeekLink, peek } from '../card/peek.tsx'
import { useCard } from '../card/words.ts'
import { panel } from '../parts/panel.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatMonth, languageName } from '../text/format.ts'
import { ChannelCell } from './channel-cell.tsx'
import { changesInPlace } from './in-place.ts'
import { InlineValue, isDated } from './inline.tsx'
import { findPart, type Named, startingColumns, useCell } from './parts.ts'
import type { Choice } from './several.tsx'

interface Props {
  /** Lets entries be chosen, to do the same to all of them. */
  choice?: Choice | undefined
  type: EntryType
  parts: Named[]
  shape: Shape
  onSort: (sort: Order[]) => void
  items: ListedEntry[]
  groups: Group[]
  label: string
  /** The language the list is shown in, unless it is the first of its type. */
  language?: string | undefined
}

export function EntryList({ choice, type, parts, shape, onSort, items, groups, label, language }: Props) {
  const { t } = useTranslation()
  const { access } = useMe()
  const cell = useCell(type)
  const groupName = useGroupName(parts, shape, cell)
  const title = parts.find(each => each.title)!
  const columns = (shape.columns ?? startingColumns(type, parts, language)).flatMap(ref => findPart(parts, ref) ?? [])
  const all = [title, ...columns]

  const sections: { value: GroupValue | undefined; items: ListedEntry[] }[] = []
  for (const item of items) {
    const last = sections.at(-1)
    if (last && last.value === item.group) last.items.push(item)
    else sections.push({ value: item.group, items: [item] })
  }
  const heading = (value: GroupValue, first: ListedEntry) => (
    <>
      {groupName(value, first)}{' '}
      <span className="ms-1 font-normal text-muted-foreground">
        {groups.find(each => each.value === value)?.entries}
      </span>
    </>
  )
  if (shape.display === 'cards')
    return (
      <>
        {choice && (
          <label htmlFor="choose-shown" className="flex items-center gap-2 self-start text-sm">
            <ChooseAll choice={choice} items={items} />
            {t('several.chooseAll')}
          </label>
        )}
        <ul
          aria-label={label}
          onKeyDown={peekOnSpace}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,156px),1fr))] gap-2.5 max-sm:grid-cols-2"
        >
          {sections.map(({ value, items }) => (
            <Fragment key={JSON.stringify(value ?? null)}>
              {value !== undefined && (
                <li className="col-span-full pt-2">
                  <h2 className="font-medium">{heading(value, items[0]!)}</h2>
                </li>
              )}
              {items.map(entry => (
                <li key={entry.id} className="min-w-0" data-chosen={choice?.chosen.has(entry.id) || undefined}>
                  <Tile
                    type={type}
                    entry={entry}
                    language={language}
                    choice={choice}
                    line={
                      shape.columns
                        ? columns
                            .map(part => {
                              const text = cell(part, entry)
                              return text && part.kind === 'cell'
                                ? `${t('list.nameOf', { name: part.name })} ${text}`
                                : text
                            })
                            .filter(Boolean)
                            .join(' · ')
                        : undefined
                    }
                  />
                </li>
              ))}
            </Fragment>
          ))}
        </ul>
      </>
    )
  return (
    <div {...panel('box', 'overflow-x-auto p-0')}>
      <table
        data-slot="table"
        role="table"
        aria-label={label}
        className="w-full text-sm max-sm:block"
        onKeyDown={peekOnSpace}
      >
        <thead role="rowgroup" className="max-sm:sr-only">
          <tr role="row" className="border-b">
            {choice && (
              <th role="columnheader" scope="col" className="w-px py-2.5 ps-4 pe-2 max-sm:hidden">
                <ChooseAll choice={choice} items={items} />
              </th>
            )}
            {all.map(part => (
              <Heading key={part.ref} part={part} sort={shape.sort} onSort={onSort} />
            ))}
          </tr>
        </thead>
        {sections.map(({ value, items }) => (
          <tbody key={JSON.stringify(value ?? null)} role="rowgroup" className="max-sm:block">
            {value !== undefined && (
              <tr role="row" className="border-b bg-muted/50 max-sm:block">
                <th
                  role="rowheader"
                  scope="rowgroup"
                  colSpan={all.length + (choice ? 1 : 0)}
                  className="px-4 py-2 text-start font-medium max-sm:block"
                >
                  {heading(value, items[0]!)}
                </th>
              </tr>
            )}
            {items.map(entry => (
              <tr
                key={entry.id}
                data-slot="line"
                data-chosen={choice?.chosen.has(entry.id) || undefined}
                role="row"
                className={`relative border-b last:border-b-0 focus-within:bg-muted/60 hover:bg-muted/60 data-chosen:bg-primary/5 max-sm:flex max-sm:flex-wrap max-sm:gap-x-4 max-sm:gap-y-1 max-sm:px-4 max-sm:py-3 in-[tbody:not(:last-child)]:last:border-b ${choice ? 'max-sm:pe-12' : ''}`}
              >
                {choice && (
                  <td
                    role="cell"
                    className="w-px py-2.5 ps-4 pe-0 max-sm:absolute max-sm:end-4 max-sm:top-3 max-sm:p-0"
                  >
                    <Choose choice={choice} entry={entry} />
                  </td>
                )}
                <td role="cell" className="min-w-40 px-4 py-2.5 font-medium max-sm:basis-full max-sm:p-0 sm:max-w-sm">
                  <PeekLink
                    entry={{ id: entry.id, title: entry.title, type: entry.type, language }}
                    // The whole row leads there.
                    className="block outline-none after:absolute after:inset-0 focus-visible:underline"
                  >
                    <span className="flex items-start gap-2">
                      <CardPicture type={type} {...pictureOf(entry, type)} size="small" />
                      <span lang={entry.titleIn} className="line-clamp-2 break-words">
                        {entry.title || t('entry.untitled')}
                      </span>
                    </span>
                    {/* Below a long title, which may be cut short, and read as words of their own. */}
                    {entry.titleIn && (
                      <span className="ms-7 block text-xs font-normal text-muted-foreground">
                        {' '}
                        {t('list.titleIn', { language: languageName(entry.titleIn) })}
                      </span>
                    )}
                  </PeekLink>
                </td>
                {columns.map(part => {
                  const text = cell(part, entry)
                  const field = type.fields.find(each => each.id === part.ref)
                  const at = cellOf(part.ref)
                  // Only a cell that the entry's grid has, and nothing in the trash.
                  const release =
                    at && canPlan(access, type.level) && !entry.trashed && entry.grid?.channels.includes(at.channel)
                      ? (entry.grid.releases.find(
                          each => each.channel === at.channel && each.language === at.language,
                        ) ?? untouched(at.language, at.channel))
                      : undefined
                  return (
                    <td
                      key={part.ref}
                      role="cell"
                      className={`max-w-64 truncate px-4 py-2.5 text-muted-foreground max-sm:max-w-full max-sm:p-0 max-sm:empty:hidden has-[[data-editing]]:overflow-visible sm:has-[[data-editing]]:relative ${text ? '' : 'max-sm:hidden'} ${part.kind === 'number' ? 'sm:text-end sm:tabular-nums' : ''}`}
                      title={text}
                    >
                      {release ? (
                        <ChannelCell type={type} entry={entry} release={release} name={part.name} text={text} />
                      ) : changesInPlace(type, field, entry) ? (
                        <InlineValue
                          type={type}
                          field={field}
                          entry={entry}
                          name={part.name}
                          language={language}
                          say={value => cell(part, { ...entry, values: { ...entry.values, [field.key]: value } })}
                        />
                      ) : text ? (
                        <Fragment>
                          {/* On a phone, a state says nothing without its channel, nor a date without its name. */}
                          <span className={part.kind === 'cell' || isDated(part) ? 'sm:hidden' : 'sr-only sm:hidden'}>
                            {t('list.nameOf', { name: part.name })}{' '}
                          </span>
                          {text}
                        </Fragment>
                      ) : null}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/** Space on an entry shows its card at once, rather than after a moment, and closes it again. */
function peekOnSpace(event: KeyboardEvent<HTMLElement>) {
  const link = event.target
  if (event.key !== ' ' || !(link instanceof HTMLAnchorElement) || !link.id) return
  event.preventDefault()
  if (link.hasAttribute('data-popup-open')) peek.close()
  else peek.open(link.id)
}

function Tile({
  type,
  entry,
  language,
  choice,
  line,
}: Pick<Props, 'type' | 'language' | 'choice'> & {
  entry: ListedEntry
  line: string | undefined
}) {
  const card = useCard(entry, type)
  return (
    <CardTile
      type={type}
      id={entry.id}
      title={entry.title}
      titleIn={entry.titleIn}
      language={language}
      line={line ?? card.line}
      picture={card.picture}
      next={card.said[0]}
      corner={choice && <Choose choice={choice} entry={entry} />}
    />
  )
}

function Choose({ choice, entry }: { choice: Choice; entry: ListedEntry }) {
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
function ChooseAll({ choice, items }: { choice: Choice; items: ListedEntry[] }) {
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

/** Sorts by its column: up, down, and then not at all. */
function Heading({ part, sort, onSort }: { part: Named; sort: Order[]; onSort: Props['onSort'] }) {
  const { t } = useTranslation()
  const now = sort[0]?.field === part.ref ? (sort[0].down ? 'descending' : 'ascending') : undefined
  const next: Order[] =
    now === 'descending' ? [] : [{ field: part.ref, ...(now === 'ascending' ? { down: true } : {}) }]
  const Icon = now === 'descending' ? ArrowDownIcon : ArrowUpIcon
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={now ?? 'none'}
      className={`p-0 font-medium ${part.kind === 'number' ? 'text-end' : 'text-start'}`}
    >
      <button
        type="button"
        className="inline-flex max-w-64 items-center gap-1 px-4 py-2.5 outline-none hover:underline focus-visible:underline"
        title={t('list.sortByThis')}
        onClick={() => onSort(next)}
      >
        <span className="truncate">{part.name}</span>
        {now && <Icon aria-hidden className="size-3.5 shrink-0" />}
      </button>
    </th>
  )
}

/** What the entries of a group have in common. */
function useGroupName(parts: Named[], { group }: Shape, cell: ReturnType<typeof useCell>) {
  const { t } = useTranslation()
  const part = group && findPart(parts, group.field)
  return (value: GroupValue, first: ListedEntry): ReactNode => {
    if (!part) return String(value)
    if (part.kind === 'cell')
      return value === null ? t('sending.notThere', { name: part.channel }) : t(`sending.states.${value as 'due'}`)
    if (value === null) return t(part.kind === 'last' ? 'log.nothingYet' : 'list.nothing', { name: part.name })
    switch (part.kind) {
      case 'toggle':
        return t(value ? 'entry.yes' : 'entry.no')
      case 'date':
      case 'date_time':
      case 'moment':
      case 'last':
        return formatMonth(String(value))
      case 'choice':
      case 'choices':
        return part.options?.find(each => each.id === value)?.name ?? ''
      case 'tags':
        return String(value)
      case 'link':
        if (value === 'other') return t('entry.hidden')
        return first.linked.find(each => each.id === value)?.title || t('entry.untitled')
      default:
        // Entries of one group can differ in capitals and accents. The first one gives it its name.
        return cell(part, first)
    }
  }
}

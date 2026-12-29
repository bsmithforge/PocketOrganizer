// What bringing files in would do: what needs a choice first, then what is new, changed, missing, can't be read and is
// the same, and what isn't brought in. Nothing is saved until the button at the bottom is pressed, and what it did can
// be undone.

import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { FileArchiveIcon, InfoIcon } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImportCard, ImportCards, ImportChoices, ImportDone, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, isAbout, queries, refreshAccess, send, useTypes } from '../api.ts'
import { refreshLists } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText, problemsIn, problemText } from '../parts/form.tsx'
import { clearNotice, notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { Select } from '../parts/select.tsx'
import { Switch } from '../parts/switch.tsx'
import { Back, Page } from '../screens/shell.tsx'
import { useChannels } from '../sending/read.ts'
import { formatList, inSentence } from '../text/format.ts'
import { Notes, Row, Tile, typeFor } from './cards.tsx'
import { ChangedCard, ClashCard } from './changed.tsx'
import { buttonSays, type Choices, changesIt, clashesOf, doneSays, said, waits } from './said.ts'

const none: Choices = { keep: {}, unknown: {}, trash: [] }
type ImportChoicesNow = Omit<ImportChoices, 'marker'>

export function BringScreen() {
  const { t } = useTranslation()
  const { id } = useParams({ from: '/inside/bring/$id' })
  const { data: types } = useTypes()
  const preview = useQuery({
    queryKey: ['import', id],
    queryFn: () => lookAt(id),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
  // Kept here, so that looking again doesn't forget what was chosen.
  const [choices, setChoices] = useState(none)
  useEffect(clearNotice, [])
  if (preview.data && types)
    return (
      <Review
        key={preview.dataUpdatedAt}
        preview={preview.data}
        types={types}
        choices={choices}
        onChoose={setChoices}
        onLookAgain={() => void preview.refetch()}
        isLooking={preview.isFetching}
        error={preview.error}
      />
    )
  return (
    <Page title={t('bring.title', { name: t('bring.whatYouBrought') })}>
      {preview.error ? <Gone error={preview.error} /> : <p role="status">{t('bring.loading')}</p>}
    </Page>
  )
}

/**
 * Works out again what the server kept, such as after a reload. It wants to hear what to do with each name a type
 * doesn't have before it will, so those it asks about are kept for now, as they are until someone chooses.
 */
async function lookAt(id: string) {
  const look = (body: ImportChoicesNow) => send<ImportPreview>('POST', `/imports/${id}/choices`, body)
  try {
    return await look({})
  } catch (error) {
    const unknown: Choices['unknown'] = {}
    for (const { code, field } of problemsIn(error)) {
      const [, type, name] = /^unknown\.([^.]+)\.(.+)$/s.exec(field ?? '') ?? []
      if (code !== 'required' || !type || !name) throw error
      unknown[type] = { ...unknown[type], [name]: 'keep' }
    }
    if (!Object.keys(unknown).length) throw error
    return look({ unknown })
  }
}

function Gone({ error }: { error: unknown }) {
  const { t } = useTranslation()
  return isAbout(error, 'not_found') ? <p role="alert">{t('bring.gone')}</p> : <ProblemText error={error} />
}

/** The first cards, and those asked for after them. */
function useCards(preview: ImportPreview) {
  const [pages, setPages] = useState({ cards: preview.cards, next: preview.next })
  const busy = useRef(false)
  const [error, setError] = useState<unknown>()
  const more = useCallback(async () => {
    if (busy.current || pages.next === null) return
    busy.current = true
    try {
      const found = await ask<ImportCards>(`/imports/${preview.id}/cards?after=${pages.next}`)
      setError(undefined)
      setPages(had => ({ cards: [...had.cards, ...found.cards], next: found.next }))
    } catch (failed) {
      setError(failed)
    } finally {
      busy.current = false
    }
  }, [preview.id, pages.next])
  return { ...pages, more, error }
}

interface Props {
  preview: ImportPreview
  types: EntryType[]
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
  onLookAgain: () => void
  isLooking: boolean
  error: unknown
}

type Section = 'added' | 'changed' | 'missing' | 'unreadable' | 'same'

function Review({ preview, types, choices, onChoose, onLookAgain, isLooking, error }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const navigate = useNavigate()
  const { type: listKey, name = t('bring.whatYouBrought') } = useSearch({ from: '/inside/bring/$id' })
  const { cards, next, more, error: moreError } = useCards(preview)
  const { data: channels = [] } = useChannels()
  const list = types.find(each => each.key === listKey)
  const of = { types, made: preview.types }
  const { counts } = preview

  // Everything that waits for a choice comes first, and all of it is needed before anything can be brought in.
  const last = cards.at(-1)
  const clashed = cards.filter(each => clashesOf(each).length)
  const isReadingChoices = next !== null && !moreError && ((last && waits(last)) || clashed.length < counts.clashes)
  useEffect(() => {
    if (isReadingChoices) void more()
  }, [isReadingChoices, more])

  const [wanted, setWanted] = useState<{ section: Section; count: number }>()
  const of_ = (section: Section) =>
    cards.filter(each => each.is === section && !(section === 'changed' && clashesOf(each).length))
  // Pages come in one order, so a section further down may take several before it has something more.
  const short = wanted && of_(wanted.section).length < wanted.count && next !== null && !moreError
  useEffect(() => {
    if (short) void more()
  }, [short, more])
  const total: Record<Section, number> = {
    added: counts.added,
    changed: counts.changed - counts.clashes,
    missing: counts.missing,
    unreadable: counts.unreadable,
    same: counts.same,
  }
  const showMore = (section: Section) => {
    const has = of_(section).length
    if (has >= total[section] || next === null) return null
    return (
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={short}
        onClick={() => setWanted({ section, count: has + 1 })}
      >
        {t(section === 'same' && !has ? 'bring.showThem' : 'bring.showMore')}
      </Button>
    )
  }
  const [isSameShown, setSameShown] = useState(false)

  // ---------------------------------------------------------------- what it adds up to
  const openClash = clashed
    .flatMap(card => clashesOf(card).map(change => ({ card, change })))
    .find(({ card, change }) => !choices.keep[card.path]?.[change.part])
  const unchanged = cards.filter(each => each.is === 'changed' && !changesIt(each, choices)).length
  const trash = choices.trash.filter(path => cards.some(each => each.is === 'missing' && each.path === path))
  const adding = { added: counts.added, changed: counts.changed - unchanged, trashed: trash.length }
  const newTypes = preview.types.filter(each => !each.id)
  const addsFields = preview.types.some(each => each.unknown.some(one => said(choices, each.key, one.name) === 'type'))
  const addsPlace = preview.place.channels.length + preview.place.languages.length > 0 || preview.place.timeZone
  const isNothing =
    !openClash && !adding.added && !adding.changed && !adding.trashed && !newTypes.length && !addsFields && !addsPlace
  const only = preview.types.length === 1 ? preview.types[0] : undefined
  const noun = (count: number) =>
    only ? inSentence(count === 1 ? only.name : only.plural, list?.language) : t('bring.entry', { count })

  const fieldName = (card: ImportCard, change: NonNullable<ImportCard['changes']>[number]) => {
    const { type } = typeFor(of, card)
    if (change.about === 'value') return type?.fields.find(each => each.key === change.field)?.name ?? change.field
    if (change.about === 'extra') return change.name
    if (change.about === 'log') return t('story.title')
    return channels.find(each => each.id === change.channel)?.name ?? ''
  }

  // What the choices made so far mean, so that a number that changes on the button says why.
  const chosen = () => {
    if (openClash)
      return t('bring.first', { field: fieldName(openClash.card, openClash.change), name: openClash.card.title })
    const took = clashed.filter(card => clashesOf(card).some(each => choices.keep[card.path]?.[each.part] === 'file'))
    if (clashed.length === 1) {
      const card = clashed[0]!
      const change = clashesOf(card).find(each => choices.keep[card.path]?.[each.part] === 'file')
      return change
        ? t('bring.tookFile', { name: card.title, field: fieldName(card, change) })
        : t('bring.keptHere', { name: card.title, field: fieldName(card, clashesOf(card)[0]!) })
    }
    if (clashed.length) return t('bring.tookFiles', { count: took.length })
    return t(isNothing ? 'bring.allSame' : 'bring.canUndo')
  }

  // ---------------------------------------------------------------- bringing it in
  const bring = useMutation({
    mutationFn: () => {
      const keep = Object.fromEntries(
        clashed.map(card => [
          card.path,
          Object.fromEntries(clashesOf(card).map(each => [each.part, choices.keep[card.path]![each.part]!])),
        ]),
      )
      const unknown = Object.fromEntries(
        preview.types
          .filter(each => each.unknown.length)
          .map(each => [
            each.key,
            Object.fromEntries(each.unknown.map(one => [one.name, said(choices, each.key, one.name)])),
          ]),
      )
      return send<ImportDone>('POST', `/imports/${preview.id}`, {
        marker: preview.marker,
        ...(clashed.length ? { keep } : {}),
        ...(Object.keys(unknown).length ? { unknown } : {}),
        ...(trash.length ? { trash } : {}),
      } satisfies ImportChoices)
    },
    onSuccess: async done => {
      await refresh()
      await leave()
      notify({
        text: doneSays(t, done, name, noun),
        ...(done.undo || done.added + done.changed + done.trashed
          ? {
              undo: async () => {
                await send('POST', `/imports/${preview.id}/undo`)
                await refresh()
              },
            }
          : {}),
      })
    },
  })
  const leave = async () => {
    if (list) await navigate({ to: '/t/$key', params: { key: list.key } })
    else await navigate({ to: '/' })
    queries.removeQueries({ queryKey: ['import', preview.id] })
  }
  const cancel = async () => {
    // It goes by itself after an hour, so failing to let go of it is nothing to tell anyone.
    void send('DELETE', `/imports/${preview.id}`).catch(() => {})
    await leave()
  }

  const isStale = isAbout(bring.error, 'changed')
  const changedSince = cards.some(each => each.mistakes?.some(one => one.code === 'changed'))
  const problem = bring.error ?? error ?? moreError

  // ---------------------------------------------------------------- the page
  const notBrought = preview.stays
  const tallies = (
    [
      [counts.clashes, openClash ? 'bring.toChoose' : 'bring.chosen', 'pick'],
      [counts.added, 'bring.tallyNew', 'added'],
      [total.changed, 'bring.tallyChanged', 'changed'],
      [counts.missing, 'bring.tallyMissing', 'missing'],
      [counts.unreadable, 'bring.tallyUnreadable', 'unreadable'],
      [counts.same, 'bring.tallySame', 'same'],
      [notBrought.length, 'bring.tallyOthers', 'others'],
    ] as const
  ).filter(([count]) => count > 0)
  const jump = (section: string) => {
    const heading = document.getElementById(`${id}-${section}`)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const section = (key: string, title: string, count: number | undefined, children: ReactNode) => (
    <section aria-labelledby={`${id}-${key}`} className="flex flex-col gap-3">
      <h2 id={`${id}-${key}`} tabIndex={-1} className="scroll-mt-16 text-lg font-semibold outline-none">
        {title} {count !== undefined && <span className="font-normal text-muted-foreground">{count}</span>}
      </h2>
      {children}
    </section>
  )
  const quiet = (text: string) => (
    <p key={text} className="flex gap-2 rounded-lg bg-muted/60 p-3">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  )
  const changedCards = of_('changed')
  const same = of_('same')
  const missing = of_('missing')
  const unreadable = of_('unreadable')
  const marked = counts.changed + counts.same + counts.missing > 0

  return (
    <Page
      title={t('bring.title', { name })}
      icon={
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <FileArchiveIcon className="size-5" />
        </span>
      }
      {...(list
        ? {
            before: (
              <Back to="/t/$key" params={{ key: list.key }}>
                {list.plural}
              </Back>
            ),
          }
        : {})}
    >
      <div data-part="import-review" className="flex flex-col gap-8">
        <div className="-mt-4 flex flex-col gap-3">
          <p className="text-muted-foreground">{list ? t('bring.into', { type: list.plural }) : t('bring.unsaved')}</p>
          {tallies.length > 1 && (
            <nav aria-label={t('bring.whatItHolds')} className="flex flex-wrap gap-2">
              {tallies.map(([count, words, key]) => (
                <Button key={key} variant="outline" size="sm" className="rounded-full" onClick={() => jump(key)}>
                  {t(words, { count })}
                </Button>
              ))}
            </nav>
          )}
          {changedSince && (
            <div role="alert" {...panel('row', 'flex flex-wrap items-center gap-3')}>
              <p className="flex-1">{t('bring.staleCards')}</p>
              <Button variant="outline" disabled={isLooking} onClick={onLookAgain}>
                {t('bring.lookAgain')}
              </Button>
            </div>
          )}
          {preview.types.flatMap(each => each.refused ?? []).map(each => quiet(problemText(t, each)))}
          {preview.notices.map(quiet)}
          {newTypes.length > 0 && quiet(t('bring.newTypes', { names: formatList(newTypes.map(each => each.plural)) }))}
          {preview.brings.length > 0 && (
            <Folded text={t('bring.brings', { count: preview.brings.length })} paths={preview.brings} />
          )}
          {!cards.length && !notBrought.length && <p>{t('bring.nothingFound')}</p>}
        </div>

        {clashed.length > 0 &&
          section(
            'pick',
            t('bring.pick'),
            counts.clashes,
            <ul className="flex flex-col gap-3">
              {clashed.map(card => {
                const { type } = typeFor(of, card)
                return (
                  type && (
                    <ClashCard
                      key={card.path}
                      card={card}
                      type={type}
                      of={of}
                      keep={choices.keep[card.path] ?? {}}
                      onKeep={(part, side) =>
                        onChoose(had => ({
                          ...had,
                          keep: { ...had.keep, [card.path]: { ...had.keep[card.path], [part]: side } },
                        }))
                      }
                    />
                  )
                )
              })}
            </ul>,
          )}

        {preview.types
          .filter(each => each.unknown.length)
          .map(each => {
            const type = types.find(one => one.id === each.id)
            const plural = type?.plural ?? each.plural
            return (
              <div key={each.key}>
                {section(
                  `unknown-${each.key}`,
                  t('bring.notIn', { type: plural }),
                  each.unknown.length,
                  <>
                    <ul {...panel('list')}>
                      {each.unknown.map(one => {
                        const having = cards.flatMap(card => {
                          const found = card.type === each.key && card.unknown?.find(u => u.name === one.name)
                          return found ? [{ title: card.title, value: found.value }] : []
                        })
                        const titles = having.slice(0, 3).map(u => u.title)
                        if (one.count > titles.length)
                          titles.push(t('bring.more_names', { count: one.count - titles.length }))
                        const value = having[0]?.value
                        return (
                          <li key={one.name} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
                            <span className="min-w-0 flex-1 basis-56">
                              <code className="font-semibold break-words">{one.name}</code>
                              <span className="block text-muted-foreground break-words">
                                {t('bring.inFiles', { count: one.count, names: formatList(titles) })}
                                {value !== undefined &&
                                  `, ${t('bring.such', { value: typeof value === 'object' ? JSON.stringify(value) : String(value) })}`}
                              </span>
                            </span>
                            <Select
                              aria-label={t('bring.whatToDo', { name: one.name })}
                              className="w-auto max-w-full max-sm:w-full"
                              value={said(choices, each.key, one.name)}
                              onChange={({ target }) =>
                                onChoose(had => ({
                                  ...had,
                                  unknown: {
                                    ...had.unknown,
                                    [each.key]: {
                                      ...had.unknown[each.key],
                                      [one.name]: target.value as 'type' | 'keep' | 'leave',
                                    },
                                  },
                                }))
                              }
                            >
                              {each.canAdd && each.id && (
                                <option value="type">
                                  {t('bring.addField', { type: plural, kind: inSentence(t(`kinds.${one.kind}`)) })}
                                </option>
                              )}
                              <option value="keep">
                                {t('bring.keepOn', {
                                  count: one.count,
                                  one: inSentence(type?.name ?? each.name, type?.language),
                                })}
                              </option>
                              <option value="leave">{t('bring.leaveOut')}</option>
                            </Select>
                          </li>
                        )
                      })}
                    </ul>
                    {!each.canAdd && <p className="text-muted-foreground">{t('bring.cantAdd', { type: plural })}</p>}
                  </>,
                )}
              </div>
            )
          })}

        {counts.added > 0 &&
          section(
            'added',
            t('bring.new'),
            counts.added,
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
                {of_('added').map(card => (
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
            </>,
          )}

        {total.changed > 0 &&
          section(
            'changed',
            t('bring.changed'),
            total.changed,
            <>
              <ul className="flex flex-col gap-3">
                {changedCards.map(card => {
                  const { type } = typeFor(of, card)
                  return type && <ChangedCard key={card.path} card={card} type={type} of={of} />
                })}
              </ul>
              {showMore('changed')}
            </>,
          )}

        {counts.missing > 0 &&
          section(
            'missing',
            t('bring.missing', { name }),
            counts.missing,
            <>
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
            </>,
          )}

        {counts.unreadable > 0 &&
          section(
            'unreadable',
            t('bring.unreadable'),
            counts.unreadable,
            <>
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
            </>,
          )}

        {counts.same > 0 &&
          section(
            'same',
            t('bring.same'),
            counts.same,
            <>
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
                    setWanted({ section: 'same', count: 1 })
                  }}
                >
                  {t('bring.showThem')}
                </Button>
              )}
            </>,
          )}

        {notBrought.length > 0 &&
          section(
            'others',
            t('bring.others'),
            notBrought.length,
            <>
              <p className="text-muted-foreground">{t('bring.othersHint')}</p>
              <ul className="flex flex-col gap-1">
                {notBrought.map(each => (
                  <li key={each} className="break-all">
                    {each}
                  </li>
                ))}
              </ul>
            </>,
          )}

        <div {...panel('bar', 'max-sm:flex-col max-sm:items-stretch')} data-part="import-bar">
          <div className="min-w-0 flex-1" aria-live="polite">
            {problem ? (
              <p role="alert" className="text-destructive">
                {isStale
                  ? t('bring.stale')
                  : isAbout(problem, 'not_found')
                    ? t('bring.gone')
                    : problemsIn(problem)
                        .map(each => each.message || problemText(t, each))
                        .join(' ')}
              </p>
            ) : (
              <p className="text-muted-foreground">{bring.isPending ? t('bring.bringing') : chosen()}</p>
            )}
          </div>
          <div className="flex gap-2 max-sm:flex-col-reverse">
            <Button variant="outline" disabled={bring.isPending} onClick={() => void cancel()}>
              {t(isNothing ? 'close' : 'cancel')}
            </Button>
            {isStale ? (
              <Button
                disabled={isLooking}
                onClick={() => {
                  bring.reset()
                  onLookAgain()
                }}
              >
                {t('bring.lookAgain')}
              </Button>
            ) : (
              !isNothing && (
                <Button
                  className="h-auto min-h-8 whitespace-normal"
                  disabled={Boolean(openClash) || isReadingChoices || bring.isPending || isLooking}
                  onClick={() => bring.mutate()}
                >
                  {buttonSays(t, adding, noun)}
                </Button>
              )
            )}
          </div>
        </div>
      </div>
    </Page>
  )
}

/** What comes with the entries, or stays out, which can be long, so it is listed when asked for. */
function Folded({ text, paths }: { text: string; paths: string[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col items-start gap-1">
      <p>{text}</p>
      {open ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          {paths.map(each => (
            <li key={each} className="break-all">
              {each}
            </li>
          ))}
        </ul>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          {t('bring.showThem')}
        </Button>
      )}
    </div>
  )
}

/** After bringing in, or taking it back, which can change entries, types, views and what someone may do with them. */
async function refresh() {
  await Promise.all([
    refreshAccess(),
    refreshLists(),
    ...['views', 'entry', 'log', 'sends', 'file'].map(key => queries.invalidateQueries({ queryKey: [key] })),
  ])
}

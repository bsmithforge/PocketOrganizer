// What bringing something in would do: a folder's new type, its languages and the past, then what needs a choice, what
// is new, changed, missing, can't be read and is the same, and what isn't brought in. Nothing is saved until the button
// at the bottom is pressed, and what it did can be undone.

import { useQuery } from '@tanstack/react-query'
import { useParams, useSearch } from '@tanstack/react-router'
import { FileArchiveIcon, FolderIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { ImportCard, ImportPreview } from '../../shared/imports.ts'
import type { EntryType } from '../../shared/types.ts'
import { isAbout, queries, useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { clearNotice } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { Back, Page, useMe } from '../screens/shell.tsx'
import { useChannels } from '../sending/read.ts'
import { inSentence } from '../text/format.ts'
import { Bar } from './bar.tsx'
import { typeFor } from './cards.tsx'
import { ClashCard } from './changed.tsx'
import { useNotInIt, useSends } from './everything.tsx'
import { type Looking, lookAt, useCards } from './look.ts'
import { Past } from './past.tsx'
import { Adds, Languages } from './place.tsx'
import { Results, type Sections } from './results.tsx'
import { buttonSays, type Choices, changesIt, clashesOf, waits } from './said.ts'
import { Quiet, Section } from './section.tsx'
import { NewTypeShape } from './shape.tsx'
import { Unknown } from './unknown.tsx'

const none: Choices = { keep: {}, unknown: {}, trash: [], shape: {}, languages: true, past: {} }

/** What has to be worked out again on the server when it changes. */
const asked = ({ shape, languages }: Choices): Looking => ({
  ...(Object.keys(shape).length ? { shape } : {}),
  ...(languages ? {} : { languages: false }),
})

export function BringScreen() {
  const { t } = useTranslation()
  const { id } = useParams({ from: '/inside/bring/$id' })
  const { data: types } = useTypes()
  // Kept here, so that looking again doesn't forget what was chosen.
  const [choices, setChoices] = useState(none)
  const preview = useQuery({
    queryKey: ['import', id],
    queryFn: () => lookAt(id, asked(choices)),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
  useEffect(clearNotice, [])

  // A suggested type and the languages change what would happen, so each change asks again. Only the last one counts.
  const latest = useRef(0)
  const [isWorking, setWorking] = useState(false)
  const [failed, setFailed] = useState<unknown>()
  const reshape = async (next: Choices) => {
    setChoices(next)
    const turn = ++latest.current
    setWorking(true)
    try {
      const found = await lookAt(id, asked(next))
      if (turn !== latest.current) return
      setFailed(undefined)
      queries.setQueryData(['import', id], found)
    } catch (error) {
      if (turn === latest.current) setFailed(error)
    } finally {
      if (turn === latest.current) setWorking(false)
    }
  }

  if (preview.data && types)
    return (
      <Review
        preview={preview.data}
        types={types}
        choices={choices}
        onChoose={setChoices}
        onReshape={next => void reshape(next)}
        onLookAgain={() => void preview.refetch()}
        isLooking={preview.isFetching || isWorking}
        error={failed ?? preview.error}
      />
    )
  return (
    <Page title={t('bring.title', { name: t('bring.whatYouBrought') })}>
      {preview.error ? <Gone error={preview.error} /> : <p role="status">{t('bring.loading')}</p>}
    </Page>
  )
}

function Gone({ error }: { error: unknown }) {
  const { t } = useTranslation()
  return isAbout(error, 'not_found') ? <p role="alert">{t('bring.gone')}</p> : <ProblemText error={error} />
}

/**
 * Whether a folder's languages that the place lacks can be left out, and which they are. A folder brought as it is
 * names them in its suggested type. One dropped on a list only says what would be added, and so does an export, which
 * has no such choice, so the server is asked once what leaving them out would do.
 */
function useLacking(preview: ImportPreview) {
  const { languages: mine } = useMe()
  const suggested = preview.types.flatMap(each => each.suggested?.languages?.codes ?? [])
  const isSuggested = preview.types.some(each => each.suggested)
  const [found, setFound] = useState<string[]>([])
  const probed = useRef(false)
  const added = preview.place.languages
  useEffect(() => {
    if (isSuggested || probed.current || !added.length) return
    probed.current = true
    void (async () => {
      const without = await lookAt(preview.id, { languages: false })
      // Asking changed which cards the server holds, so it is asked for the page as it is again.
      queries.setQueryData(['import', preview.id], await lookAt(preview.id))
      if (!without.place.languages.length) setFound(added)
    })().catch(() => {})
  }, [isSuggested, added, preview.id])
  return isSuggested ? suggested.filter(each => !mine.includes(each)) : found
}

interface Props {
  preview: ImportPreview
  types: EntryType[]
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
  onReshape: (next: Choices) => void
  onLookAgain: () => void
  isLooking: boolean
  error: unknown
}

function Review({ preview, types, choices, onChoose, onReshape, onLookAgain, isLooking, error }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { access } = useMe()
  const { type: listKey, name = t('bring.whatYouBrought'), from } = useSearch({ from: '/inside/bring/$id' })
  const { cards, next, more, error: moreError } = useCards(preview)
  const { data: channels = [] } = useChannels()
  const notInIt = useNotInIt()
  const hasSends = useSends() || preview.place.channels.length > 0
  const list = types.find(each => each.key === listKey)
  const of = { types, made: preview.types }
  const { counts } = preview
  const lacking = useLacking(preview)
  // Only someone who may change types can add a language, and the server says so to anyone else.
  const canChooseLanguages = lacking.length > 0 && can(access, 'types')

  // Everything that waits for a choice comes first, and all of it is needed before anything can be brought in.
  const last = cards.at(-1)
  const clashed = cards.filter(each => clashesOf(each).length)
  const isReadingChoices = next !== null && !moreError && ((last && waits(last)) || clashed.length < counts.clashes)
  useEffect(() => {
    if (isReadingChoices) void more()
  }, [isReadingChoices, more])

  const [wanted, setWanted] = useState<{ section: Sections; count: number }>()
  const inSection = (section: Sections) =>
    cards.filter(each => each.is === section && !(section === 'changed' && clashesOf(each).length))
  // Pages come in one order, so a section further down may take several before it has something more.
  const short = Boolean(wanted && inSection(wanted.section).length < wanted.count && next !== null && !moreError)
  useEffect(() => {
    if (short) void more()
  }, [short, more])
  const total: Record<Sections, number> = {
    added: counts.added,
    changed: counts.changed - counts.clashes,
    missing: counts.missing,
    unreadable: counts.unreadable,
    same: counts.same,
  }

  // ---------------------------------------------------------------- what it adds up to
  const openClash = clashed
    .flatMap(card => clashesOf(card).map(change => ({ card, change })))
    .find(({ card, change }) => !choices.keep[card.path]?.[change.part])
  const unchanged = cards.filter(each => each.is === 'changed' && !changesIt(each, choices)).length
  const trash = choices.trash.filter(path => cards.some(each => each.is === 'missing' && each.path === path))
  const adding = { added: counts.added, changed: counts.changed - unchanged, trashed: trash.length }
  const newTypes = preview.types.filter(each => !each.id && !each.refused)
  const addsFields = preview.types.some(each =>
    each.unknown.some(one => choices.unknown[each.key]?.[one.name] === 'type'),
  )
  const { place } = preview
  const addsPlace = place.channels.length + place.languages.length > 0 || Boolean(place.timeZone)
  const isNothing =
    !openClash && !adding.added && !adding.changed && !adding.trashed && !newTypes.length && !addsFields && !addsPlace
  const only = preview.types.length === 1 ? preview.types[0] : undefined
  const noun = (count: number) =>
    only ? inSentence(count === 1 ? only.name : only.plural, list?.language) : t('bring.entry', { count })

  const button = () => {
    if (only?.suggested && !only.id && adding.added) return t('bring.make', { name: only.plural, count: adding.added })
    if (from === 'settings' && newTypes.length && adding.added && !adding.changed && !adding.trashed)
      return t('bring.everythingButton', {
        types: t('bring.typeCount', { count: newTypes.length }),
        entries: t('bring.entryCount', { count: adding.added }),
      })
    return buttonSays(t, adding, noun)
  }

  const fieldName = (card: ImportCard, change: NonNullable<ImportCard['changes']>[number]) => {
    const { type } = typeFor(of, card)
    if (change.about === 'value') return type?.fields.find(each => each.key === change.field)?.name ?? change.field
    if (change.about === 'extra') return change.name
    if (change.about === 'log') return t('story.title')
    return channels.find(each => each.id === change.channel)?.name ?? ''
  }

  // What the choices made so far mean, so that a number that changes on the button says why.
  const chosen = () => {
    if (isLooking) return t('bring.again')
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

  // ---------------------------------------------------------------- the page
  const changedSince = cards.some(each => each.mistakes?.some(one => one.code === 'changed'))
  const tallies = (
    [
      [counts.clashes, openClash ? 'bring.toChoose' : 'bring.chosen', 'pick'],
      [counts.added, 'bring.tallyNew', 'added'],
      [total.changed, 'bring.tallyChanged', 'changed'],
      [counts.missing, 'bring.tallyMissing', 'missing'],
      [counts.unreadable, 'bring.tallyUnreadable', 'unreadable'],
      [counts.same, 'bring.tallySame', 'same'],
      [preview.stays.length, 'bring.tallyOthers', 'others'],
    ] as const
  ).filter(([count]) => count > 0)
  const jump = (section: string) => {
    const heading = document.getElementById(`${id}-${section}`)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const back = list ? (
    <Back to="/t/$key" params={{ key: list.key }}>
      {list.plural}
    </Back>
  ) : from === 'settings' ? (
    <Back to="/settings">{t('settings.title')}</Back>
  ) : from === 'new' ? (
    <Back to="/types/new" search={{}}>
      {t('newType.title')}
    </Back>
  ) : undefined
  const Icon = from === 'new' ? FolderIcon : FileArchiveIcon

  return (
    <Page
      title={t('bring.title', { name })}
      icon={
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-5" />
        </span>
      }
      {...(back ? { before: back } : {})}
    >
      <div data-part="import-review" className="flex flex-col gap-8">
        <div className="-mt-4 flex flex-col gap-3">
          <p className="text-muted-foreground">
            {list ? t('bring.into', { type: list.plural }) : t('bring.unsaved')}
            {counts.added > 0 && ` ${t('bring.yourName', { count: counts.added })}`}
          </p>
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
          {[...(place.refused ?? []), ...preview.types.flatMap(each => each.refused ?? [])].map(each => (
            <Quiet key={each.message || each.code}>{each.message || problemText(t, each)}</Quiet>
          ))}
          {preview.notices.map(each => (
            <Quiet key={each}>{each}</Quiet>
          ))}
          {from === 'settings' && <Quiet>{notInIt}</Quiet>}
          {from === 'settings' && counts.added > 0 && (
            <Quiet>{t(hasSends ? 'bring.writersSent' : 'bring.writers')}</Quiet>
          )}
          {preview.brings.length > 0 && (
            <Folded text={t('bring.brings', { count: preview.brings.length })} paths={preview.brings} />
          )}
          {!cards.length && !preview.stays.length && <p>{t('bring.nothingFound')}</p>}
        </div>

        <Adds id={id} preview={preview} types={types} choices={choices} isChosen={canChooseLanguages} />

        {canChooseLanguages && (
          <Languages
            id={id}
            lacking={lacking}
            add={choices.languages}
            onChange={languages => onReshape({ ...choices, languages })}
          />
        )}

        {preview.types.map(
          type =>
            type.suggested &&
            !type.id &&
            can(access, 'types') && (
              <NewTypeShape
                key={type.key}
                id={id}
                type={type}
                shape={choices.shape[type.key] ?? {}}
                onShape={shape => onReshape({ ...choices, shape: { ...choices.shape, [type.key]: shape } })}
              />
            ),
        )}

        <Past id={id} preview={preview} choices={choices} onChoose={onChoose} />

        {clashed.length > 0 && (
          <Section id={`${id}-pick`} title={t('bring.pick')} count={counts.clashes}>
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
            </ul>
          </Section>
        )}

        <Unknown id={id} preview={preview} types={types} cards={cards} choices={choices} onChoose={onChoose} />

        <Results
          id={id}
          name={name}
          preview={preview}
          types={types}
          total={total}
          inSection={inSection}
          want={(section, count) => setWanted({ section, count })}
          isShort={short}
          isAtEnd={next === null}
          choices={choices}
          onChoose={onChoose}
          noun={noun}
        />

        <Bar
          preview={preview}
          choices={choices}
          says={chosen()}
          button={button()}
          isNothing={isNothing}
          isWaiting={Boolean(openClash) || Boolean(isReadingChoices)}
          clashed={clashed}
          trash={trash}
          left={choices.languages ? [] : lacking}
          from={from}
          list={list}
          name={name}
          noun={noun}
          problem={error ?? moreError}
          onLookAgain={onLookAgain}
          isLooking={isLooking}
        />
      </div>
    </Page>
  )
}

/** What comes with the entries, which can be long, so it is listed when asked for. */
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

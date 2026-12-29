// What bringing something in would do: a folder's new type, its languages and the past, then what needs a choice, what
// is new, changed, missing, can't be read and is the same, and what isn't brought in. Nothing is saved until the button
// at the bottom is pressed, and what it did can be undone.

import { useParams, useSearch } from '@tanstack/react-router'
import { FileArchiveIcon, FolderIcon } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { FileChange } from '../../shared/as-file.ts'
import type { ImportCard, ImportPreview } from '../../shared/imports.ts'
import { channelNamed } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { isAbout, useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { clearNotice } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { Back, Page, useHasSettings, useMe } from '../screens/shell.tsx'
import { useChannels } from '../sending/read.ts'
import { inSentence } from '../text/format.ts'
import { Bar } from './bar.tsx'
import { typeFor } from './cards.tsx'
import { ClashCard } from './changed.tsx'
import { useNotInIt, useSends } from './everything.tsx'
import { isAll, pageOf } from './from.ts'
import { useCards, useLook } from './look.ts'
import { Past } from './past.tsx'
import { Adds, Languages } from './place.tsx'
import { Results, type Sections } from './results.tsx'
import { buttonSays, type Choices, changesIt, clashesOf, fieldIn, keptOf, under, waits } from './said.ts'
import { Quiet, Section } from './section.tsx'
import { NewTypeShape } from './shape.tsx'
import { Unknown } from './unknown.tsx'

export function BringScreen() {
  const { id } = useParams({ from: '/inside/bring/$id' })
  return <Bring key={id} id={id} />
}

function Bring({ id }: { id: string }) {
  const { t } = useTranslation()
  const { data: types } = useTypes()
  const { preview, choices, choose, look, isLooking, isCurrent, error } = useLook(id)
  const back = useBack()
  useEffect(clearNotice, [])
  if (preview && types)
    return (
      <Review
        preview={preview}
        types={types}
        choices={choices}
        onChoose={choose}
        onLookAgain={look}
        isLooking={isLooking}
        isCurrent={isCurrent}
        error={error}
      />
    )
  return (
    <Page title={t('bring.choose')} before={back}>
      {error ? <Gone error={error} /> : <p role="status">{t('bring.loading')}</p>}
    </Page>
  )
}

function Gone({ error }: { error: unknown }) {
  const { t } = useTranslation()
  return isAbout(error, 'not_found') ? <p role="alert">{t('bring.gone')}</p> : <ProblemText error={error} />
}

/** Leads to where it was brought from. */
function useBack() {
  const { t } = useTranslation()
  const { data: types = [] } = useTypes()
  const { type, from } = useSearch({ from: '/inside/bring/$id' })
  const list = types.find(each => each.key === type)
  if (list)
    return (
      <Back to="/t/$key" params={{ key: list.key }}>
        {list.plural}
      </Back>
    )
  if (!from) return undefined
  const page = pageOf(from)
  return (
    <Back to={page} search={{}}>
      {t(page === '/settings' ? 'settings.title' : page === '/account' ? 'account.title' : 'newType.title')}
    </Back>
  )
}

interface Props {
  preview: ImportPreview
  types: EntryType[]
  choices: Choices
  onChoose: (next: (had: Choices) => Choices) => void
  onLookAgain: () => void
  isLooking: boolean
  isCurrent: () => boolean
  error: unknown
}

function Review({ preview, types, choices, onChoose, onLookAgain, isLooking, isCurrent, error }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { access } = useMe()
  const { type: listKey, name: called, from } = useSearch({ from: '/inside/bring/$id' })
  const name = called ?? t('bring.whatYouBrought')
  const back = useBack()
  const hasSettings = useHasSettings()
  const { cards, next, more, error: moreError } = useCards(preview)
  const { data: channels = [] } = useChannels()
  const hasSends = useSends() || preview.place.channels.length > 0
  const notInIt = useNotInIt(hasSends)
  const list = types.find(each => each.key === listKey)
  const of = { types, made: preview.types }
  const { counts } = preview
  const { lacking } = preview.place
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
    .find(({ card, change }) => !keptOf(choices, card, change))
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
    if (isAll(from) && newTypes.length && adding.added && !adding.changed && !adding.trashed)
      return t('bring.everythingButton', {
        types: t('bring.typeCount', { count: newTypes.length }),
        entries: t('bring.entryCount', { count: adding.added }),
      })
    return buttonSays(t, adding, noun)
  }

  const fieldName = (card: ImportCard, change: FileChange) => fieldIn(t, card, change, plainName(card, change))
  const plainName = (card: ImportCard, change: FileChange) => {
    const { type } = typeFor(of, card)
    if (change.about === 'value') return type?.fields.find(each => each.key === change.field)?.name ?? change.field
    if (change.about === 'extra') return change.name
    if (change.about === 'log') return t('story.title')
    return channelNamed(channels, change.channel)
  }

  // What the choices made so far mean, so that a number that changes on the button says why.
  const chosen = () => {
    if (isLooking) return t('bring.again')
    if (openClash)
      return t('bring.first', { field: fieldName(openClash.card, openClash.change), name: openClash.card.title })
    const took = clashed.filter(card => clashesOf(card).some(each => keptOf(choices, card, each) === 'file'))
    if (clashed.length === 1) {
      const card = clashed[0]!
      const change = clashesOf(card).find(each => keptOf(choices, card, each) === 'file')
      return change
        ? t('bring.tookFile', { name: card.title, field: fieldName(card, change) })
        : t('bring.keptHere', { name: card.title, field: fieldName(card, clashesOf(card)[0]!) })
    }
    if (clashed.length) return t('bring.tookFiles', { count: took.length })
    if (isNothing) return t('bring.allSame')
    // What only changes the place itself, such as its time zone, is changed back in Settings.
    if (!adding.added && !adding.changed && !adding.trashed && !newTypes.length) return t('bring.unsaved')
    const into = list?.plural ?? (from === 'new' ? only?.plural : undefined)
    return into
      ? t('bring.canUndoIn', { type: into })
      : t(hasSettings ? 'bring.canUndoSettings' : 'bring.canUndoAccount')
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
  const Icon = from === 'new' ? FolderIcon : FileArchiveIcon

  return (
    <Page
      title={called ? t('bring.title', { name }) : t('bring.choose')}
      icon={
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-5" />
        </span>
      }
      before={back}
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
          {isAll(from) && <Quiet>{notInIt}</Quiet>}
          {isAll(from) && counts.added > 0 && <Quiet>{t(hasSends ? 'bring.writersSent' : 'bring.writers')}</Quiet>}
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
            onChange={languages => onChoose(had => ({ ...had, languages }))}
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
                shape={under(choices.shape, type.key) ?? {}}
                onShape={next =>
                  onChoose(had => ({
                    ...had,
                    shape: { ...had.shape, [type.key]: next(under(had.shape, type.key) ?? {}) },
                  }))
                }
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
                      choices={choices}
                      onKeep={(file, part, side) =>
                        onChoose(had => ({
                          ...had,
                          keep: { ...had.keep, [file]: { ...had.keep[file], [part]: side } },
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
          isCurrent={isCurrent}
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

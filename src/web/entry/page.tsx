// The one page of an entry, to add, read and change it. Someone who may only look, and an entry in the trash, get
// the same page without what changes it.

import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { lazy, type RefObject, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import type { Entry } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { Grid } from '../../shared/sending.ts'
import { translated } from '../../shared/translations.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { ask, queries } from '../api.ts'
import { type Next, stepsField } from '../card/content.ts'
import { Log } from '../log/log.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { Back, Page, useMe } from '../screens/shell.tsx'
import { gridKey } from '../sending/read.ts'
import { languageName } from '../text/format.ts'
import { Catch } from '../thrown/catch.tsx'
import { current, extrasOf, unsaved } from './draft.ts'
import { CopyNote } from './duplicate.tsx'
import { Face } from './face.tsx'
import type { FormState } from './fields.tsx'
import { useFromFile } from './from-file.tsx'
import { LanguageSwitch, typeIn, useEntryIn } from './languages.tsx'
import { focusBack } from './line.tsx'
import { inLines, Lines } from './lines.tsx'
import { More } from './menu.tsx'
import { Others } from './others.tsx'
import { isSaved, type Saver, type State } from './saver.ts'
import { mainText, Texts } from './texts.tsx'
import { DeleteForGood, daysLeft, Restore, refreshLists } from './trash.tsx'
import { Value } from './value.tsx'

// Only for those who read more than one language.
const Pairs = lazy(() => import('./beside.tsx'))
const SendGrid = lazy(() => import('../sending/grid.tsx'))

export interface PageProps {
  /** In its first language. */
  type: EntryType
  language: string | undefined
  /** Once it was saved. */
  entry: Entry | undefined
  form: FormState
  canWrite: boolean
  /** For someone who writes: how saving goes. */
  saving?: { state: State; saver: Saver } | undefined
  log: { only: string; onOnly: (only: string) => void; place: RefObject<HTMLElement | null> }
  /** Says that someone else changed it. */
  onChanged: () => Promise<unknown>
}

export function EntryPage({ type, language, entry, form, canWrite, saving, log, onChanged }: PageProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isFirst = !language || language === type.language
  const shown = isFirst ? type : typeIn(type, language)
  const fields = shown.fields
  const title = fields.find(each => each.title)!
  const steps = stepsField(shown)
  const main = mainText(fields)
  const texts = fields.filter(
    each => !each.hidden && (each.kind === 'long_text' || (each.kind === 'rich_text' && each.id !== main?.id)),
  )
  const [open, setOpen] = useState<string>()
  const [added, setAdded] = useState<string[]>([])
  const [reaching, setReaching] = useState<{ cell: string; at: number }>()
  const trashed = entry?.trashed
  // What the name is in the first language, under the name being written.
  const source = useEntryIn(entry?.id, type, type.language, !isFirst && Boolean(entry))
  const { data: grid } = useQuery({
    queryKey: gridKey(entry?.id ?? ''),
    queryFn: () => ask<Grid>(`/entries/${entry!.id}/releases`),
    enabled: Boolean(type.sending && entry && !trashed),
  })
  const before = saving ? saving.saver.finish : async () => true
  const fromFile = useFromFile({ entry, type: shown, language, before, onChanged })
  const shownValue = (field: Field) => (field.running ? form.newest(field.id).value : current(form.draft, field.id))
  const name = String(current(form.draft, title.id) ?? '') || (entry?.title ?? '')
  const isBare =
    fields.every(each => each.title || isEmpty(shownValue(each))) && extrasOf(form.draft).every(([, value]) => !value)
  const advice = isBare ? translated(type, 'guidance', language) : undefined

  const reach = (field: Field) => {
    if (field.kind === 'long_text' || field.kind === 'rich_text') {
      if (field.id !== main?.id) setAdded(all => [...all.filter(each => each !== field.id), field.id])
      requestAnimationFrame(() => {
        const box = document.querySelector<HTMLElement>(`[data-part="${field.id}"]`)
        box?.scrollIntoView({ block: 'center' })
        box?.querySelector<HTMLElement>('textarea, [contenteditable=true]')?.focus()
      })
      return
    }
    setOpen(field.id)
    requestAnimationFrame(() =>
      document.querySelector(`[data-part="${field.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    )
  }
  const onNext = (next: Next) => {
    if (next.is === 'needed' || next.is === 'date') return reach(next.field)
    if (next.is === 'unwritten')
      return navigate({
        to: '/entries/$id',
        params: { id: entry!.id },
        search: next.language === type.language ? {} : { language: next.language },
      })
    // A planned channel opens its menu.
    setReaching({ cell: `/entries/${entry!.id}/releases/${next.language}/${next.channel}`, at: Date.now() })
  }

  return (
    <Page
      quiet
      wide={!isFirst}
      title={name || (entry ? t('entry.untitled') : t('entry.new', { name: type.name }))}
      before={
        // The languages are in the middle on a wide screen, where they stay on every side, however wide each is.
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          {trashed ? (
            <Back to="/t/$key/trash" params={{ key: type.key }} className="self-center">
              {t('trash.title', { name: type.plural })}
            </Back>
          ) : (
            <Back to="/t/$key" params={{ key: type.key }} className="self-center">
              {type.plural}
            </Back>
          )}
          {entry && !trashed && (
            <div className="sm:col-start-2">
              <LanguageSwitch id={entry.id} type={type} written={entry.written} />
            </div>
          )}
          <div className="ms-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2 text-sm text-muted-foreground sm:col-start-3">
            {entry && !trashed && <Others entry={entry} language={language} onChanged={onChanged} />}
            {saving && <Progress state={saving.state} />}
            {entry && (
              <More
                entry={entry}
                name={name}
                type={type}
                language={language}
                form={form}
                // In the trash it only leads to its versions and its short name.
                canWrite={canWrite && !trashed}
                before={before}
                onUpdate={fromFile.choose}
              />
            )}
          </div>
        </div>
      }
    >
      <CopyNote />
      {trashed && entry && <InTrash type={type} entry={entry} />}
      <article {...panel('box', '@container flex flex-col gap-7 px-5 py-6 sm:px-9 sm:py-9')} data-entry>
        <Face
          type={shown}
          entry={{
            values: Object.fromEntries(type.fields.map(each => [each.key, shownValue(each)])),
            linked: form.linked,
            files: entry?.files ?? [],
            extra: entry?.extra ?? [],
            translated: entry?.translated,
            trashed: entry?.trashed,
            language: entry?.language,
            titleIn: entry?.titleIn,
          }}
          grid={grid}
          form={form}
          canWrite={canWrite}
          title={
            isFirst
              ? title
              : { ...title, name: t('page.titleIn', { name: title.name, language: languageName(language!) }) }
          }
          isNew={!entry}
          advice={advice}
          onNext={onNext}
          under={
            !isFirst &&
            canWrite &&
            source?.title && (
              <p data-slot="face-source" className="text-muted-foreground">
                {t('page.inLanguage', { language: languageName(type.language) })}{' '}
                <span lang={type.language}>{source.title}</span>
              </p>
            )
          }
        />
        {canWrite && !trashed && <Catch type={shown} form={form} {...(entry ? { onFile: fromFile.open } : {})} />}
        {canWrite && !trashed && fromFile.dialog}
        {isFirst ? (
          <Lines
            type={shown}
            form={form}
            canWrite={canWrite}
            entry={entry}
            open={open}
            onOpen={setOpen}
            fields={fields.filter(each => inLines(each, steps))}
            texts={texts
              .filter(each => isEmpty(current(form.draft, each.id)) && !added.includes(each.id))
              .map(field => ({ field, onAdd: () => reach(field) }))}
          />
        ) : (
          entry && (
            <Suspense>
              <Pairs
                entry={entry}
                type={type}
                shown={shown}
                language={language!}
                form={form}
                canWrite={canWrite && !trashed}
                saver={saving?.saver}
              />
            </Suspense>
          )
        )}
        {type.sending && entry && !trashed && (
          <div data-slot="where-it-goes">
            <Suspense>
              <SendGrid type={shown} entry={entry} reach={reaching} {...(saving ? { before } : {})} />
            </Suspense>
          </div>
        )}
        {isFirst && <Texts fields={texts} main={main} form={form} canWrite={canWrite} shown={added} />}
        {saving && <Leftovers state={saving.state} type={type} />}
        {entry && <Log type={type} entry={entry} {...(canWrite ? { form } : {})} onChanged={onChanged} {...log} />}
      </article>
      {saving && <Trouble state={saving.state} title={title.id} onRetry={saving.saver.save} />}
    </Page>
  )
}

function InTrash({ type, entry }: { type: EntryType; entry: Entry }) {
  const { t } = useTranslation()
  const { access } = useMe()
  const navigate = useNavigate()
  return (
    <div {...panel('box', 'flex flex-wrap items-center gap-3 text-sm')} data-trashed>
      <p className="flex-1 basis-60">{t('trash.here', { count: daysLeft(entry.trashed!) })}</p>
      <Restore
        entry={entry}
        onDone={async () => {
          await Promise.all([queries.invalidateQueries({ queryKey: ['entry', entry.id] }), refreshLists()])
        }}
      />
      {can(access, 'purge') && (
        <DeleteForGood
          entry={entry}
          onDone={async () => {
            await navigate({ to: '/t/$key/trash', params: { key: type.key } })
            await refreshLists()
          }}
        />
      )}
    </div>
  )
}

/**
 * Quiet while everything goes well. "Saved" says that something written on this visit was saved, then fades. It stays
 * for screen readers, and for tests, while everything is saved.
 */
function Progress({ state }: { state: State }) {
  const { t } = useTranslation()
  const isSaving = state.doing === 'saving'
  const isDone = Boolean(state.entry) && isSaved(state)
  const [said, setSaid] = useState<'saved' | 'faded'>()
  const sawSaving = useRef(false)
  const hasSaved = useRef(false)
  useEffect(() => {
    if (isSaving) sawSaving.current = true
    if (isSaving || !isDone) setSaid(undefined)
    else if (sawSaving.current) {
      sawSaving.current = false
      hasSaved.current = true
      setSaid('saved')
    } else if (hasSaved.current) setSaid(now => now ?? 'faded')
  }, [isSaving, isDone])
  useEffect(() => {
    if (said !== 'saved') return
    const fade = setTimeout(() => setSaid('faded'), 4000)
    return () => clearTimeout(fade)
  }, [said])
  return (
    <span
      role="status"
      data-slot="saving"
      className={`transition-opacity duration-1000 empty:hidden motion-reduce:transition-none ${said === 'faded' ? 'opacity-0' : ''}`}
    >
      {isSaving ? t('entry.saving') : isDone && said && t('saved')}
    </span>
  )
}

/** Whatever keeps something from being saved, always in view. */
function Trouble({ state, title, onRetry }: { state: State; title: string; onRetry: () => void }) {
  const { t } = useTranslation()
  const { draft, entry, doing, error } = state
  if (!Object.keys(unsaved(draft)).length && !draft.asides.length && !error) return null
  const text = error ? (
    <ProblemText error={error} />
  ) : doing === 'retrying' ? (
    t('entry.retrying')
  ) : Object.keys(draft.clashes).length ? (
    t('entry.decide')
  ) : Object.keys(draft.refused).length ? (
    t('entry.refused')
  ) : !entry && isEmpty(String(current(draft, title) ?? '').trim()) ? (
    t('entry.needsTitle')
  ) : undefined
  if (!text) return null
  return (
    <div role="status" {...panel('bar', 'justify-between gap-3 text-sm')}>
      {text}
      {doing === 'retrying' && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('tryAgain')}
        </Button>
      )}
      {!entry && !error && doing !== 'retrying' && (
        <Button size="sm" variant="outline" onClick={() => focusBack('name')}>
          {t('page.nameIt')}
        </Button>
      )}
    </div>
  )
}

/** Text in a field that was taken out of the type meanwhile. It can't be saved, but can still be copied. */
function Leftovers({ state: { draft }, type }: { state: State; type: EntryType }) {
  const { t } = useTranslation()
  const left = Object.entries(draft.refused).filter(([, { problem }]) => problem.code === 'unknown_name')
  // The type isn't what it was when this screen opened.
  const isOld = Object.values(draft.refused).some(({ problem: { code } }) =>
    ['unknown_name', 'is_running'].includes(code),
  )
  useEffect(() => {
    if (isOld) queries.invalidateQueries({ queryKey: ['types'] })
  }, [isOld])
  return left.map(([part, { value }]) => {
    const field = type.fields.find(each => each.id === part)
    return (
      <div key={part} role="alert" data-invalid {...panel('row', 'flex flex-col gap-2 border-destructive/40 text-sm')}>
        <p className="font-medium">{t('entry.fieldGone')}</p>
        {field ? <Value field={field} value={value} /> : <p className="whitespace-pre-wrap">{String(value)}</p>}
      </div>
    )
  })
}

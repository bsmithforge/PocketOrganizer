// Saved views of a type: switching between them, and saving, sharing and deleting them.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { UsersIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { List } from '../../shared/people.ts'
import { type Translations, translated } from '../../shared/translations.ts'
import type { EntryType } from '../../shared/types.ts'
import type { Shape, View } from '../../shared/views.ts'
import { ask, queries, send } from '../api.ts'
import { useOtherLanguages } from '../entry/languages.tsx'
import { Sure } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { Form, ProblemText, TextField } from '../parts/form.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { languageName } from '../text/format.ts'

export function useViews(type: string) {
  const { data, error } = useQuery({
    queryKey: ['views', type],
    queryFn: () => ask<List<View>>(`/views?type=${type}`),
  })
  return { views: data?.items, error }
}

/** Also where the views of every type are listed. */
const refreshViews = () => queries.invalidateQueries({ queryKey: ['views'] })

/** The one that is open is marked by its address. */
/** A tab that leads to a view, or to a board on the Boards page. */
export const tab = {
  'data-slot': 'tab',
  className:
    'flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-1 pb-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground',
}

export function ViewTabs({ type, views, language }: { type: EntryType; views: View[]; language: string | undefined }) {
  const { t } = useTranslation()
  return (
    <nav id="views" aria-label={t('views.label')} className="flex gap-5 overflow-x-auto border-b">
      <Link
        to="/t/$key"
        params={{ key: type.key }}
        search={{ view: undefined, language }}
        activeOptions={{ explicitUndefined: true }}
        {...tab}
      >
        {t('views.all')}
      </Link>
      {views.map(view => (
        <Link
          key={view.id}
          to="/t/$key"
          params={{ key: type.key }}
          search={{ view: view.id, language }}
          {...tab}
          title={view.shared ? t('views.sharedBy', { name: view.by.name }) : undefined}
        >
          <span className="max-w-48 truncate">{translated(view, 'name', language)}</span>
          {view.shared && (
            <>
              <UsersIcon aria-hidden className="size-3.5" />
              <span className="sr-only">{t('views.shared')}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  )
}

/** What can be done with the list as it is now: keep it as a view, or put it back. */
export function ViewActions({
  type,
  view,
  shape,
  changed,
  offerSave = false,
  onReset,
  language,
}: {
  type: EntryType
  view: View | undefined
  shape: Shape
  language: string | undefined
  /** Whether the list differs from the view, or from the usual list. */
  changed: boolean
  /** Offers to keep the list as a view, also as it usually is, such as a board. */
  offerSave?: boolean
  onReset: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const show = async (id?: string) => {
    await refreshViews()
    await navigate({ to: '/t/$key', params: { key: type.key }, search: { view: id, language } })
    // The button that was pressed is gone now, so the keyboard goes on from the tab of what is shown.
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#views [aria-current=page]')?.focus())
  }
  if (!changed && !offerSave && !view?.canChange) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {changed && view?.canChange && <SaveChanges view={view} shape={shape} onDone={() => show(view.id)} />}
      {(changed || (offerSave && !view)) && (
        <ViewDialog
          type={type}
          trigger={t('views.saveNew')}
          title={t('views.new')}
          submit={t('views.save')}
          onSend={input => send<View>('POST', '/views', { type: type.id, shape, ...input }).then(({ id }) => show(id))}
        />
      )}
      {changed && (
        <Button variant="outline" size="sm" onClick={onReset}>
          {t('views.reset')}
        </Button>
      )}
      {!changed && view?.canChange && (
        <>
          <ViewDialog
            type={type}
            view={view}
            trigger={t('views.change')}
            title={t('views.changeTitle', { name: view.name })}
            submit={t('save')}
            onSend={input =>
              send('PATCH', `/views/${view.id}`, { marker: view.marker, ...input }).then(() => refreshViews())
            }
          />
          <Sure
            trigger={
              <DialogTrigger render={<Button variant="ghost" size="sm" className="text-muted-foreground" />}>
                {t('views.delete')}
              </DialogTrigger>
            }
            title={t('views.deleteSure', { name: view.name })}
            hint={<p>{t(view.shared ? 'views.deleteHintShared' : 'views.deleteHint')}</p>}
            action={t('views.delete')}
            work={() => send('DELETE', `/views/${view.id}`)}
            onDone={() => show()}
          />
        </>
      )}
    </div>
  )
}

function SaveChanges({ view, shape, onDone }: { view: View; shape: Shape; onDone: () => Promise<unknown> }) {
  const { t } = useTranslation()
  const { mutate, isPending, error } = useMutation({
    mutationFn: () => send('PATCH', `/views/${view.id}`, { marker: view.marker, shape }),
    onSuccess: onDone,
  })
  return (
    <>
      <Button size="sm" disabled={isPending} onClick={() => mutate()}>
        {t('views.saveChanges')}
      </Button>
      <ProblemText error={error} />
    </>
  )
}

function ViewDialog({
  type,
  view,
  trigger,
  title,
  submit,
  onSend,
}: {
  type: EntryType
  view?: View
  trigger: string
  title: string
  submit: string
  onSend: (input: { name: string; shared: boolean; translations: Translations }) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const others = useOtherLanguages()
  const [open, setOpen] = useState(false)
  // Once it is saved, the place to go on from is its tab.
  const saved = useRef(false)
  const [shared, setShared] = useState(view?.shared ?? false)
  // Everyone gets it, so it takes more than being able to look.
  const canShare = type.level === 'edit'
  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        setOpen(open)
        if (open) saved.current = false
        setShared(view?.shared ?? false)
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{trigger}</DialogTrigger>
      <DialogContent
        finalFocus={() => (saved.current && document.querySelector<HTMLElement>('#views [aria-current=page]')) || true}
      >
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
        </DialogHeader>
        <Form
          fields={['name']}
          submit={submit}
          onSend={async ({ name = '', ...rest }) => {
            // An empty one is sent too, because that is how a translation is taken away.
            const translations = Object.fromEntries(others.map(code => [code, { name: rest[`name.${code}`] ?? '' }]))
            await onSend({ name, shared, translations })
            saved.current = true
            setOpen(false)
          }}
        >
          <TextField name="name" label={t('views.name')} defaultValue={view?.name} maxLength={100} autoComplete="off" />
          {others.map(code => (
            <TextField
              key={code}
              name={`name.${code}`}
              label={t('names.in', { name: t('views.name'), language: languageName(code) })}
              defaultValue={view?.translations[code]?.name}
              lang={code}
              maxLength={100}
              autoComplete="off"
            />
          ))}
          {canShare && (
            <SwitchRow
              label={t('views.share')}
              hint={t('views.shareHint', { name: type.plural })}
              checked={shared}
              onChange={setShared}
            />
          )}
        </Form>
      </DialogContent>
    </Dialog>
  )
}

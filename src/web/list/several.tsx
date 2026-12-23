// Choosing entries in a list, and doing the same to all of them at once. Each is changed as if on its
// own, and whatever stayed as it was is named, with why.

import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Trash2Icon, XIcon } from 'lucide-react'
import { type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { daysInTrash, type Linked, type ListedEntry, mostAtOnce, type Outcome } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { canPlan } from '../../shared/sending.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { queries, send } from '../api.ts'
import { Duplicate } from '../entry/duplicate.tsx'
import { ValueInput } from '../entry/input.tsx'
import { refreshLists, Sure } from '../entry/trash.tsx'
import { Button } from '../parts/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../parts/dialog.tsx'
import { FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { RadioGroup, RadioGroupItem } from '../parts/radio-group.tsx'
import { Select } from '../parts/select.tsx'
import { useMe } from '../screens/shell.tsx'
import type { Named } from './parts.ts'
import { usePageState } from './return.ts'
import { focusAfter, PlanDialog, SentDialog } from './several-cells.tsx'

/** Which entries of a list are chosen. */
export interface Choice {
  chosen: ReadonlySet<string>
  /** With "range", everything from the one clicked before up to this one goes the same way. */
  onToggle: (id: string, range: boolean) => void
  onAll: (on: boolean) => void
}

/** What is chosen is forgotten once the list shows something else. */
export function useChoice(items: ListedEntry[] = [], list: string) {
  const [state, setState] = usePageState('selection', { list, ids: new Set<string>() })
  const anchor = useRef<string>(undefined)
  const ids = state.list === list ? state.ids : new Set<string>()
  const byId = new Map(items.map(each => [each.id, each]))
  const shown = [...byId.keys()]
  const keep = (kept: Iterable<string>) => setState({ list, ids: new Set(kept) })
  const choice: Choice = {
    chosen: ids,
    onToggle: (id, range) => {
      const on = !ids.has(id)
      const from = range && anchor.current ? shown.indexOf(anchor.current) : -1
      const to = shown.indexOf(id)
      const some = from < 0 ? [id] : shown.slice(Math.min(from, to), Math.max(from, to) + 1)
      const next = new Set(ids)
      for (const each of some)
        if (!on) next.delete(each)
        else if (next.size < mostAtOnce) next.add(each)
      anchor.current = id
      keep(next)
    },
    onAll: on => keep(on ? shown.slice(0, mostAtOnce) : []),
  }
  // In the order of the list. Those it doesn't show any more aren't chosen.
  const chosen = shown.flatMap(id => (ids.has(id) ? [byId.get(id)!] : []))
  return { choice, chosen, keep, isAll: chosen.length === Math.min(shown.length, mostAtOnce) }
}

export type Done = 'changed' | 'deleted' | 'restored' | 'sent' | 'unsent' | 'planned'

/** What happened to the last ones, and what can be done next about it. */
export interface Said {
  done: Done
  outcome: Outcome
  titles: Map<string, string>
  next?: { label: string; run: () => Promise<Outcome>; done: Done }
  /** Those that were done although fields were empty, with the names of those fields. */
  missing?: { id: string; names: string }[]
}

interface Props {
  /** In the language the list is shown in. */
  type: EntryType
  parts: Named[]
  language: string | undefined
  chosen: ListedEntry[]
  isAll: boolean
  onAll: () => void
  onKeep: (ids: Iterable<string>) => void
}

export function ChosenBar({ type, parts, language, chosen, isAll, onAll, onKeep }: Props) {
  const { t } = useTranslation()
  const { access } = useMe()
  const [said, setSaid] = useState<Said>()
  const told = useRef<HTMLParagraphElement>(null)
  const bar = useRef<HTMLElement>(null)
  const isShown = chosen.length > 0 || said !== undefined
  useClearOf(bar, isShown)
  if (!isShown) return null

  const canEdit = type.level === 'edit'
  const canSend = type.sending && canPlan(access, type.level)
  const titles = new Map(chosen.map(each => [each.id, each.title || t('entry.untitled')]))
  const inLanguage = language ? { language } : {}
  const entries = chosen.map(({ id, marker }) => ({ id, marker }))
  const tell = async (done: Done, outcome: Outcome, more: Pick<Said, 'next' | 'missing'> = {}) => {
    setSaid({ done, outcome, titles: new Map([...(said?.titles ?? []), ...titles]), ...more })
    // Those that were deleted are gone, and those that weren't are still to do.
    if (done === 'deleted') onKeep(outcome.failed.map(each => each.id))
    if (done === 'restored') onKeep(outcome.done)
    await Promise.all([
      refreshLists(),
      ...['releases', 'sends', 'calendar', 'to-send'].map(name => queries.invalidateQueries({ queryKey: [name] })),
    ])
    told.current?.focus()
  }
  const cells = { type, parts, language, chosen, finalFocus: told, onDone: tell }
  const undo = (outcome: Outcome): Said['next'] =>
    outcome.done.length
      ? {
          label: t('several.undo'),
          done: 'restored',
          run: () =>
            send<Outcome>('POST', '/several/restore', {
              entries: outcome.done.map(id => ({ id })),
              ...inLanguage,
            }),
        }
      : undefined
  return (
    <section ref={bar} {...panel('bar', 'flex-col items-stretch')} aria-label={t('several.title')}>
      <Told said={said} type={type} told={told} onNext={tell} onClose={() => setSaid(undefined)} />
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="me-auto text-sm font-medium tabular-nums">
            {t('several.chosen', { count: chosen.length })}
            {chosen.length === mostAtOnce && (
              <span className="font-normal text-muted-foreground"> {t('several.full')}</span>
            )}
          </p>
          {canEdit && (
            <ChangeDialog
              type={type}
              chosen={chosen}
              finalFocus={told}
              work={body => send<Outcome>('POST', '/several/change', { entries, ...inLanguage, ...body })}
              onDone={outcome => tell('changed', outcome)}
            />
          )}
          {canSend && (
            <>
              <PlanDialog {...cells} />
              <SentDialog {...cells} />
            </>
          )}
          {canEdit && chosen.length === 1 && <Duplicate entry={chosen[0]!} language={language} />}
          {canEdit && (
            <DeleteSeveral
              chosen={chosen}
              finalFocus={told}
              work={() => send<Outcome>('POST', '/several/trash', { entries, ...inLanguage })}
              onDone={outcome => tell('deleted', outcome, { next: undo(outcome) })}
            />
          )}
          {!isAll && (
            <Button variant="ghost" onClick={onAll}>
              {t('several.chooseAll')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => onKeep([])}>
            {t('several.none')}
          </Button>
        </div>
      )}
    </section>
  )
}

/**
 * While the bar shows, it never hides the end of the list: when it comes, or grows to say what happened, the page moves
 * up by as much as it would cover. Moving through the list by keyboard stops short of it too.
 */
function useClearOf(bar: RefObject<HTMLElement | null>, isShown: boolean) {
  useEffect(() => {
    const element = bar.current
    if (!element || !isShown) return
    const page = document.documentElement
    const watch = new ResizeObserver(() => {
      page.style.scrollPaddingBottom = `${element.offsetHeight + 24}px`
      const above = element.previousElementSibling?.getBoundingClientRect()
      const top = element.getBoundingClientRect().top
      if (!above || above.bottom <= top || above.bottom > innerHeight) return
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      scrollBy({ top: above.bottom - top + 8, behavior: still ? 'instant' : 'smooth' })
    })
    watch.observe(element)
    return () => {
      watch.disconnect()
      page.style.scrollPaddingBottom = ''
    }
  }, [bar, isShown])
}

/** Says what happened. Whatever stayed as it was is named, with why. */
function Told({
  said,
  type,
  told,
  onNext,
  onClose,
}: {
  said: Said | undefined
  type: EntryType
  told: RefObject<HTMLParagraphElement | null>
  onNext: (done: Done, outcome: Outcome) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const next = useMutation({
    mutationFn: () => said!.next!.run(),
    onSuccess: outcome => onNext(said!.next!.done, outcome),
  })
  const { done = [], failed = [] } = said?.outcome ?? {}
  const missing = said?.missing ?? []
  const named = (id: string) => (
    <Link to="/entries/$id" params={{ id }} className="font-medium hover:underline">
      {said!.titles.get(id) ?? t('entry.untitled')}
    </Link>
  )
  return (
    <div className={said ? 'flex flex-col gap-2' : 'contents'}>
      <div className={said ? 'flex flex-wrap items-center gap-2' : 'contents'}>
        {/* There before anything happens, so that what it says is read out. */}
        <p ref={told} role="status" tabIndex={-1} className="me-auto text-sm outline-none empty:sr-only">
          {said && done.length > 0 && t(`several.${said.done}`, { count: done.length })}
          {said && failed.length > 0 && ` ${t('several.failed', { count: failed.length })}`}
          {missing.length > 0 && ` ${t('several.emptyThen', { count: missing.length })}`}
        </p>
        {said?.next && (
          <Button variant="outline" size="sm" disabled={next.isPending} onClick={() => next.mutate()}>
            {said.next.label}
          </Button>
        )}
        {said && (
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label={t('close')}
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
      </div>
      <ProblemText error={next.error} />
      {failed.length + missing.length > 0 && (
        <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
          {failed.map(({ id, problems }) => (
            <li key={id}>
              {named(id)}: <Reason type={type} problems={problems} />
            </li>
          ))}
          {missing.map(({ id, names }) => (
            <li key={id}>
              {named(id)}: {t('sending.wasMissing', { names })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const reasons = ['changed', 'in_trash', 'not_in_trash', 'not_found', 'not_allowed', 'required', 'is_running'] as const

/** Why one entry stayed as it was. */
function Reason({ type, problems }: { type: EntryType; problems: Problem[] }) {
  const { t } = useTranslation()
  const [first] = problems
  if (!first) return null
  const names = problems
    .map(({ field }) => {
      const key = field?.replace(/^values\./, '')
      return type.fields.find(each => each.key === key)?.name ?? key
    })
    .join(', ')
  const reason = first.field === 'going' ? 'not_going' : reasons.find(each => each === first.code)
  return reason ? t(`several.reasons.${reason}`, { names }) : problems.map(each => problemText(t, each)).join(' ')
}

/** Fields that can be changed for several at once: not their names, nor what they write at length. */
const canChange = (field: Field) =>
  !field.hidden && !field.title && !field.running && !['rich_text', 'file'].includes(field.kind)
const holdsList = (field: Field) => ['tags', 'choices'].includes(field.kind) || (field.kind === 'link' && field.many)

type Way = 'add' | 'remove' | 'set' | 'empty'
type Change =
  { values: Record<string, unknown> } | { add: Record<string, unknown> } | { remove: Record<string, unknown> }

function ChangeDialog({
  type,
  chosen,
  finalFocus,
  work,
  onDone,
}: {
  type: EntryType
  chosen: ListedEntry[]
  finalFocus: RefObject<HTMLElement | null>
  work: (body: Change) => Promise<Outcome>
  onDone: (outcome: Outcome) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [fieldId, setFieldId] = useState('')
  const [way, setWay] = useState<Way>('set')
  const [value, setValue] = useState<unknown>()
  const [picked, setPicked] = useState<Linked[]>([])
  const worked = useRef(false)
  const fields = type.fields.filter(canChange)
  const field = fields.find(each => each.id === fieldId)
  const ways: Way[] = field && holdsList(field) ? ['add', 'remove', 'set', 'empty'] : ['set', 'empty']
  const change = useMutation({
    mutationFn: () =>
      work(
        way === 'empty'
          ? { values: { [field!.key]: null } }
          : way === 'set'
            ? { values: { [field!.key]: value } }
            : ({ [way]: { [field!.key]: value } } as Change),
      ),
    onSuccess: async outcome => {
      worked.current = true
      setOpen(false)
      await onDone(outcome)
    },
  })
  // A toggle starts with neither, so that Change can't set No by itself.
  const isReady =
    field !== undefined && (way === 'empty' || (field.kind === 'toggle' ? typeof value === 'boolean' : !isEmpty(value)))
  const choose = (next: string) => {
    const field = fields.find(each => each.id === next)
    setFieldId(next)
    setWay(field && holdsList(field) ? 'add' : 'set')
    setValue(undefined)
  }
  const label = field ? t('several.value', { name: field.name }) : ''
  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        setOpen(open)
        change.reset()
        if (open) worked.current = false
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>{t('several.change')}</DialogTrigger>
      <DialogContent finalFocus={focusAfter(worked, finalFocus)}>
        <DialogHeader>
          <DialogTitle>{t('several.changeTitle', { count: chosen.length })}</DialogTitle>
          <DialogDescription>{t('several.changeHint')}</DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          className="flex flex-col gap-4"
          onSubmit={event => {
            event.preventDefault()
            if (isReady) change.mutate()
          }}
        >
          <Row>
            <FieldLabel htmlFor={`${id}-field`}>{t('several.field')}</FieldLabel>
            <Select id={`${id}-field`} value={fieldId} onChange={({ target }) => choose(target.value)}>
              <option value="" disabled>
                {t('several.chooseField')}
              </option>
              {fields.map(each => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </Select>
          </Row>
          {field && (
            <Row>
              <FieldLabel htmlFor={`${id}-how`}>{t('several.how')}</FieldLabel>
              <Select id={`${id}-how`} value={way} onChange={({ target }) => setWay(target.value as Way)}>
                {ways.map(each => (
                  <option key={each} value={each}>
                    {t(`several.ways.${each}`)}
                  </option>
                ))}
              </Select>
            </Row>
          )}
          {field && way !== 'empty' && (
            <Row>
              <span id={`${id}-value-label`} className="text-sm font-medium">
                {label}
              </span>
              {field.kind === 'toggle' ? (
                <RadioGroup
                  aria-labelledby={`${id}-value-label`}
                  className="flex flex-wrap gap-x-6"
                  value={typeof value === 'boolean' ? value : null}
                  onValueChange={setValue}
                >
                  {[true, false].map(each => (
                    <FieldLabel key={String(each)} className="w-auto font-normal">
                      <RadioGroupItem value={each} />
                      {t(each ? 'entry.yes' : 'entry.no')}
                    </FieldLabel>
                  ))}
                </RadioGroup>
              ) : (
                <ValueInput
                  // Each field has an input of its own, so that nothing half typed moves along.
                  key={field.id}
                  field={field}
                  value={value}
                  onChange={setValue}
                  attributes={{
                    id: `${id}-value`,
                    ...(field.kind === 'choices' || field.kind === 'link' ? {} : { 'aria-label': label }),
                  }}
                  linked={picked}
                  onPicked={each => setPicked(all => [...all, each])}
                  self={undefined}
                />
              )}
            </Row>
          )}
          <ProblemText error={change.error} />
        </form>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
          <Button type="submit" form={`${id}-form`} disabled={!isReady || change.isPending}>
            {t('several.change')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DeleteSeveral({
  chosen,
  finalFocus,
  work,
  onDone,
}: {
  chosen: ListedEntry[]
  finalFocus: RefObject<HTMLElement | null>
  work: () => Promise<Outcome>
  onDone: (outcome: Outcome) => Promise<void>
}) {
  const { t } = useTranslation()
  const result = useRef<Outcome>(undefined)
  return (
    <Sure
      trigger={
        <DialogTrigger render={<Button variant="ghost" className="text-muted-foreground" />}>
          <Trash2Icon data-icon="inline-start" />
          {t('several.delete')}
        </DialogTrigger>
      }
      title={t('several.deleteSure', { count: chosen.length })}
      hint={<p>{t('several.deleteHint', { days: daysInTrash })}</p>}
      action={t('several.delete')}
      finalFocus={focusAfter(result, finalFocus)}
      onOpen={() => {
        result.current = undefined
      }}
      work={async () => {
        result.current = await work()
      }}
      onDone={() => onDone(result.current!)}
    />
  )
}

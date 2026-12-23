// The same cell of several entries at once: when it goes, or that it went.

import { useMutation } from '@tanstack/react-query'
import { type RefObject, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry, Outcome, SentOutcome } from '../../shared/entries.ts'
import { localTime, momentAt } from '../../shared/fields/date.ts'
import type { EntryType } from '../../shared/types.ts'
import { cellOf } from '../../shared/views.ts'
import { send } from '../api.ts'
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
import { FieldDescription, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { Select } from '../parts/select.tsx'
import { useMe } from '../screens/shell.tsx'
import type { Named } from './parts.ts'
import type { Done, Said } from './several.tsx'

/** Once the work is done, the focus goes to what says how it went. Closed without it, back where it was. */
export const focusAfter = (worked: RefObject<unknown>, to: RefObject<HTMLElement | null>) => (): HTMLElement | true =>
  worked.current && to.current ? to.current : true

interface Props {
  type: EntryType
  parts: Named[]
  language: string | undefined
  chosen: ListedEntry[]
  finalFocus: RefObject<HTMLElement | null>
  onDone: (done: Done, outcome: Outcome, more?: Pick<Said, 'next' | 'missing'>) => Promise<void>
}

/** The cells the list shows, starting with one in its own language, and the marker of each entry's. */
function useCell(type: EntryType, parts: Named[], language: string | undefined) {
  const cells = parts.filter(each => cellOf(each.ref))
  const here = language ?? type.language
  const [where, setWhere] = useState(() => (cells.find(each => cellOf(each.ref)!.language === here) ?? cells[0])?.ref)
  const cell = where ? cellOf(where) : undefined
  const releaseIn = (entry: ListedEntry) =>
    entry.grid?.releases.find(each => each.channel === cell!.channel && each.language === cell!.language)
  const body = (some: ListedEntry[]) => ({
    language: cell!.language,
    channel: cell!.channel,
    cells: some.map(entry => ({ entry: entry.id, marker: releaseIn(entry)?.marker ?? 0 })),
  })
  return { cells, where, setWhere, releaseIn, body }
}

function Where({ id, label, cell }: { id: string; label: string; cell: ReturnType<typeof useCell> }) {
  return (
    <Row>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select id={id} value={cell.where} onChange={({ target }) => cell.setWhere(target.value)}>
        {cell.cells.map(each => (
          <option key={each.ref} value={each.ref}>
            {each.name}
          </option>
        ))}
      </Select>
    </Row>
  )
}

/** A dialog that, once its work is done, hands the focus to what says how it went. */
function useWork<T, V = void>(work: (given: V) => Promise<T>, then: (result: T) => Promise<void>) {
  const [open, setOpen] = useState(false)
  const worked = useRef(false)
  const run = useMutation({
    mutationFn: work,
    onSuccess: async result => {
      worked.current = true
      setOpen(false)
      await then(result)
    },
  })
  const onOpenChange = (open: boolean) => {
    setOpen(open)
    run.reset()
    if (open) worked.current = false
  }
  return { open, onOpenChange, run, worked }
}

/** When the same cell of each goes out: a day, and a time if someone likes. */
export function PlanDialog({ type, parts, language, chosen, finalFocus, onDone }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone } = useMe()
  const cell = useCell(type, parts, language)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const dialog = useWork(
    (clear: boolean) =>
      send<Outcome>('POST', '/several/plan', {
        ...cell.body(chosen),
        planned: clear ? null : time ? momentAt(`${day} ${time}`, timeZone) : day,
      }),
    outcome => onDone('planned', outcome),
  )
  if (!cell.cells.length) return null
  const { run } = dialog
  const plan = (clear: boolean) => run.mutate(clear)
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>{t('planning.plan')}</DialogTrigger>
      <DialogContent finalFocus={focusAfter(dialog.worked, finalFocus)}>
        <DialogHeader>
          <DialogTitle>{t('several.planTitle', { count: chosen.length })}</DialogTitle>
          <DialogDescription>{t('several.planHint')}</DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          className="flex flex-col gap-4"
          onSubmit={event => {
            event.preventDefault()
            if (day && !run.isPending) plan(false)
          }}
        >
          <Where id={`${id}-where`} label={t('several.whereTo')} cell={cell} />
          <div className="flex flex-wrap items-end gap-3">
            <Row className="w-auto">
              <FieldLabel htmlFor={`${id}-day`}>{t('sending.day')}</FieldLabel>
              <Input
                id={`${id}-day`}
                type="date"
                value={day}
                required
                aria-describedby={`${id}-day-hint`}
                onChange={({ target }) => setDay(target.value)}
              />
            </Row>
            <Row className="w-auto">
              <FieldLabel htmlFor={`${id}-time`}>{t('sending.time')}</FieldLabel>
              <Input id={`${id}-time`} type="time" value={time} onChange={({ target }) => setTime(target.value)} />
            </Row>
          </div>
          <FieldDescription id={`${id}-day-hint`}>{t('sending.plannedHint')}</FieldDescription>
          <ProblemText error={run.error} />
        </form>
        <DialogFooter>
          {chosen.some(each => cell.releaseIn(each)?.planned) && (
            <Button variant="ghost" className="sm:me-auto" disabled={run.isPending} onClick={() => plan(true)}>
              {t('sending.noPlan')}
            </Button>
          )}
          <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
          <Button type="submit" form={`${id}-form`} disabled={!day || run.isPending} focusableWhenDisabled>
            {t('several.planIt')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What the time inputs of a browser take. */
const inputTime = (at: string, zone: string) => localTime(at, zone).slice(0, 16).replace(' ', 'T')

/** The same cell of each: where it went, in one language. */
export function SentDialog({ type, parts, language, chosen, finalFocus, onDone }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone } = useMe()
  const cell = useCell(type, parts, language)
  const [when, setWhen] = useState('')
  const [note, setNote] = useState('')
  // It is done at once, also where fields are empty. The bar names those, beside Undo, and each send keeps them.
  const body = () => ({
    ...cell.body(chosen),
    ...(when ? { at: momentAt(when.replace('T', ' '), timeZone) } : {}),
    ...(note.trim() ? { note } : {}),
    anyway: true,
  })
  const dialog = useWork(
    () => send<SentOutcome>('POST', '/several/sent', body()),
    async ({ sends, ...outcome }) => {
      const entryOf = new Map(sends.map(each => [each.id, each.entry]))
      const back = (id: string) => entryOf.get(id) ?? id
      const undo = {
        label: t('several.undo'),
        done: 'unsent' as const,
        run: async () => {
          const taken = await send<Outcome>('POST', '/several/unsend', { sends: sends.map(each => each.id) })
          // The bar speaks of entries, so each send is said as its entry.
          return { done: taken.done.map(back), failed: taken.failed.map(each => ({ ...each, id: back(each.id) })) }
        },
      }
      const missing = sends
        .filter(each => each.missing.length)
        .map(each => ({ id: each.entry, names: each.missing.map(one => one.name).join(', ') }))
      await onDone('sent', outcome, { ...(sends.length ? { next: undo } : {}), missing })
    },
  )
  if (!cell.cells.length) return null
  const { run } = dialog
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>{t('several.markSent')}</DialogTrigger>
      <DialogContent finalFocus={focusAfter(dialog.worked, finalFocus)}>
        <DialogHeader>
          <DialogTitle>{t('several.sentTitle', { count: chosen.length })}</DialogTitle>
          <DialogDescription>{t('several.sentHint')}</DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          className="flex flex-col gap-4"
          onSubmit={event => {
            event.preventDefault()
            run.mutate()
          }}
        >
          <Where id={`${id}-where`} label={t('several.where')} cell={cell} />
          <Row className="w-auto">
            <FieldLabel htmlFor={`${id}-when`}>{t('sending.when')}</FieldLabel>
            <Input
              id={`${id}-when`}
              type="datetime-local"
              className="w-auto"
              value={when}
              max={inputTime(new Date().toISOString(), timeZone)}
              aria-describedby={`${id}-when-hint`}
              onChange={({ target }) => setWhen(target.value)}
            />
            <FieldDescription id={`${id}-when-hint`}>{t('sending.whenHint')}</FieldDescription>
          </Row>
          <Row>
            <FieldLabel htmlFor={`${id}-note`}>{t('sending.note')}</FieldLabel>
            <Input id={`${id}-note`} maxLength={2000} value={note} onChange={({ target }) => setNote(target.value)} />
          </Row>
          <ProblemText error={run.error} />
        </form>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
          <Button type="submit" form={`${id}-form`} disabled={run.isPending}>
            {t('several.markSent')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

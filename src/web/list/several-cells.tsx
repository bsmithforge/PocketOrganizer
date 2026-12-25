// The same cell of several entries at once: when it goes, or that it went.

import { useMutation } from '@tanstack/react-query'
import { type RefObject, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry, Outcome, SentOutcome } from '../../shared/entries.ts'
import { localTime, momentAt } from '../../shared/fields/date.ts'
import type { EntryType } from '../../shared/types.ts'
import { cellOf } from '../../shared/views.ts'
import { send } from '../api.ts'
import { PlaceZone } from '../entry/day-time.tsx'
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
import { PlanDay } from '../sending/plan.tsx'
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

const every = 'every:'

/**
 * The cells the list shows, starting with one in its own language, and the marker of each entry's. Planning can also
 * choose a channel in every language it takes, as one choice.
 */
function useCell(type: EntryType, parts: Named[], language: string | undefined, offerEvery = false) {
  const { t } = useTranslation()
  const cells = parts.filter(each => cellOf(each.ref))
  const here = language ?? type.language
  const [where, setWhere] = useState(() => (cells.find(each => cellOf(each.ref)!.language === here) ?? cells[0])?.ref)
  const channelOf = (part: Named) => cellOf(part.ref)!.channel
  const options = cells.flatMap(part => {
    const same = cells.filter(each => channelOf(each) === channelOf(part))
    return offerEvery && same.length > 1 && same[0] === part
      ? [{ ref: `${every}${channelOf(part)}`, name: t('several.everyLanguage', { channel: part.channel }) }, part]
      : [part]
  })
  const chosen = cells
    .filter(each => (where?.startsWith(every) ? channelOf(each) === where.slice(every.length) : each.ref === where))
    .map(each => cellOf(each.ref)!)
  const releaseOf = (entry: ListedEntry, cell: { channel: string; language: string }) =>
    entry.grid?.releases.find(each => each.channel === cell.channel && each.language === cell.language)
  const releasesIn = (entry: ListedEntry) => chosen.flatMap(cell => releaseOf(entry, cell) ?? [])
  /** One request for each language, which is what the address takes. */
  const bodies = (some: ListedEntry[]) =>
    chosen.map(cell => ({
      language: cell.language,
      channel: cell.channel,
      cells: some.map(entry => ({ entry: entry.id, marker: releaseOf(entry, cell)?.marker ?? 0 })),
    }))
  return { cells, options, where, setWhere, releasesIn, bodies }
}

/** How it went for each entry over all the requests: done where each one was, and why not where one wasn't. */
function together(outcomes: Outcome[]): Outcome {
  const failed = [...new Map(outcomes.flatMap(each => each.failed).map(each => [each.id, each])).values()]
  const done = [...new Set(outcomes.flatMap(each => each.done))].filter(id => !failed.some(each => each.id === id))
  return { done, failed }
}

function Where({ id, label, cell }: { id: string; label: string; cell: ReturnType<typeof useCell> }) {
  return (
    <Row>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select id={id} value={cell.where} onChange={({ target }) => cell.setWhere(target.value)}>
        {cell.options.map(each => (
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
  const cell = useCell(type, parts, language, true)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const dialog = useWork(
    async (clear: boolean) => {
      const planned = clear ? null : time ? momentAt(`${day} ${time}`, timeZone) : day
      const outcomes: Outcome[] = []
      for (const body of cell.bodies(chosen))
        outcomes.push(await send<Outcome>('POST', '/several/plan', { ...body, planned }))
      return together(outcomes)
    },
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
          <PlanDay
            id={`${id}-day`}
            day={day}
            time={time}
            quick
            describedBy={`${id}-day-hint`}
            onChange={(day, time) => {
              setDay(day)
              setTime(time)
            }}
          />
          <FieldDescription id={`${id}-day-hint`}>{t('sending.plannedHint')}</FieldDescription>
          <ProblemText error={run.error} />
        </form>
        <DialogFooter>
          {chosen.some(each => cell.releasesIn(each).some(release => release.planned)) && (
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
    ...cell.bodies(chosen)[0]!,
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
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                id={`${id}-when`}
                type="datetime-local"
                className="w-auto"
                value={when}
                max={inputTime(new Date().toISOString(), timeZone)}
                aria-describedby={`${id}-when-hint`}
                onChange={({ target }) => setWhen(target.value)}
              />
              <PlaceZone />
            </div>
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

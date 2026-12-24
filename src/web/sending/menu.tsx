// The short menu of one channel in one language: plan it, mark it sent, hold it, or say it isn't going. The page and
// a channel's cell in a list use this same one. Planning a whole language, or a channel in every language, is here too.

import { useMutation } from '@tanstack/react-query'
import { CalendarIcon, ChevronDownIcon, FileTextIcon, PauseIcon, SendIcon, Undo2Icon, XIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Grid, Label, Plan, Release } from '../../shared/sending.ts'
import { send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { Dialog } from '../parts/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../parts/dropdown-menu.tsx'
import { FieldError } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'
import { useMe } from '../screens/shell.tsx'
import { Details } from './cell.tsx'
import { plannedOf, soonDays } from './days.ts'
import { labelText, planText } from './label.ts'
import { When } from './plan.tsx'
import { useMarkSent } from './sends.tsx'
import { type Cell, cellPath, refresh } from './work.ts'

export interface ChannelMenuProps extends Cell {
  /** Such as "Blog, French", or only "Blog" where there is one language. */
  title: string
  label: Label
  mayPlan: boolean
  mayWrite: boolean
  /** Saves the entry first, so that what is marked sent is what was written. */
  before?: (() => Promise<boolean>) | undefined
  /** Opens the menu, as an item of Next does. Each new number opens it again. */
  reach?: number | undefined
  /** Where the button sits: at the end of a line, or at the start of a cell in a table. */
  align?: 'start' | 'end' | undefined
  className?: string | undefined
}

const quiet =
  'h-auto min-h-8 justify-start px-1.5 py-1 text-start font-normal whitespace-normal data-[label=due]:font-semibold data-[label=due]:text-primary data-[label=not_going]:text-muted-foreground'

/**
 * One button that says how it stands. Someone who may only look sees the words, and the button only to read what
 * went out.
 */
export function ChannelMenu({
  title,
  label,
  mayPlan,
  mayWrite,
  before,
  reach,
  align = 'end',
  className,
  ...cell
}: ChannelMenuProps) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'when' | 'details'>()
  const trigger = useRef<HTMLButtonElement>(null)
  const { entry, release } = cell
  const path = cellPath(cell)
  const said = labelText(label, timeZone, t)
  const back = () => document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(path)}"]`)?.focus()
  const change = useMutation({
    mutationFn: (patch: { planned?: string | null; hold?: boolean }) =>
      send<Release>('PATCH', path, { marker: release.marker, ...patch }),
    onSettled: () => refresh(entry),
  })
  const going = useMutation({
    mutationFn: (going: boolean) => send<Release>('PATCH', path, { marker: release.marker, going }),
    onSuccess: async (after, going) => {
      await refresh(entry)
      if (going) return
      // Saying it isn't going clears its plan and its hold, so Undo brings them back.
      const was = release
      notify({
        text: t('planning.wontGo', { name: title }),
        undo: async () => {
          await send('PATCH', path, {
            marker: after.marker,
            going: true,
            planned: plannedOf(was.planned),
            hold: was.hold,
          })
          await refresh(entry)
        },
        afterUndo: back,
      })
    },
    onError: () => refresh(entry),
  })
  const { mark, failed } = useMarkSent({ ...cell, before, afterUndo: back })
  const isBusy = change.isPending || going.isPending || mark.isPending

  useEffect(() => {
    if (!reach || !trigger.current) return
    trigger.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
    trigger.current.focus({ preventScroll: true })
    setOpen(true)
  }, [reach])

  const button = {
    ref: trigger,
    variant: 'ghost',
    size: 'sm',
    'data-slot': 'channel-state',
    'data-label': label.is,
    'data-cell': path,
    'aria-label': t('sending.cell', { name: title, label: said }),
    className: `${quiet} ${className ?? ''}`,
  } as const
  const details = dialog === 'details' && (
    <Details
      {...cell}
      title={title}
      mayPlan={mayPlan}
      mayWrite={mayWrite}
      before={before}
      close={() => setDialog(undefined)}
    />
  )
  if (!mayPlan) {
    // Without planning, the button leads straight to the channel's text, or to what went out.
    if (!mayWrite && !release.sent)
      return (
        <span data-slot="channel-state" data-label={label.is} className={`${quiet} px-0 text-muted-foreground`}>
          {said}
        </span>
      )
    return (
      <>
        <Button {...button} aria-haspopup="dialog" onClick={() => setDialog('details')}>
          {said}
        </Button>
        {details}
      </>
    )
  }
  return (
    <span className={`flex min-w-0 flex-col ${align === 'end' ? 'items-end' : 'items-start'}`}>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger render={<Button {...button} disabled={isBusy} focusableWhenDisabled />}>
          {said}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-auto max-w-80 min-w-60" aria-label={title}>
          <p aria-hidden className="px-1.5 pt-1 pb-1.5 text-sm font-medium break-words">
            {title}
          </p>
          {release.going && (
            <Days
              label={t(release.planned ? 'planning.anotherDay' : 'planning.forDay')}
              planned={release.planned}
              onDay={day => change.mutate({ planned: day })}
              onOther={() => setDialog('when')}
            />
          )}
          <DropdownMenuSeparator />
          {release.going && (
            <DropdownMenuItem onClick={() => mark.mutate()}>
              <SendIcon />
              {t(release.sent ? 'sending.markSentAgain' : 'sending.markSent')}
            </DropdownMenuItem>
          )}
          {release.going && (release.planned || release.hold) && (
            <DropdownMenuCheckboxItem
              checked={release.hold}
              closeOnClick
              onCheckedChange={hold => change.mutate({ hold })}
            >
              <PauseIcon />
              {t('sending.hold')}
            </DropdownMenuCheckboxItem>
          )}
          <DropdownMenuItem onClick={() => going.mutate(!release.going)}>
            {release.going ? <XIcon /> : <Undo2Icon />}
            {t(release.going ? 'sending.not_going' : 'planning.goingAfterAll')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setDialog('details')}>
            <FileTextIcon />
            {t('planning.ownText')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {failed ? (
        <FieldError className="max-w-60">{failed}</FieldError>
      ) : (
        <ProblemText error={mark.error ?? change.error ?? going.error} />
      )}
      {dialog === 'when' && (
        <Dialog open onOpenChange={is => is || setDialog(undefined)}>
          <When
            entry={entry}
            title={t('planning.planFor', { name: title })}
            releases={[release]}
            close={() => setDialog(undefined)}
          />
        </Dialog>
      )}
      {details}
    </span>
  )
}

/** The days a plan is most often for, then any other day and time. */
function Days({
  label,
  planned,
  onDay,
  onOther,
}: {
  label: string
  planned?: Plan | null | undefined
  onDay: (day: string) => void
  onOther: () => void
}) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      <div className="flex flex-wrap gap-1 px-1 pb-1">
        {soonDays(timeZone, t).map(({ day, name }) => (
          <DropdownMenuItem
            key={day}
            data-slot="plan-day"
            data-current={(planned?.day === day && !planned.at) || undefined}
            className="rounded-full border border-border px-2.5 data-current:border-primary data-current:font-medium"
            onClick={() => onDay(day)}
          >
            {name}
          </DropdownMenuItem>
        ))}
      </div>
      <DropdownMenuItem onClick={onOther}>
        <CalendarIcon />
        {t('planning.otherDay')}
      </DropdownMenuItem>
    </DropdownMenuGroup>
  )
}

/**
 * Plans several cells for one day in one change: every channel of a language, or one channel in every language.
 * Undo puts back the plans each had.
 */
export function PlanAll({
  entry,
  releases,
  title,
  names,
  left,
  done,
  children,
}: {
  entry: string
  releases: Release[]
  /** Such as "Plan every channel in French". */
  title: string
  /** What the cells are, when they are named. */
  names: string[]
  /** Which cells were left as they were, and why. */
  left?: string | undefined
  /** What the notice says, given the day. */
  done: (day: string) => string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const [open, setOpen] = useState(false)
  const [isAsking, setAsking] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const plan = useMutation({
    mutationFn: (day: string) =>
      send<Grid>('PATCH', `/entries/${entry}/releases`, {
        planned: day,
        cells: releases.map(({ language, channel, marker }) => ({ language, channel, marker })),
      }),
    onSuccess: async (grid, day) => {
      await refresh(entry)
      const was = releases
      notify({
        text: [done(planText({ day }, timeZone, t)), left].filter(Boolean).join(' '),
        undo: async () => {
          // One change for each plan they had before.
          const groups = Map.groupBy(was, each => plannedOf(each.planned))
          for (const [planned, cells] of groups)
            await send('PATCH', `/entries/${entry}/releases`, {
              planned,
              cells: cells.map(({ language, channel }) => ({
                language,
                channel,
                marker: grid.releases.find(each => each.language === language && each.channel === channel)!.marker,
              })),
            })
          await refresh(entry)
        },
        afterUndo: () => trigger.current?.focus(),
      })
    },
    onError: () => refresh(entry),
  })
  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <Button
              ref={trigger}
              variant="ghost"
              size="sm"
              data-slot="plan-all"
              aria-label={title}
              className="-mx-1.5 gap-1 px-1.5 font-medium"
              disabled={plan.isPending}
              focusableWhenDisabled
            />
          }
        >
          {children}
          <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto max-w-80 min-w-60" aria-label={title}>
          <Days label={title} onDay={day => plan.mutate(day)} onOther={() => setAsking(true)} />
        </DropdownMenuContent>
      </DropdownMenu>
      <ProblemText error={plan.error} />
      {isAsking && (
        <Dialog open onOpenChange={is => is || setAsking(false)}>
          <When
            entry={entry}
            title={title}
            names={names}
            left={left}
            releases={releases}
            close={() => setAsking(false)}
          />
        </Dialog>
      )}
    </>
  )
}

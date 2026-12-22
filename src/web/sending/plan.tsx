// A day, and optionally a time, for one release or for a whole language or channel.

import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { localTime, momentAt } from '../../shared/fields/date.ts'
import type { Release } from '../../shared/sending.ts'
import { queries, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { useMe } from '../screens/shell.tsx'
import { refresh } from './work.ts'

interface PlanProps {
  entry: string
  releases: Release[]
  title: string
  names?: string[] | undefined
}

export function Plan({ children, ...props }: PlanProps & { children: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="ghost" aria-label={props.title} />}>{children}</DialogTrigger>
      {open && <When {...props} close={() => setOpen(false)} />}
    </Dialog>
  )
}

export function When({ entry, title, names, releases, close }: PlanProps & { close: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const { timeZone } = useMe()
  // Stay with the plans we opened. A later refresh mustn't give us permission to overwrite a newer one.
  const [cells] = useState(releases)
  const planned = cells[0]?.planned
  const same = cells.every(each => each.planned?.day === planned?.day && each.planned?.at === planned?.at)
  const [day, setDay] = useState(same ? (planned?.day ?? '') : '')
  const [time, setTime] = useState(same && planned?.at ? localTime(planned.at, timeZone).slice(11, 16) : '')
  const save = useMutation({
    mutationFn: (clear: boolean) => {
      const planned = clear ? null : time ? momentAt(`${day} ${time}`, timeZone) : day
      const first = cells[0]!
      if (cells.length === 1)
        return send('PATCH', `/entries/${entry}/releases/${first.language}/${first.channel}`, {
          marker: first.marker,
          planned,
        })
      return send('PATCH', `/entries/${entry}/releases`, {
        planned,
        cells: cells.map(({ language, channel, marker }) => ({ language, channel, marker })),
      })
    },
    onSuccess: async () => {
      await refresh(entry)
      close()
    },
    onError: () => queries.invalidateQueries({ queryKey: ['releases', entry] }),
  })
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="pe-8 leading-snug break-words">{title}</DialogTitle>
        {names && <p className="text-muted-foreground">{t('planning.include', { names: names.join(', ') })}</p>}
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={event => {
          event.stopPropagation()
          event.preventDefault()
          if (day && !save.isPending) save.mutate(false)
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Row className="w-auto">
            <FieldLabel htmlFor={`${id}-day`}>{t('sending.day')}</FieldLabel>
            <Input id={`${id}-day`} type="date" value={day} required onChange={({ target }) => setDay(target.value)} />
          </Row>
          <Row className="w-auto">
            <FieldLabel htmlFor={`${id}-time`}>{t('sending.time')}</FieldLabel>
            <Input id={`${id}-time`} type="time" value={time} onChange={({ target }) => setTime(target.value)} />
          </Row>
        </div>
        <ProblemText error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={!day || save.isPending} focusableWhenDisabled>
            {t('save')}
          </Button>
          {cells.some(each => each.planned) && (
            <Button variant="ghost" disabled={save.isPending} onClick={() => save.mutate(true)}>
              {t('sending.noPlan')}
            </Button>
          )}
        </div>
      </form>
    </DialogContent>
  )
}

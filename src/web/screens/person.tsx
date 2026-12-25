// One person: what they may do, helping them back in, and removing them.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Access } from '../../shared/access.ts'
import { Refused } from '../../shared/errors.ts'
import type { Member, NewLink } from '../../shared/people.ts'
import type { EntryType } from '../../shared/types.ts'
import { ask, queries, send, useTypes } from '../api.ts'
import { AccessEditor } from '../parts/access-editor.tsx'
import { Button } from '../parts/button.tsx'
import { CopyLink } from '../parts/copy-link.tsx'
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
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useWhen } from './people.tsx'
import { Back, NotFound, Page, useMe } from './shell.tsx'

export function PersonScreen() {
  const { t } = useTranslation()
  const { id } = useParams({ from: '/inside/members/$id' })
  const me = useMe()
  const { data: member, error } = useQuery({
    queryKey: ['people', 'one', id],
    queryFn: () => ask<Member>(`/members/${id}`),
  })
  const types = useTypes()
  if (error instanceof Refused && error.problems[0]?.code === 'not_found') return <NotFound />
  if (!member || !types.data) return <ProblemText error={error ?? types.error} />

  const { name, email, marker, canChange } = member
  const isMe = id === me.person.id
  return (
    <Page title={name} before={<Back to="/members">{t('person.back')}</Back>}>
      <p className="-mt-6 text-muted-foreground">
        {email}
        <br />
        <Link to="/activity" search={{ by: id }} className="text-sm text-link hover:underline">
          {t('person.activity', { name })}
        </Link>
      </p>
      {!canChange && (
        <p className="rounded-lg bg-muted px-4 py-3 text-sm">
          {isMe ? t('person.yourself') : t('person.more', { name })}
        </p>
      )}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{t('person.access')}</h2>
        {/* A new marker means someone changed it, so the choices start again from what is true now. */}
        <AccessForm key={marker} member={member} mine={me.access} types={types.data} disabled={!canChange} />
      </section>
      {canChange && (
        <>
          <PasswordHelp member={member} />
          <Remove member={member} />
        </>
      )}
    </Page>
  )
}

const refresh = () => queries.invalidateQueries({ queryKey: ['people'] })

function AccessForm({
  member,
  mine,
  types,
  disabled,
}: {
  member: Member
  mine: Access
  types: EntryType[]
  disabled: boolean
}) {
  const { t } = useTranslation()
  const { id, access, marker } = member
  const [chosen, setChosen] = useState(access)
  const save = useMutation({
    mutationFn: () => send<Member>('PATCH', `/members/${id}`, { access: chosen, marker }),
    onSuccess: refresh,
  })
  const changed = JSON.stringify(chosen) !== JSON.stringify(access)
  return (
    <>
      <AccessEditor
        mine={mine}
        types={types}
        value={chosen}
        onChange={setChosen}
        disabled={disabled || save.isPending}
      />
      <ProblemText error={save.error} />
      {changed && (
        <div {...panel('bar')}>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {t('save')}
          </Button>
          <Button variant="ghost" disabled={save.isPending} onClick={() => setChosen(access)}>
            {t('cancel')}
          </Button>
        </div>
      )}
    </>
  )
}

function PasswordHelp({ member: { id, name, passwordLink } }: { member: Member }) {
  const { t } = useTranslation()
  const when = useWhen()
  const path = `/members/${id}/password-link`
  const make = useMutation({ mutationFn: () => send<NewLink>('POST', path), onSuccess: refresh })
  const cancel = useMutation({
    mutationFn: () => send('DELETE', path),
    onSuccess: () => {
      make.reset()
      return refresh()
    },
  })
  return (
    <section className="flex flex-col items-start gap-3 border-t pt-8">
      <h2 className="text-lg font-medium">{t('person.help')}</h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        {t('person.helpHint', { name })}{' '}
        {passwordLink && !make.data && t('person.helpWaiting', { when: when(passwordLink) })}
      </p>
      {make.data && (
        <div className="w-full max-w-lg">
          <CopyLink link={make.data.link} label={t('person.link')} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!make.data && (
          <Button variant="outline" disabled={make.isPending} onClick={() => make.mutate()}>
            {t('person.makeLink')}
          </Button>
        )}
        {passwordLink && (
          <Button variant="outline" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('person.cancelLink')}
          </Button>
        )}
      </div>
      <ProblemText error={make.error ?? cancel.error} />
    </section>
  )
}

function Remove({ member: { id, name } }: { member: Member }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const remove = useMutation({
    mutationFn: () => send('DELETE', `/members/${id}`),
    onSuccess: async () => {
      await navigate({ to: '/members' })
      await refresh()
    },
  })
  return (
    <section className="flex flex-col items-start gap-3 border-t pt-8">
      <h2 className="text-lg font-medium">{t('person.remove', { name })}</h2>
      <p className="max-w-prose text-sm text-muted-foreground">{t('person.removeHint')}</p>
      <Dialog>
        <DialogTrigger render={<Button variant="destructive" />}>{t('person.remove', { name })}</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pe-8 leading-snug">{t('person.removeSure', { name })}</DialogTitle>
            <DialogDescription>{t('person.removeHint')}</DialogDescription>
          </DialogHeader>
          <ProblemText error={remove.error} />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{t('person.keep')}</DialogClose>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {t('person.remove', { name })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

import { lazy, type ReactNode, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { refreshSession, send } from '../api.ts'
import { AccountName, Form, PasswordField, TextField } from '../parts/form.tsx'
import { Page, useHasSettings, useMe } from './shell.tsx'

/** Loaded when it is needed, since this page comes with the first one. */
const Everything = lazy(async () => ({ default: (await import('../bring/everything.tsx')).Everything }))

/** Your own name, email and password. Taking everything out is here too for someone who has no settings to find it in. */
export function Account() {
  const { t } = useTranslation()
  const { name, email } = useMe().person
  const hasSettings = useHasSettings()
  return (
    <Page title={t('account.title')}>
      <Part title={t('account.name')} fields={['name']} submit={t('account.saveName')}>
        <TextField name="name" label={t('account.name')} defaultValue={name} autoComplete="name" maxLength={100} />
      </Part>
      <Part title={t('account.email')} fields={['email', 'password']} submit={t('account.saveEmail')}>
        <TextField name="email" label={t('account.newEmail')} defaultValue={email} type="email" autoComplete="email" />
        <PasswordField name="password" label={t('account.currentPassword')} />
      </Part>
      <Part
        title={t('account.password')}
        fields={['newPassword', 'password']}
        submit={t('account.savePassword')}
        done={t('account.passwordSaved')}
      >
        <AccountName email={email} />
        <PasswordField name="password" label={t('account.currentPassword')} />
        <PasswordField name="newPassword" label={t('account.newPassword')} isNew />
      </Part>
      {!hasSettings && (
        <Suspense>
          <Everything from="account" />
        </Suspense>
      )}
    </Page>
  )
}

/** One thing to change, saved by itself. */
function Part(props: { title: string; fields: string[]; submit: string; done?: string; children: ReactNode }) {
  const { t } = useTranslation()
  const [saved, setSaved] = useState(false)
  const { title, fields, submit, done = t('saved'), children } = props
  return (
    <section className="flex flex-col gap-4 border-t pt-8 first-of-type:border-0 first-of-type:pt-0">
      <h2 className="text-lg font-medium">{title}</h2>
      <Form
        className="max-w-sm"
        fields={fields}
        submit={submit}
        onSend={async (values, form) => {
          setSaved(false)
          await send('PATCH', '/account', values)
          for (const each of form.querySelectorAll<HTMLInputElement>('[autocomplete$="-password"]')) each.value = ''
          await refreshSession()
          setSaved(true)
        }}
      >
        {children}
      </Form>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {saved && done}
      </p>
    </section>
  )
}

// The settings of the whole place, for those who may change them.

import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type Settings, versionsKept } from '../../shared/brand.ts'
import { ask, queries, refreshSession, send } from '../api.ts'
import { Everything, useSends } from '../bring/everything.tsx'
import { Field, FieldDescription, FieldLabel } from '../parts/field.tsx'
import { Form, ProblemText, TextField } from '../parts/form.tsx'
import { Select } from '../parts/select.tsx'
import { ChannelList, useHasChannels } from '../settings/channels.tsx'
import { ColorPicker } from '../settings/color.tsx'
import { LanguageList, useHasLanguages } from '../settings/languages.tsx'
import { Logo } from '../settings/logo.tsx'
import { showColor } from '../settings/look.ts'
import { Page, useMe } from './shell.tsx'

export function SettingsScreen() {
  const { t } = useTranslation()
  const { access } = useMe()
  const may = can(access, 'settings')
  // Languages and channels belong to those who may change types, so they may be all someone sees here.
  const hasLanguages = useHasLanguages()
  const hasChannels = useHasChannels()
  const [saved, setSaved] = useState(false)
  const { data, error } = useQuery({
    queryKey: ['brand'],
    queryFn: () => ask<Settings>('/brand'),
    enabled: may,
    // Always new when someone opens this, but never changed under their hands.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  })
  if (!may && !hasLanguages && !hasChannels)
    return (
      <Page title={t('settings.title')}>
        <p>{t('settings.notAllowed')}</p>
      </Page>
    )
  return (
    <Page title={t('settings.title')}>
      <ProblemText error={error} />
      {data && (
        <>
          <Logo />
          <section className="flex flex-col gap-4 border-t pt-8">
            <h2 className="text-lg font-medium">{t('settings.rest')}</h2>
            <Rest key={data.marker} settings={data} onSaved={setSaved} />
            <p role="status" className="text-sm text-muted-foreground empty:hidden">
              {saved && t('saved')}
            </p>
          </section>
        </>
      )}
      {hasLanguages && <LanguageList />}
      {hasChannels && <ChannelList />}
      <Everything from="settings" />
    </Page>
  )
}

const usualNumbers = [10, 25, 50, 100, 200]

function Rest({ settings, onSaved }: { settings: Settings; onSaved: (saved: boolean) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const sends = useSends()
  const [color, setColor] = useState(settings.color)
  const [versions, setVersions] = useState(settings.versions)
  // Shows what it would look like, and goes back if they leave without saving.
  useEffect(() => {
    showColor(color)
    return () => showColor(settings.color)
  }, [color, settings.color])

  return (
    <Form
      className="max-w-sm"
      fields={['name']}
      submit={t('save')}
      onSend={async ({ name, timeZone }) => {
        onSaved(false)
        const change = { marker: settings.marker, name, timeZone, color, versions }
        const after = await send<Settings>('PATCH', '/brand', change)
        // Times and the name are on every screen.
        await refreshSession()
        queries.setQueryData(['brand'], after)
        onSaved(true)
      }}
    >
      <TextField
        name="name"
        label={t('settings.name')}
        hint={t('settings.nameHint')}
        defaultValue={settings.name}
        maxLength={100}
      />
      <ColorPicker color={color} onChange={setColor} />
      <Field>
        <FieldLabel htmlFor={`${id}-zone`}>{t('settings.timeZone')}</FieldLabel>
        <Select id={`${id}-zone`} name="timeZone" defaultValue={settings.timeZone} aria-describedby={`${id}-zone-hint`}>
          {[...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC', settings.timeZone])].sort().map(each => (
            <option key={each} value={each}>
              {each.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
        <FieldDescription id={`${id}-zone-hint`}>
          {t(sends ? 'settings.timeZoneHintPlans' : 'settings.timeZoneHint')}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-versions`}>{t('settings.versions')}</FieldLabel>
        <Select
          id={`${id}-versions`}
          value={versions}
          aria-describedby={`${id}-versions-hint`}
          onChange={({ target }) => setVersions(Number(target.value))}
        >
          {[...new Set([...usualNumbers, versionsKept.usual, settings.versions])]
            .sort((a, b) => a - b)
            .map(each => (
              <option key={each} value={each}>
                {t('settings.versionsOf', { count: each })}
              </option>
            ))}
        </Select>
        <FieldDescription id={`${id}-versions-hint`}>{t('settings.versionsHint')}</FieldDescription>
        <p role="status" className="text-sm text-destructive empty:hidden">
          {versions < settings.versions && t('settings.fewerVersions', { count: versions })}
        </p>
      </Field>
    </Form>
  )
}

// Adding a type: from nothing, or from a starting point for something common.

import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { FolderIcon, UploadIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { useTypes } from '../api.ts'
import { useBringIn } from '../bring/start.tsx'
import { Builder } from '../builder/builder.tsx'
import { lookOf, type Place, startFrom } from '../builder/from-template.ts'
import { type Template, templates } from '../builder/templates.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { useChannels } from '../sending/read.ts'
import { Back, Page, useMe } from './shell.tsx'

export function NewType() {
  const { t } = useTranslation()
  const { access, languages } = useMe()
  const { from } = useSearch({ from: '/inside/types/new' })
  const { data: types, error } = useTypes()
  // Only a type that sends starts with the channels.
  const sends = from !== undefined && lookOf(from).sending === true
  const { data: channels = sends ? undefined : [], error: noChannels } = useChannels(sends)
  if (!can(access, 'types'))
    return (
      <Page title={t('newType.title')}>
        <p>{t('type.notAllowed')}</p>
      </Page>
    )
  if (!from)
    return (
      <Page title={t('newType.title')}>
        <p className="-mt-4 max-w-prose text-muted-foreground">{t('newType.intro')}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {templates.map(each => (
            <li key={each}>
              <Link to="/types/new" search={{ from: each }} {...panel('tile', 'flex h-full items-start gap-3')}>
                <TypeIcon {...lookOf(each)} className="size-9 rounded-lg" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t(`templates.${each}.name`)}</span>
                  <span className="text-sm text-muted-foreground">{t(`templates.${each}.hint`)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
          <FromFiles from="new" />
          {/* Someone who moves here looks for it before there is anything else. Later it is in Settings. */}
          {types?.length === 0 && <FromFiles from="place" />}
        </div>
      </Page>
    )
  return (
    <Page
      title={t(from === 'blank' ? 'newType.title' : 'newType.from', { name: t(`templates.${from}.name`) })}
      before={
        <Back to="/types/new" search={{}}>
          {t('newType.back')}
        </Back>
      }
    >
      {types && channels ? (
        <Start key={from} template={from} place={{ types, channels, languages }} />
      ) : (
        <ProblemText error={error ?? noChannels} />
      )}
    </Page>
  )
}

/** A folder someone already has becomes a type, with an entry for each of its files. Everything brings its own types. */
function FromFiles({ from }: { from: 'new' | 'place' }) {
  const { t } = useTranslation()
  const bring = useBringIn(undefined, from)
  const isFolder = from === 'new'
  const Icon = isFolder ? FolderIcon : UploadIcon
  return (
    <section {...panel('empty', 'gap-2 p-4')}>
      <h2 className="font-medium">{t(isFolder ? 'bring.folderTitle' : 'bring.placeTitle')}</h2>
      <p className="text-sm text-muted-foreground">{t(isFolder ? 'bring.folderHint' : 'bring.placeHint')}</p>
      <Button variant="outline" className="mt-auto" onClick={bring.choose}>
        <Icon data-icon="inline-start" />
        {t(isFolder ? 'bring.folder' : 'bring.bringAll')}
      </Button>
      {bring.dialog}
    </section>
  )
}

function Start({ template, place }: { template: Template; place: Place }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [start] = useState(() => startFrom(template, t, place))
  return (
    <Builder
      start={start}
      types={place.types}
      onSaved={type => navigate({ to: '/t/$key', params: { key: type.key }, replace: true })}
    />
  )
}

// Everything as files, in Settings: taking it out, and bringing it in.

import { DownloadIcon, UploadIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { useTypes } from '../api.ts'
import { asButton, Button } from '../parts/button.tsx'
import { useMe } from '../screens/shell.tsx'
import { useBringIn } from './start.tsx'

export function Everything() {
  const { t } = useTranslation()
  const { access } = useMe()
  const { data: types } = useTypes()
  const bring = useBringIn(undefined, 'settings')
  const mayBring = can(access, 'types') || types?.some(each => each.level === 'edit')
  return (
    <section className="flex flex-col gap-4 border-t pt-8">
      <h2 className="text-lg font-medium">{t('bring.everything')}</h2>
      <div className="flex max-w-prose flex-col gap-2 text-muted-foreground">
        <p>{t('bring.everythingHint')}</p>
        <p>{t('bring.notInIt')}</p>
        <p>{t('bring.backup')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href="/api/v1/export" download {...asButton({ variant: 'outline' })}>
          <DownloadIcon data-icon="inline-start" />
          {t('bring.downloadAll')}
        </a>
        {mayBring && (
          <Button variant="outline" onClick={bring.choose}>
            <UploadIcon data-icon="inline-start" />
            {t('bring.bringAll')}
          </Button>
        )}
      </div>
      {bring.dialog}
    </section>
  )
}

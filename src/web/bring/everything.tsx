// Everything as files, in Settings, or in the account of someone who has none: taking it out, and bringing it in.

import { useMutation } from '@tanstack/react-query'
import { DownloadIcon, Undo2Icon, UploadIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { useTypes } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { useMe } from '../screens/shell.tsx'
import { useHasChannels } from '../settings/channels.tsx'
import { formatList } from '../text/format.ts'
import { downloadExport } from './download.ts'
import { useBrought, useUndoBrought } from './last.ts'
import { useBringIn } from './start.tsx'

/** Whether anything here is sent. Someone who doesn't send never reads about channels or sends. */
export function useSends() {
  const { data: types = [] } = useTypes()
  return useHasChannels() || types.some(each => each.sending)
}

const things = ['members', 'history', 'activity', 'trash', 'homes', 'calendars', 'copies', 'removed', 'look'] as const

/** What an export of everything doesn't hold, said before it is made and again when it comes back. */
export function useNotInIt(sends: boolean) {
  const { t } = useTranslation()
  const said = things.filter(each => sends || each !== 'copies').map(each => t(`bring.things.${each}`))
  return t('bring.notInIt', { things: formatList(said) })
}

export function Everything({ from }: { from: 'settings' | 'account' }) {
  const { t } = useTranslation()
  const { access, languages } = useMe()
  const sends = useSends()
  const notInIt = useNotInIt(sends)
  const settings = [
    t('bring.settings.zone'),
    ...(languages.length > 1 ? [t('bring.settings.languages')] : []),
    ...(sends ? [t('bring.settings.channels')] : []),
  ]
  const { data: types } = useTypes()
  const bring = useBringIn(undefined, from)
  const last = useBrought()
  const undo = useMutation({ mutationFn: useUndoBrought() })
  const mayBring = can(access, 'types') || types?.some(each => each.level === 'edit')
  return (
    <section className="flex flex-col gap-4 border-t pt-8">
      <h2 className="text-lg font-medium">{t('bring.everything')}</h2>
      <div className="flex max-w-prose flex-col gap-2 text-muted-foreground">
        <p>{t('bring.everythingHint', { settings: formatList(settings) })}</p>
        <p>{notInIt}</p>
        <p>{t('bring.backup')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void downloadExport(t)}>
          <DownloadIcon data-icon="inline-start" />
          {t('bring.downloadAll')}
        </Button>
        {mayBring && (
          <Button variant="outline" onClick={bring.choose}>
            <UploadIcon data-icon="inline-start" />
            {t('bring.bringAll')}
          </Button>
        )}
        {last && (
          <Button
            variant="outline"
            className="h-auto min-h-8 max-w-full whitespace-normal"
            disabled={undo.isPending}
            onClick={() => undo.mutate(last)}
          >
            <Undo2Icon data-icon="inline-start" />
            <span className="min-w-0 break-words">{t('bring.undo', { name: last.name })}</span>
          </Button>
        )}
      </div>
      {last && <ProblemText error={undo.error} />}
      {bring.dialog}
    </section>
  )
}

// The dialog that adds or changes a channel of the place, and what it says about one.

import { type ReactElement, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Channel } from '../../shared/sending.ts'
import { queries, send } from '../api.ts'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { Form, TextField } from '../parts/form.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatList, languageName } from '../text/format.ts'

/** The languages a channel takes, in words, or nothing when it takes them all. */
export function useTakes(channel: Channel) {
  const { languages } = useMe()
  const taken = languages.filter(each => channel.languages.includes(each))
  return channel.languages.length && languages.length > 1 ? formatList(taken.map(each => languageName(each))) : ''
}

interface ChannelInput {
  name: string
  languages: string[]
  formatted: boolean
}

/** Changes only what is given, of a channel that is there. */
export async function saveChannel(change: ChannelInput, channel?: Channel): Promise<Channel>
export async function saveChannel(
  change: Partial<ChannelInput> & { removed?: boolean },
  channel: Channel,
): Promise<Channel>
export async function saveChannel(change: Partial<ChannelInput> & { removed?: boolean }, channel?: Channel) {
  const saved = channel
    ? await send<Channel>('PATCH', `/channels/${channel.id}`, { ...change, marker: channel.marker })
    : await send<Channel>('POST', '/channels', change)
  await queries.invalidateQueries({ queryKey: ['channels'] })
  return saved
}

/** Adds a channel, or changes one. */
export function ChannelDialog({
  channel,
  trigger,
  onSaved,
}: {
  channel?: Channel
  trigger: ReactElement
  onSaved?: (channel: Channel) => void
}) {
  const { t } = useTranslation()
  const { languages } = useMe()
  const [open, setOpen] = useState(false)
  const [taken, setTaken] = useState(channel?.languages ?? [])
  const [formatted, setFormatted] = useState(channel?.formatted ?? true)
  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        setOpen(open)
        setTaken(channel?.languages ?? [])
        setFormatted(channel?.formatted ?? true)
      }}
    >
      <DialogTrigger render={trigger} />
      {/* It can open from inside another form, which mustn't be sent with it. */}
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto" onSubmit={event => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">
            {channel ? t('channels.changeTitle', { name: channel.name }) : t('channels.add')}
          </DialogTitle>
        </DialogHeader>
        <Form
          fields={['name']}
          inDialog
          submit={channel ? t('save') : t('channels.addButton')}
          onSend={async ({ name = '' }) => {
            // Every language is the same as none: it takes them all, also those added later.
            const limited = taken.length === languages.length ? [] : taken
            const saved = await saveChannel({ name, languages: limited, formatted }, channel)
            setOpen(false)
            onSaved?.(saved)
          }}
        >
          <TextField
            name="name"
            label={t('channels.name')}
            hint={t('channels.nameHint')}
            defaultValue={channel?.name}
            maxLength={100}
            autoComplete="off"
          />
          {languages.length > 1 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('channels.languages')}</legend>
              <p className="text-sm text-muted-foreground">{t('channels.languagesHint')}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {languages.map(code => (
                  <label key={code} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={!taken.length || taken.includes(code)}
                      onChange={({ target }) => {
                        const now = (taken.length ? taken : languages).filter(each => each !== code)
                        // At least one stays.
                        setTaken(target.checked ? [...now, code] : now.length ? now : taken)
                      }}
                    />
                    {languageName(code)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <SwitchRow
            label={t('channels.formatted')}
            hint={t('channels.formattedHint')}
            checked={formatted}
            onChange={setFormatted}
          />
        </Form>
      </DialogContent>
    </Dialog>
  )
}

// A channel's cell in a list: text until someone reaches for it, then the same short menu as on the entry's page.
// Only a cell that was reached gets the menu, so a long list stays light.

import { type MouseEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListedEntry } from '../../shared/entries.ts'
import { canWriteFor, labelOf, type Release } from '../../shared/sending.ts'
import type { EntryType } from '../../shared/types.ts'
import { useMe } from '../screens/shell.tsx'
import { ChannelMenu } from '../sending/menu.tsx'
import { useChannels } from '../sending/read.ts'
import { AtRest } from './inline.tsx'

export function ChannelCell({
  type,
  entry,
  release,
  name,
  text,
}: {
  type: EntryType
  entry: ListedEntry
  release: Release
  /** Such as "Blog, French", as the column says. */
  name: string
  text: string
}) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  /** How the text was reached: by a key, or by the kind of pointer. */
  const [reached, setReached] = useState<string>()
  const menu = useRef<HTMLSpanElement>(null)
  const { data: channels = [] } = useChannels()
  const channel = channels.find(each => each.id === release.channel)
  const isMenu = reached !== undefined && channel !== undefined

  // The menu opens as if its own button had been pressed the same way, so that a key opens it on its first choice,
  // as on the page.
  useEffect(() => {
    const button = menu.current?.querySelector<HTMLButtonElement>('[data-slot="channel-state"]')
    if (!isMenu || !button) return
    button.focus()
    if (reached === 'keyboard') button.click()
    else
      button.dispatchEvent(
        new PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, pointerType: reached }),
      )
  }, [isMenu, reached])

  // On a phone, a state says nothing without its channel. The menu's button says it to a screen reader already.
  const named = <span className="sm:hidden">{t('list.nameOf', { name })} </span>
  if (!isMenu)
    return (
      <AtRest
        name={name}
        text={text}
        onOpen={(event: MouseEvent<HTMLButtonElement>) =>
          setReached(event.detail === 0 ? 'keyboard' : (event.nativeEvent as PointerEvent).pointerType || 'mouse')
        }
      >
        {named}
        {text}
      </AtRest>
    )
  const written = release.language === type.language || (entry.translated ?? []).includes(release.language)
  return (
    <span ref={menu} className="flex items-baseline gap-1">
      <span aria-hidden className="contents">
        {named}
      </span>
      <ChannelMenu
        entry={entry.id}
        channel={channel}
        release={release}
        title={name}
        label={labelOf(release, { written, zone: timeZone })}
        mayPlan
        mayWrite={canWriteFor(type.level)}
        align="start"
        // As high and as quiet as the text it was, and above the link that covers the row.
        className="relative z-10 -my-1 -ms-1.5 min-h-6 py-0.5 text-muted-foreground"
      />
    </span>
  )
}

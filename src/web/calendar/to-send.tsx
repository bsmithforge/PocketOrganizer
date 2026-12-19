// What is planned to go out, with what is due at the top.

import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { SendIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ToSend } from '../../shared/calendar.ts'
import { ask } from '../api.ts'
import { Frame, Waiting } from '../home/frame.tsx'
import { ProblemText } from '../parts/form.tsx'
import { spanOf } from './days.ts'
import { ItemLine, useWords } from './item.tsx'

export default function ToSendWidget() {
  const { t } = useTranslation()
  const words = useWords()
  const { data, error } = useQuery({ queryKey: ['to-send'], queryFn: () => ask<ToSend>('/to-send?limit=8') })
  return (
    <Frame
      kind="to_send"
      icon={<SendIcon aria-hidden className="m-1 size-4 text-muted-foreground" />}
      title={t('toSend.title')}
    >
      {error && !data ? (
        <div className="px-4">
          <ProblemText error={error} />
        </div>
      ) : !data ? (
        <Waiting lines={4} />
      ) : data.items.length ? (
        <ul>
          {data.items.map(item => (
            <ItemLine
              key={`${item.entry} ${item.language} ${item.channel}`}
              item={item}
              day={spanOf(item)[0]}
              words={words}
              dated
            />
          ))}
        </ul>
      ) : (
        <p className="px-4 text-muted-foreground">{t('toSend.nothing')}</p>
      )}
      {data && data.more > 0 && (
        <Link to="/calendar" className="self-start px-4 text-link hover:underline">
          {t('toSend.more', { count: data.more })}
        </Link>
      )}
    </Frame>
  )
}

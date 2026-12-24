// Every kind of widget. Adding one takes a file that shows it, and a line here and in src/shared/home.ts.

import { type ComponentType, lazy } from 'react'
import { useTranslation } from 'react-i18next'
import type { Widget, WidgetKind } from '../../shared/home.ts'
import { useTypes } from '../api.ts'
import { ListWidget, useAllViews } from './list.tsx'
import { RecentWidget } from './recent.tsx'

export type Of<K extends WidgetKind> = Extract<Widget, { kind: K }>

export const shows: { [K in WidgetKind]: ComponentType<{ widget: Of<K> }> } = {
  list: ListWidget,
  // Until the board has a widget of its own, it shows as the list of its view.
  board: ({ widget }) => ListWidget({ widget: { ...widget, kind: 'list' } }),
  recent: RecentWidget,
  // Only for those who have them, so they load by themselves.
  calendar: lazy(() => import('../calendar/widget.tsx')),
  to_send: lazy(() => import('../calendar/to-send.tsx')),
}

/** Something that can be put on a home screen. Those with the same "group" belong together. */
export interface Choice {
  name: string
  group?: string
  widget: Widget
}

/** Whatever this person could have on their home screen, each by a name of its own. */
export function useChoices(): Choice[] {
  const { t } = useTranslation()
  const { data: types = [] } = useTypes()
  const { data: views = [] } = useAllViews()
  return [
    ...(types.some(each => each.calendar || each.sending)
      ? [{ name: t('calendar.title'), widget: { id: 'calendar', kind: 'calendar' } as const }]
      : []),
    ...(types.some(each => each.sending)
      ? [{ name: t('toSend.title'), widget: { id: 'to_send', kind: 'to_send' } as const }]
      : []),
    { name: t('home.recent'), widget: { id: 'recent', kind: 'recent' } },
    ...types.flatMap((type): Choice[] => [
      { name: type.plural, group: type.plural, widget: { id: type.id, kind: 'list', type: type.id } },
      ...views
        .filter(each => each.type === type.id)
        .map(view => ({
          name: t('home.viewOf', { name: view.name, type: type.plural }),
          group: type.plural,
          widget: { id: view.id, kind: 'list' as const, type: type.id, view: view.id },
        })),
    ]),
  ]
}

// A board on the home screen, small: its lanes and the first cards in each, which move as on the full board. Open
// goes to the full board, as on the calendar.

import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { EntryType } from '../../shared/types.ts'
import type { View } from '../../shared/views.ts'
import { useAllViews, useTypes } from '../api.ts'
import { Frame, Waiting } from '../home/frame.tsx'
import { icon, ListWidget, NoView } from '../home/list.tsx'
import type { Of } from '../home/widgets.ts'
import { useParts } from '../list/parts.ts'
import { ProblemText } from '../parts/form.tsx'
import { Board } from './board.tsx'
import { choicesOf } from './boards.ts'
import { useBoard } from './lanes.ts'

/** How many cards each lane shows. */
const most = 3

export default function BoardWidget({ widget }: { widget: Of<'board'> }) {
  const type = useTypes().data?.find(each => each.id === widget.type)
  const { data: views, error } = useAllViews()
  const view = views?.find(each => each.id === widget.view)
  if (!type) return null
  if (!view) return <NoView type={type} error={error} isLoading={!views} />
  // Without a field for its lanes any more, it is the list of its view.
  if (!choicesOf(type).length) return <ListWidget widget={{ ...widget, kind: 'list' }} />
  return <Small type={type} view={view} />
}

function Small({ type, view }: { type: EntryType; view: View }) {
  const { t } = useTranslation()
  const { board, error, updated } = useBoard(type.id, view.shape, '', true, undefined, most)
  const parts = useParts(type)
  // A field that was just added comes with the type, a moment after the board.
  const field = type.fields.find(each => each.id === board?.field && each.kind === 'choice')
  const frame = (keys: ReactNode, lanes: ReactNode) => (
    <Frame
      kind="board"
      icon={icon(type)}
      title={view.name}
      action={
        <>
          {keys}
          <Link to="/boards" search={{ board: view.id }} className="text-link hover:underline">
            {t('home.open')}
          </Link>
        </>
      }
    >
      {lanes}
    </Frame>
  )
  if (error)
    return frame(
      null,
      <div className="px-4">
        <ProblemText error={error} />
      </div>,
    )
  if (!board || !field) return frame(null, <Waiting lines={most} tall />)
  return (
    <Board
      type={type}
      parts={parts}
      shape={view.shape}
      board={board}
      updated={updated}
      choice={undefined}
      language={undefined}
      widget={frame}
    />
  )
}

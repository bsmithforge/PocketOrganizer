// The first screen: widgets that each person chooses and arranges.

import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { LayoutGridIcon } from 'lucide-react'
import { type ComponentType, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type Home as Arranged, startingWidgets, type Widget } from '../../shared/home.ts'
import { ask, queries, send, useTypes } from '../api.ts'
import { Arrange } from '../home/arrange.tsx'
import { shows } from '../home/widgets.ts'
import { asButton, Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { Page, useMe } from './shell.tsx'

export function Home() {
  const { t } = useTranslation()
  const { data: types, error } = useTypes()
  const home = useQuery({ queryKey: ['home'], queryFn: () => ask<Arranged>('/home') })
  const [isArranging, setArranging] = useState<boolean>()
  const keep = useMutation({
    // One at a time, so that the last change is also the last to arrive.
    scope: { id: 'home' },
    mutationFn: ({ widgets }: Arranged) => (widgets ? send('PUT', '/home', { widgets }) : send('DELETE', '/home')),
    onMutate: async next => {
      await queries.cancelQueries({ queryKey: ['home'] })
      queries.setQueryData(['home'], next)
    },
    onError: () => queries.invalidateQueries({ queryKey: ['home'] }),
  })
  const problem = error ?? home.error
  const widgets = home.data && types && (home.data.widgets ?? startingWidgets(types))
  const hasTypes = types && types.length > 0
  return (
    <Page
      title={t('home.title')}
      wide
      actions={
        hasTypes &&
        widgets &&
        !isArranging && (
          <Button variant="outline" autoFocus={isArranging === false} onClick={() => setArranging(true)}>
            <LayoutGridIcon data-icon="inline-start" />
            {t('home.arrange')}
          </Button>
        )
      }
    >
      <ProblemText error={problem ?? keep.error} />
      {types?.length === 0 && <Nothing />}
      {hasTypes && widgets && isArranging && (
        <Arrange
          widgets={widgets}
          onChange={widgets => keep.mutate({ widgets })}
          onStartAgain={home.data?.widgets ? () => keep.mutate({ widgets: null }) : undefined}
          onDone={() => setArranging(false)}
        />
      )}
      {hasTypes &&
        widgets &&
        (widgets.length ? (
          <div className="grid items-start gap-4 md:grid-cols-2">
            {widgets.map(widget => (
              <div key={widget.id} className={`min-w-0 ${widget.wide ? 'md:col-span-2' : ''}`}>
                <Shown widget={widget} />
              </div>
            ))}
          </div>
        ) : (
          !isArranging && (
            <div {...panel('empty')}>
              <p className="max-w-prose text-sm text-muted-foreground">{t('home.bare')}</p>
            </div>
          )
        ))}
    </Page>
  )
}

function Shown({ widget }: { widget: Widget }) {
  const Show = shows[widget.kind] as ComponentType<{ widget: Widget }>
  return (
    <Suspense fallback={<div {...panel('box', 'h-40')} />}>
      <Show widget={widget} />
    </Suspense>
  )
}

/** Before there is anything to keep track of, or for someone who can't see any of it. */
function Nothing() {
  const { t } = useTranslation()
  const { access } = useMe()
  const canAdd = can(access, 'types')
  return (
    <div {...panel('empty')}>
      <h2 className="font-medium">{t('home.empty')}</h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        {canAdd ? t('home.emptyHint') : t('home.emptyHintOthers')}
      </p>
      <div className="flex flex-wrap gap-2">
        {canAdd && (
          <Link to="/types/new" {...asButton()}>
            {t('menu.addType')}
          </Link>
        )}
        {can(access, 'people') && (
          <Link to="/members" {...asButton({ variant: 'outline' })}>
            {t('home.invite')}
          </Link>
        )}
        {can(access, 'settings') && (
          <Link to="/settings" {...asButton({ variant: 'outline' })}>
            {t('home.makeItYours')}
          </Link>
        )}
      </div>
    </div>
  )
}

// What every widget has in common. Each one loads by itself, so that a slow one doesn't hold up the rest.

import { type ReactNode, useId } from 'react'
import { panel } from '../parts/panel.tsx'

export function Frame({
  kind,
  icon,
  title,
  action,
  children,
}: {
  kind: string
  icon: ReactNode
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      data-widget={kind}
      aria-labelledby={id}
      {...panel('box', 'relative flex min-w-0 flex-col gap-2 p-0 py-3 text-sm')}
    >
      <div className="flex min-h-8 items-center gap-2.5 px-4">
        {icon}
        <h2 id={id} className="min-w-0 flex-1 truncate text-base font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Keeps the place of lines that are on their way, so that nothing jumps. Cards are taller, with a picture. */
export const Waiting = ({ lines, tall = false }: { lines: number; tall?: boolean }) => (
  <div aria-hidden className="flex flex-col">
    {Array.from({ length: lines }, (_, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: they are all the same
      <div key={i} className={`flex items-center gap-3 px-4 ${tall ? 'h-13' : 'h-9'}`}>
        {tall && <div className="size-10 shrink-0 rounded-[10px] bg-muted" />}
        <div className="h-3 w-1/2 rounded-full bg-muted" />
      </div>
    ))}
  </div>
)

/** One line that leads to an entry as a whole. What "children" say stands at its end. */
export const line =
  'relative flex min-h-9 items-center gap-3 px-4 py-1.5 focus-within:bg-muted/60 hover:bg-muted/60 [&>:last-child:not(:first-child)]:text-muted-foreground'
export const lead = 'min-w-0 flex-1 truncate outline-none after:absolute after:inset-0 focus-visible:underline'

// The parts that the page of what bringing something in would do is made of.

import { InfoIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** A part of the page, which the numbers at the top jump to by its ID. */
export function Section({
  id,
  title,
  count,
  children,
}: {
  id: string
  title: string
  count?: number | undefined
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} tabIndex={-1} className="scroll-mt-16 text-lg font-semibold outline-none">
        {title} {count !== undefined && <span className="font-normal text-muted-foreground">{count}</span>}
      </h2>
      {children}
    </section>
  )
}

/** Something worth knowing, which there is nothing to do about. */
export const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="flex gap-2 rounded-lg bg-muted/60 p-3">
    <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    <span className="min-w-0 break-words">{children}</span>
  </p>
)

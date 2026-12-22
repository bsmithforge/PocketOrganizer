import { cn } from 'cn'
import { ChevronDownIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Button } from '../parts/button.tsx'

/** A builder part that can get out of the way while keeping its current choice in one line. */
export function BuilderSection({
  label,
  summary,
  children,
  className,
}: {
  label: ReactNode
  summary: ReactNode
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const [open, setOpen] = useState(true)
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <Button
        type="button"
        variant="ghost"
        className="-mx-2 min-h-9 justify-start gap-3 px-2 text-start"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        <span className="min-w-0 truncate text-sm font-normal text-muted-foreground">{summary}</span>
        <ChevronDownIcon aria-hidden className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
      </Button>
      {open && (
        <div id={id} className="flex flex-col gap-4">
          {children}
        </div>
      )}
    </section>
  )
}

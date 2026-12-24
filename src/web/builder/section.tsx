import { cn } from 'cn'
import { ChevronDownIcon } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { Button } from '../parts/button.tsx'
import { Switch } from '../parts/switch.tsx'

/**
 * A part of the builder that stays one line until someone opens it, saying how it stands. One that is turned on and
 * off has its switch in that line, and opens when it is turned on, to show what comes with it.
 */
export function BuilderSection({
  label,
  summary,
  toggle,
  needs = false,
  children,
  narrow = false,
}: {
  label: string
  /** How it stands, while it is closed. */
  summary?: ReactNode
  toggle?: { checked: boolean; onChange: (checked: boolean) => void; hint?: string }
  /** Something in it was refused, or is still missing, so it opens to show what. */
  needs?: boolean
  children: ReactNode
  /** What opens below the line is narrower than it, while the line reaches the end, as every other line does. */
  narrow?: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (needs) setOpen(true)
  }, [needs])
  return (
    <section aria-labelledby={`${id}-label`} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1">
          <Button
            type="button"
            variant="ghost"
            className="-ms-2 me-0 h-auto min-h-9 w-[calc(100%+0.5rem)] justify-start gap-3 px-2 py-1.5 text-start whitespace-normal"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={() => setOpen(!open)}
          >
            <span id={`${id}-label`} className="shrink-0 font-medium">
              {label}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-normal text-muted-foreground">
              {!open && summary}
            </span>
            <ChevronDownIcon aria-hidden className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
          </Button>
        </h2>
        {toggle && (
          <Switch
            checked={toggle.checked}
            aria-labelledby={`${id}-label`}
            {...(toggle.hint ? { 'aria-describedby': `${id}-hint` } : {})}
            onCheckedChange={checked => {
              toggle.onChange(checked)
              if (checked) setOpen(true)
            }}
          />
        )}
      </div>
      <div id={`${id}-body`} hidden={!open} className={cn('flex flex-col gap-4', narrow && 'max-w-xl')}>
        {toggle?.hint && (
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {toggle.hint}
          </p>
        )}
        {children}
      </div>
    </section>
  )
}

// One field in the builder. Its name is always there, and the rest opens below it.

import { cn } from 'cn'
import { ChevronDownIcon, Trash2Icon } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { Problem } from '../../shared/errors.ts'
import { sharedFirst } from '../../shared/sending.ts'
import { type Field, most } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { kindIcons } from './kinds.tsx'

export function FieldRow({
  field,
  handle,
  open,
  onOpen,
  onChange,
  onRemove,
  problems,
  languages,
  sharing,
  sending,
  children,
}: {
  field: Field
  handle: ReactNode
  open: boolean
  onOpen: (open: boolean) => void
  onChange: (change: Partial<Field>) => void
  onRemove: () => void
  problems: Problem[]
  /** Whether its type is written in several languages, where there are several. */
  languages: boolean
  /** Whether what it holds can go out, with its own entry or one that links to it. */
  sharing: boolean
  /** Whether its own type sends. */
  sending: boolean
  /** Its settings. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const Icon = kindIcons[field.kind]
  const name = field.name || t('field.unnamed')
  const notes = [
    t(`kinds.${field.kind}`),
    field.title && t('field.isTitle'),
    field.running && t('field.runs'),
    !field.title && field.required && t('field.required'),
    !field.title && languages && field.perLanguage && t('field.varies'),
    // Most fields of a type that sends are shared, and none of one that doesn't. Only what differs says so.
    !field.title &&
      sharing &&
      field.shared !== sharedFirst(field.kind, sending) &&
      t(field.shared ? 'field.shared' : 'field.notShared'),
    field.kind === 'choice' && field.steps && t('field.stepsShort'),
  ]
  return (
    <div
      data-field={field.id}
      {...panel(
        'row',
        'rounded-xl p-0 data-invalid:border-destructive data-invalid:ring-3 data-invalid:ring-destructive/20',
      )}
      {...(problems.length ? { 'data-invalid': true } : {})}
    >
      <div className="flex items-center gap-1.5 p-2">
        {handle}
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
          <Input
            id={`${id}-name`}
            aria-label={t('field.name')}
            aria-invalid={problems.some(each => each.field === 'field_name') || undefined}
            aria-describedby={`${id}-kind${problems.length ? ` ${id}-problems` : ''}`}
            placeholder={t('field.namePlaceholder')}
            maxLength={most.name}
            className="h-8 min-w-32 flex-1 basis-40 border-transparent bg-transparent font-medium hover:border-input dark:bg-transparent"
            value={field.name}
            onChange={({ target }) => onChange({ name: target.value })}
          />
          <span id={`${id}-kind`} className="px-2.5 text-sm text-muted-foreground sm:px-0">
            {notes.filter(Boolean).join(' · ')}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('field.settings', { name })}
          aria-expanded={open}
          onClick={() => onOpen(!open)}
        >
          <ChevronDownIcon className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
        {/* Holds its place, so that the names stay in line. */}
        <Button
          variant="ghost"
          size="icon"
          className={cn(field.title && 'invisible')}
          aria-label={t('field.remove', { name })}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      {problems.length > 0 && (
        <FieldError
          id={`${id}-problems`}
          className="px-4 pb-3"
          errors={problems.map(each => ({ message: problemText(t, each) }))}
        />
      )}
      {open && children}
    </div>
  )
}

// The face of an entry: its card, larger. Its picture, its name to change in place, the line of what is in it,
// its steps, and what comes next, where each item does what it says.

import { ArrowRightIcon, LightbulbIcon } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Grid } from '../../shared/sending.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { CardPicture } from '../card/card.tsx'
import type { CardEntry, Next } from '../card/content.ts'
import { useLine } from '../card/line.ts'
import { useCard } from '../card/words.ts'
import { Details } from '../files/view.tsx'
import { current } from './draft.ts'
import { type FormState, Refusal } from './fields.tsx'
import { useWhole } from './input.tsx'

export interface FaceProps {
  /** In the language shown. */
  type: EntryType
  entry: CardEntry & { language?: string | undefined; titleIn?: string | undefined }
  grid: Grid | undefined
  form: FormState
  canWrite: boolean
  title: Field
  /** A new entry starts with the cursor in its name. */
  isNew: boolean
  /** The type's advice, for an entry that has nothing in it yet. */
  advice?: string | undefined
  onNext: (next: Next) => void
  /** Beside the name, such as "In English: …". */
  under?: ReactNode
}

export function Face({ type, entry, grid, form, canWrite, title, isNew, advice, onNext, under }: FaceProps) {
  const { t } = useTranslation()
  const lineOf = useLine()
  const card = useCard(entry, type, { whole: true, grid })
  const steps = card.steps
  // The steps say where it is, so the line under the name doesn't say it again.
  const line = lineOf(
    card.summary.filter(each => each.id !== steps?.field.id),
    entry,
    type,
  )
  const name = String(current(form.draft, title.id) ?? '')
  const refused = form.draft.refused[title.id]
  return (
    <header data-slot="face" className="flex flex-col gap-5">
      <div className="flex items-start gap-4 sm:gap-6">
        {card.picture ? (
          <Details file={card.picture} className="shrink-0 rounded-[20px] max-sm:rounded-2xl">
            <CardPicture type={type} picture={card.picture} size="face" />
          </Details>
        ) : (
          <CardPicture type={type} picture={undefined} size="face" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1 sm:pt-2">
          <h1 data-slot="face-name" className="min-w-0 text-2xl font-bold tracking-tight break-words sm:text-4xl">
            {canWrite ? (
              <Name
                value={name}
                placeholder={title.name}
                isNew={isNew}
                lang={entry.titleIn}
                problem={refused && `${title.id}-problem`}
                onChange={value => form.onChange(title.id, value)}
                onSave={() => form.onSave?.()}
              />
            ) : (
              <span lang={entry.titleIn}>{name || t('entry.untitled')}</span>
            )}
          </h1>
          {canWrite && <Refusal id={title.id} refused={refused} as={`value_${title.kind}`} />}
          {under}
          {line && (
            <p data-slot="face-summary" className="text-muted-foreground break-words sm:text-lg">
              {line}
            </p>
          )}
          {steps && (
            <Steps
              type={type}
              field={steps.field}
              options={steps.options}
              at={steps.at}
              {...(canWrite
                ? {
                    onStep: (id: string) => {
                      form.onChange(steps.field.id, id)
                      form.onSave?.()
                    },
                  }
                : {})}
            />
          )}
        </div>
      </div>
      {card.said.length > 0 && (
        <div
          data-slot="next"
          className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl bg-accent px-4 py-3 text-accent-foreground"
        >
          <span className="flex items-center gap-1.5 font-semibold">
            <ArrowRightIcon aria-hidden className="size-4" />
            {t('page.next')}
          </span>
          {card.said.map((said, i) =>
            // Each item does what it says, for someone who can do it.
            canWrite ? (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: the same words can't come twice
                key={i}
                type="button"
                className="rounded text-start text-link underline decoration-link/40 underline-offset-4 outline-none hover:decoration-link focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onNext(card.shownNext[i]!)}
              >
                {said}
              </button>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: the same words can't come twice
              <span key={i}>{said}</span>
            ),
          )}
        </div>
      )}
      {advice && canWrite && (
        <p data-slot="advice" className="flex max-w-prose gap-2 text-sm text-muted-foreground">
          <LightbulbIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="whitespace-pre-wrap">{advice}</span>
        </p>
      )}
    </header>
  )
}

/** The name, with no box until someone reaches for it. Enter saves it, and Escape puts back what it was. */
function Name({
  value,
  placeholder,
  isNew,
  lang,
  problem,
  onChange,
  onSave,
}: {
  value: string
  placeholder: string
  isNew: boolean
  lang: string | undefined
  /** The ID of what is wrong with it. */
  problem: string | undefined
  onChange: (value: string) => void
  onSave: () => void
}) {
  const before = useRef(value)
  const whole = useWhole()
  return (
    <textarea
      data-slot="face-name-input"
      data-part="name"
      data-back
      aria-label={placeholder}
      {...(problem ? { 'aria-invalid': true, 'aria-describedby': problem } : {})}
      placeholder={placeholder}
      lang={lang}
      // biome-ignore lint/a11y/noAutofocus: a new entry starts with its name, as the page says
      autoFocus={isNew}
      rows={1}
      maxLength={500}
      className="-mx-2 block w-[calc(100%+1rem)] field-sizing-content resize-none rounded-lg bg-transparent px-2 font-bold tracking-tight outline-none placeholder:text-muted-foreground/60 hover:bg-muted/60 focus:bg-card focus:ring-3 focus:ring-ring/40"
      value={value}
      onMouseDown={whole.onMouseDown}
      onMouseUp={whole.onMouseUp}
      onFocus={event => {
        before.current = value
        whole.onFocus(event)
      }}
      onChange={({ target }) => onChange(target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          onSave()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          onChange(before.current)
          onSave()
          event.currentTarget.blur()
        }
      }}
      onBlur={onSave}
    />
  )
}

/** The type's stage, as steps. Choosing one saves it. For someone who may only look, they only show. */
function Steps({
  type,
  field,
  options,
  at,
  onStep,
}: {
  type: EntryType
  field: Field
  options: { id: string; name: string }[]
  at: number
  onStep?: (id: string) => void
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of buttons, named by its field
    <div
      role="group"
      aria-label={field.name}
      data-slot="steps"
      data-tone={type.color}
      className="flex flex-wrap gap-1.5 pt-1.5"
    >
      {options.map((option, i) => {
        const look =
          i === at
            ? 'border-transparent bg-(--tone-soft) font-semibold text-(--tone)'
            : i < at
              ? 'border-border text-foreground'
              : 'border-border/60 text-muted-foreground'
        return (
          <button
            key={option.id}
            type="button"
            data-slot="step"
            data-at={i === at || undefined}
            disabled={!onStep}
            aria-pressed={onStep ? i === at : undefined}
            aria-current={!onStep && i === at ? 'step' : undefined}
            className={`h-8 rounded-full border px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:border-foreground/40 disabled:cursor-default ${look}`}
            onClick={() => i !== at && onStep?.(option.id)}
          >
            {option.name}
          </button>
        )
      })}
    </div>
  )
}

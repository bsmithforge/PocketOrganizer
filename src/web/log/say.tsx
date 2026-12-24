// Writing something in the log: a note, or a new value of a running field. Also for correcting either.
// Unlike everything else in an entry, this is only saved when someone says so. Otherwise a pause
// while typing 13.1 would leave a 1 and a 13 in the log as well.

import { useMutation } from '@tanstack/react-query'
import { type KeyboardEvent, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import { mostInLog, type Said } from '../../shared/log.ts'
import { entriesIn } from '../../shared/text/links.ts'
import type { Translations } from '../../shared/translations.ts'
import { newId, same } from '../entry/draft.ts'
import { Editor, type InputField, ValueInput } from '../entry/input.tsx'
import { useOtherLanguages } from '../entry/languages.tsx'
import { Links } from '../entry/links.tsx'
import { Button } from '../parts/button.tsx'
import { FieldError } from '../parts/field.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { languageName } from '../text/format.ts'
import { useUnsaved } from '../unsaved.ts'
import { linksApart } from './links.ts'
import { Note } from './note.tsx'
import { When } from './when.tsx'

/** The edge around a note, which the text inside it doesn't have. */
const edge =
  'rounded-lg border border-input bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive dark:bg-input/30'

/** What is sent to the log. */
export interface Saying {
  at?: string
  value?: unknown
  text: string
  translations?: Translations
  links?: string[]
}

interface Props {
  /** The running field that this is about. Nothing for a note. */
  field?: InputField | undefined
  /** What it says now, when correcting it. */
  before?: Said
  /** Something that was typed elsewhere and belongs here. */
  start?: unknown
  /** Whether there is a value now, so that it can become empty. */
  canEmpty?: boolean
  /** "once" stays the same for the same words, so that trying again never adds them twice. */
  onSend: (said: Saying, once: string) => Promise<unknown>
  onSent?: () => void
  onCancel?: () => void
  linked: Linked[]
  onPicked: (picked: Linked) => void
  self: string | undefined
  /** For the input, when its label is somewhere else. */
  id?: string
  /** Names the input when there is no label. */
  label?: string | undefined
  /** For one that opens when someone asks for it. */
  autoFocus?: boolean
}

export function Say({
  field,
  before,
  start,
  canEmpty = false,
  onSend,
  onSent,
  onCancel,
  linked,
  onPicked,
  self,
  id: given,
  label,
  autoFocus = false,
}: Props) {
  const { t } = useTranslation()
  const made = useId()
  const id = given ?? made
  // Translations are added to what is there, so they are only offered when correcting it.
  const languages = useOtherLanguages()
  const others = before ? languages : []
  const blank = {
    value: before ? before.value : start,
    text: before?.text ?? '',
    translations: Object.fromEntries(others.map(code => [code, before?.translations?.[code]?.text ?? ''])),
    // Those in the text are chosen there.
    links: before ? linksApart(before) : [],
    at: before?.at,
  }
  const [now, setNow] = useState(blank)
  const [started, setStarted] = useState(Boolean(before || field))
  const [isBusy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The text of a note takes the focus itself, once it is there.
    if (autoFocus && field) box.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus()
  }, [autoFocus, field])
  const set = (more: Partial<typeof now>) => {
    if (error) reset()
    setNow(now => ({ ...now, ...more }))
  }

  const isToggle = field?.kind === 'toggle'
  const isTouched = !same(now, { ...blank, value: before?.value })
  const isMissing = field ? isEmpty(now.value) && !isToggle : !now.text.trim()
  const once = useRef({ of: '', id: '' })
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: ({ value, text, links, at, translations }: typeof now) => {
      const said: Saying = {
        ...(at === undefined ? {} : { at }),
        ...(field ? { value: isToggle ? value === true : (value ?? null) } : { links }),
        text,
        // An empty one is sent too, because that is how a translation is taken away.
        ...(others.length
          ? { translations: Object.fromEntries(others.map(code => [code, { text: translations[code] ?? '' }])) }
          : {}),
      }
      const of = JSON.stringify(said)
      if (once.current.of !== of) once.current = { of, id: newId() }
      return onSend(said, once.current.id)
    },
    onSuccess: (_, sent) => {
      once.current = { of: '', id: '' }
      // Anything that was typed while it was on its way stays.
      setNow(now => (same(now, sent) ? { ...blank, value: before?.value } : now))
      onSent?.()
    },
  })
  useUnsaved(isTouched || isBusy, () => confirm(t('log.leave')))

  const canSend = !isPending && !isBusy && (before ? isTouched && (field || !isMissing) : !isMissing)
  const send = () => canSend && mutate(now)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, target, currentTarget, defaultPrevented, metaKey, ctrlKey, shiftKey, nativeEvent } = event
    // Choosing from a list that opens above the page arrives here too, but isn't inside this.
    if (key !== 'Enter' || defaultPrevented || nativeEvent.isComposing || !currentTarget.contains(target as Node))
      return
    // Enter adds it from where it is written. Shift and Enter start a new line instead.
    const isWritten =
      target instanceof HTMLInputElement ||
      ((target instanceof HTMLTextAreaElement || (target as HTMLElement).isContentEditable) && !shiftKey)
    if (!(isWritten || metaKey || ctrlKey)) return
    event.preventDefault()
    send()
  }

  const problems = problemsIn(error)
  const names: Record<string, string> = { value: `value_${field?.kind}` }
  const about = (part: string) => problems.some(each => each.field === part)
  const wrong = (part: string) =>
    about(part) ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-problems` } : {}
  const textProps = {
    maxLength: mostInLog.text,
    value: now.text,
    onChange: ({ target }: { target: { value: string } }) => set({ text: target.value }),
    ...wrong('text'),
  }
  const note = {
    simple: true,
    value: now.text,
    onChange: (read: () => string) => set({ text: read() }),
    attributes: { id, 'aria-label': t('log.note'), autoFocus, ...wrong('text') },
    placeholder: t('log.notePlaceholder'),
    linked,
    onPicked,
    self,
    onBusy: setBusy,
  }
  const add = (className = '') => (
    <Button
      size="sm"
      className={`data-disabled:opacity-50 ${className}`}
      disabled={!canSend}
      focusableWhenDisabled
      onClick={send}
      {...(field || before ? {} : { 'aria-label': t('log.addNote') })}
    >
      {t(before ? 'log.save' : 'log.add')}
    </Button>
  )
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Enter does what it does in any form, but forms can't be inside each other
    <div ref={box} className="flex w-full flex-col gap-2.5" onKeyDown={onKeyDown}>
      {field ? (
        <>
          <ValueInput
            field={field}
            value={now.value}
            onChange={value => set({ value })}
            linked={linked}
            onPicked={onPicked}
            self={self}
            onBusy={setBusy}
            attributes={{ id, ...(label ? { 'aria-label': label } : {}), ...wrong('value') }}
          />
          <Input aria-label={t('log.remark')} placeholder={t('log.remark')} autoComplete="off" {...textProps} />
        </>
      ) : (
        <>
          {before ? (
            <div className={edge}>
              <Suspense fallback={<div className="h-20" />}>
                <Editor {...note} />
              </Suspense>
            </div>
          ) : (
            // One line until someone writes in it, with its button inside.
            <div data-slot="note-box" className={`${edge} flex items-end gap-1`}>
              <div className="min-w-0 flex-1">
                <Note {...note} onStart={() => setStarted(true)} />
              </div>
              {add('m-1')}
            </div>
          )}
          <span id={`${id}-links-label`} hidden>
            {t('log.links')}
          </span>
        </>
      )}
      {others.length > 0 && (
        <details className="text-sm" open={others.some(code => blank.translations[code])}>
          <summary className="cursor-pointer text-muted-foreground">{t('names.title')}</summary>
          <div className="mt-2 flex flex-col gap-2">
            {others.map(code => {
              const label = t('names.in', { name: t(field ? 'log.remark' : 'log.note'), language: languageName(code) })
              const onText = (text: string) => set({ translations: { ...now.translations, [code]: text } })
              return field ? (
                <Input
                  key={code}
                  lang={code}
                  aria-label={label}
                  placeholder={label}
                  autoComplete="off"
                  maxLength={mostInLog.text}
                  value={now.translations[code] ?? ''}
                  onChange={({ target }) => onText(target.value)}
                />
              ) : (
                <div key={code} lang={code} className={edge}>
                  <Suspense fallback={<div className="h-20" />}>
                    <Editor
                      simple
                      value={now.translations[code] ?? ''}
                      onChange={read => onText(read())}
                      attributes={{ id: `${id}-${code}`, 'aria-label': label }}
                      placeholder={label}
                      linked={linked}
                      onPicked={onPicked}
                      self={self}
                      onBusy={setBusy}
                    />
                  </Suspense>
                </div>
              )
            })}
          </div>
        </details>
      )}
      {started && (
        <div className="flex flex-wrap items-end gap-2">
          {!field && (
            <Links
              field={{ name: '', many: true }}
              value={now.links}
              onChange={links => set({ links })}
              linked={linked}
              onPicked={onPicked}
              self={self}
              without={entriesIn(now.text)}
              attributes={{ id: `${id}-links`, ...wrong('links') }}
            />
          )}
          <When
            at={now.at}
            onChange={at => set({ at })}
            canBeNow={!before}
            invalid={about('at') ? `${id}-problems` : undefined}
          />
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {onCancel && (
              <Button variant="ghost" size="sm" onClick={onCancel}>
                {t('cancel')}
              </Button>
            )}
            {field && !before && canEmpty && isMissing && (
              <Button variant="outline" size="sm" disabled={isPending} onClick={() => mutate(now)}>
                {t('log.asEmpty', { name: field.name })}
              </Button>
            )}
            {(field || before) && add()}
          </div>
        </div>
      )}
      <FieldError
        id={`${id}-problems`}
        errors={problems.map(each => ({
          message: problemText(t, each.field ? { ...each, field: names[each.field] ?? `log_${each.field}` } : each),
        }))}
      />
    </div>
  )
}

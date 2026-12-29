// One field of an entry as a line: its name at the start and its value at the end. At rest the value is text. It
// becomes its editor only when someone clicks it or presses Enter on it. What is typed is kept as it is typed, so
// nothing is lost. Enter or leaving saves it at once, and Escape puts back what it was. A choice, a date that is
// picked, a switch and a link save at once.

import { PencilIcon } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { EntryType, Field, Kind } from '../../shared/types.ts'
import { Say } from '../log/say.tsx'
import { Button } from '../parts/button.tsx'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../parts/dropdown-menu.tsx'
import { same } from './draft.ts'
import type { Newest } from './fields.tsx'
import { ValueInput } from './input.tsx'
import { Rest, Since } from './rest.tsx'

/** What a line needs to know of its field. Fields of the type and those of one entry alike. */
export type LineField = Pick<Field, 'id' | 'name' | 'kind'> &
  Partial<Pick<Field, 'options' | 'unit' | 'to' | 'many' | 'required' | 'running' | 'help'>>

export interface LineProps {
  field: LineField
  value: unknown
  /** Changes the value. Missing for someone who may only look. */
  onValue?: ((value: unknown) => void) | undefined
  /** Saves what was changed, at once. */
  onSave?: (() => void) | undefined
  open: boolean
  onOpen: (open: boolean) => void
  /** Instead of putting back what it was after Escape, such as to drop a field that was only just added. */
  onCancel?: (() => void) | undefined
  linked: Linked[]
  onPicked?: ((picked: Linked) => void) | undefined
  onCreate?: ((type: EntryType, title: string) => Promise<Linked>) | undefined
  self: string | undefined
  /** For a running field: its newest value, and adding the next one. */
  running?:
    | {
        newest: Newest
        onAdd: (said: { value?: unknown; text: string; at?: string }, once: string) => Promise<unknown>
        onShowLog?: (() => void) | undefined
        /** A value typed before it became a running field, kept until it is added or let go. */
        left?: unknown
        onLeft?: (() => void) | undefined
      }
    | undefined
  /** Beside its name, such as "only here". */
  tag?: ReactNode
  /** For a field of its own: its name opens it too, with what "more" has, such as its name. */
  nameOpens?: string | undefined
  more?: ReactNode
  /** Under the line: what is wrong with it, or what someone else made of it. */
  below?: ReactNode
  invalid?: boolean
  /** For where a date ends: where it starts, which an empty one begins at. */
  startsFrom?: unknown
  /** For files: those chosen before the line showed. */
  chosen?: File[] | undefined
}

/** Kinds whose value at rest leads somewhere, so changing them has a button of its own. */
const leads: Kind[] = ['link', 'file', 'url', 'email', 'phone']

/** Kinds whose editor needs the whole grid width while it is open. */
const wide: Kind[] = ['link', 'file', 'tags', 'long_text']

/**
 * Kinds whose editor is wider than a column: a day, its time and its zone. Where there are columns, the line lies over
 * the lines beside it while it is open, with all of them on one row, so that nothing moves. On a phone it is below the
 * name.
 */
const over: Kind[] = ['date', 'date_time']

/** Kinds whose editor moves below the name on a phone. */
const editorWide: Kind[] = [...wide, ...over]

/** Keys pressed just before a date changes mean that it is being typed rather than picked. */
let lastKey = 0

/**
 * Gives the keyboard back to a line, or to the button that adds it again, once it is there. A line that closes only
 * takes it back if the focus went nowhere else meanwhile: on a busy page, someone may have gone on to the next line.
 */
export function focusBack(part: string, unlessMoved = false) {
  let moved = false
  const note = ({ target }: FocusEvent) => {
    if (!(target instanceof Element && target.closest(`[data-part="${part}"]`))) moved = true
  }
  if (unlessMoved) document.addEventListener('focusin', note)
  requestAnimationFrame(() => {
    document.removeEventListener('focusin', note)
    if (moved) return
    document
      .querySelector<HTMLElement>(`[data-part="${part}"] [data-back], [data-back][data-part="${part}"]`)
      ?.focus({ preventScroll: true })
  })
}

export function Line(props: LineProps) {
  const { t } = useTranslation()
  const id = useId()
  const line = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const { field, value, onValue, onSave, open, onOpen, onCancel, running, tag, nameOpens, more, below, invalid } = props
  const canWrite = Boolean(onValue)
  const isOpen = open && canWrite
  // What it was when it opened, for Escape.
  const before = useRef(value)
  // How high its row was at rest, which it keeps while its editor lies over it. Read before the row changes.
  const rested = useRef(0)
  const wasOpen = useRef(false)
  if (isOpen && !wasOpen.current) {
    before.current = value
    if (over.includes(field.kind)) rested.current = row.current?.offsetHeight ?? 0
  }
  wasOpen.current = isOpen

  const finish = (back: boolean) => {
    onSave?.()
    onOpen(false)
    if (back) focusBack(field.id, true)
  }
  const cancel = () => {
    if (onCancel) onCancel()
    else if (!same(value, before.current)) {
      onValue?.(before.current)
      onSave?.()
    }
    onOpen(false)
    focusBack(field.id, true)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    // What opens above the page, such as a list to choose from, has keys of its own.
    if (!line.current?.contains(target)) return
    lastKey = Date.now()
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      return
    }
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || target.closest('button, a, [role=switch]')) return
    // In tags, Enter adds the word typed, and saves the line once there is none.
    if (field.kind === 'tags' && target instanceof HTMLInputElement) {
      if (!target.value) finish(true)
      return
    }
    if (event.defaultPrevented) return
    // Longer text has more than one line, so it saves on leaving, or with Ctrl or Cmd.
    if (target instanceof HTMLTextAreaElement && !event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    finish(true)
  }
  const isLeft = canWrite && running !== undefined && !isEmpty(running.left)
  const isWide = (isOpen || isLeft) && (wide.includes(field.kind) || running || more)
  const opens = isOpen && !running
  const lies = opens && !isWide && over.includes(field.kind)
  useInside(row, lies)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Enter and Escape do what they do in any field
    <div
      ref={line}
      data-slot="field-line"
      data-kind={field.kind}
      data-part={field.id}
      data-open={isOpen || undefined}
      data-invalid={invalid || undefined}
      className={`flex min-w-0 flex-col border-b border-border py-1.5 data-invalid:border-destructive ${isWide ? 'col-span-full' : ''} ${lies ? 'relative' : ''}`}
      onKeyDown={opens ? onKeyDown : undefined}
      onBlur={
        // A file that is still on its way would stop if its line closed.
        opens && field.kind !== 'file'
          ? event => {
              if (leftFor(line.current, event.relatedTarget)) finish(false)
            }
          : undefined
      }
    >
      <div
        ref={row}
        {...(lies ? { 'data-slot': 'field-line-over' } : {})}
        // Where there are columns, it starts where its line does, and is as wide as its editor, up to all of them.
        className={`flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1 ${lies ? '@lg:absolute @lg:-start-2.5 @lg:top-0 @lg:z-10 @lg:w-max @lg:max-w-[calc(100cqi+1.25rem)] @lg:justify-start @lg:rounded-lg @lg:bg-popover @lg:px-2.5 @lg:py-1.5 @lg:text-popover-foreground @lg:shadow-md @lg:ring-1 @lg:ring-foreground/10' : ''}`}
      >
        <span
          id={`${id}-name`}
          data-slot="field-line-name"
          className="flex min-w-0 shrink items-center gap-1.5 text-sm text-muted-foreground"
        >
          {nameOpens && canWrite && !isOpen ? (
            <button
              type="button"
              className="rounded text-start break-words outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={nameOpens}
              onClick={() => onOpen(true)}
            >
              <span id={`${id}-label`}>{field.name}</span>
            </button>
          ) : (
            <span id={`${id}-label`} className="break-words">
              {field.name}
            </span>
          )}
          {tag}
        </span>
        {!isOpen && (
          // Its own width, up to the whole line. A long value goes under the name rather than squeezing it.
          <span className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-x-2 text-end">
            <Value {...props} id={id} canWrite={canWrite} />
          </span>
        )}
        {isOpen && !running && field.kind !== 'file' && field.kind !== 'link' && (
          <Editor {...props} id={id} onPicked={() => finish(true)} />
        )}
      </div>
      {lies && <div aria-hidden className="hidden min-h-8 @lg:block" style={{ height: rested.current || undefined }} />}
      {(isOpen || isLeft) && running && (
        <div className="flex flex-col gap-2 pt-1 pb-2">
          <Say
            autoFocus={isOpen}
            id={`${id}-input`}
            field={field}
            label={t('page.newValue', { name: field.name })}
            start={running.left}
            canEmpty={!isEmpty(running.newest.value)}
            onSend={running.onAdd}
            onSent={() => {
              running.onLeft?.()
              finish(true)
            }}
            onCancel={() => {
              running.onLeft?.()
              cancel()
            }}
            linked={props.linked}
            onPicked={props.onPicked ?? (() => {})}
            self={props.self}
          />
        </div>
      )}
      {isOpen && !running && (field.kind === 'file' || field.kind === 'link') && (
        <Direct {...props} id={id} onDone={() => finish(true)} />
      )}
      {isOpen && field.help && <p className="pb-1 text-sm text-muted-foreground">{field.help}</p>}
      {isOpen && more && <div className="flex flex-col gap-2 pt-2 pb-2">{more}</div>}
      {below}
    </div>
  )
}

/** The value at rest, which opens the editor. */
function Value({
  id,
  field,
  value,
  canWrite,
  onValue,
  onSave,
  onOpen,
  running,
  linked,
}: LineProps & { id: string; canWrite: boolean }) {
  const { t } = useTranslation()
  const shown = running ? running.newest.value : value
  const empty = isEmpty(shown)
  const rest = (
    <Rest
      field={field}
      value={shown}
      linked={linked}
      empty={empty ? t(field.required ? 'page.needed' : 'page.empty') : undefined}
      needed={field.required && empty}
    />
  )
  const since = running?.newest.last && <Since last={running.newest.last} onShow={running.onShowLog} />
  const attributes = {
    id: `${id}-value`,
    'data-back': true,
    'data-slot': 'field-line-value',
    'aria-labelledby': `${id}-label ${id}-value`,
    className:
      '-mx-1 rounded-md px-1 text-end break-words outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
  }
  if (!canWrite)
    return (
      <span data-slot="field-line-value" className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 text-end">
        {rest}
        {since}
      </span>
    )
  const save = (next: unknown) => {
    onValue!(next)
    onSave?.()
  }
  if (field.kind === 'choice' && !running)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" {...attributes} />}>{rest}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuRadioGroup
            value={typeof value === 'string' ? value : ''}
            onValueChange={next => save(next || null)}
          >
            {field.options
              ?.filter(each => !each.hidden || each.id === value)
              .map(each => (
                <DropdownMenuRadioItem key={each.id} value={each.id} closeOnClick>
                  {each.name}
                </DropdownMenuRadioItem>
              ))}
            {!field.required && (
              <DropdownMenuRadioItem value="" closeOnClick className="text-muted-foreground">
                {t('entry.noChoice')}
              </DropdownMenuRadioItem>
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  if (field.kind === 'choices') {
    const ticked = Array.isArray(value) ? (value as string[]) : []
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" {...attributes} />}>{rest}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          {field.options
            ?.filter(each => !each.hidden || ticked.includes(each.id))
            .map(each => (
              <DropdownMenuCheckboxItem
                key={each.id}
                checked={ticked.includes(each.id)}
                closeOnClick={false}
                onCheckedChange={on => {
                  const now = on ? [...ticked, each.id] : ticked.filter(one => one !== each.id)
                  // In the order of the options, however they were ticked.
                  save(field.options!.map(one => one.id).filter(one => now.includes(one)))
                }}
              >
                {each.name}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  if (field.kind === 'toggle' && !running)
    return (
      <button
        type="button"
        role="switch"
        aria-checked={value === true}
        {...attributes}
        // Whether it is on is what the switch says, so its name is enough.
        aria-labelledby={`${id}-label`}
        onClick={() => save(!value)}
      >
        {empty ? <span className="text-muted-foreground">{t('entry.no')}</span> : rest}
      </button>
    )
  if (leads.includes(field.kind) && !empty && !running)
    return (
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        {rest}
        <Button
          id={`${id}-value`}
          data-back
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t('page.change', { name: field.name })}
          onClick={() => onOpen(true)}
        >
          <PencilIcon />
        </Button>
      </span>
    )
  return (
    <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-2">
      <button type="button" {...attributes} onClick={() => onOpen(true)}>
        {rest}
      </button>
      {since}
    </span>
  )
}

/** Changes the value as it is typed. Its line saves it. */
function Editor({
  id,
  field,
  value,
  onValue,
  onSave,
  onPicked,
  linked,
  self,
  startsFrom,
}: LineProps & { id: string; onPicked: () => void }) {
  return (
    <div className={`flex min-w-0 flex-1 justify-end ${editorWide.includes(field.kind) ? 'max-sm:basis-full' : ''}`}>
      <div className={editorWide.includes(field.kind) ? 'w-full' : 'w-full sm:max-w-72'}>
        <ValueInput
          field={field}
          value={value}
          onChange={next => {
            onValue!(next)
            // Picked from the browser's own calendar, rather than typed. Not where an end begins, at its start.
            if (field.kind === 'date' && next && next !== startsFrom && Date.now() - lastKey > 150) onPicked()
          }}
          linked={linked}
          onPicked={() => {}}
          onChosen={onSave}
          startsFrom={startsFrom}
          self={self}
          attributes={{ id: `${id}-input`, 'aria-label': field.name, autoFocus: true }}
        />
      </div>
    </div>
  )
}

/**
 * Keeps an editor that lies over the lines beside it inside them. It starts where its line starts, so in the last column
 * it moves back toward the first, as far as it has to.
 */
function useInside(row: RefObject<HTMLDivElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const box = row.current
    const lines = box?.closest('[data-slot=field-lines], [data-slot=pairs]')
    if (!on || !box || !lines) return
    const place = () => {
      box.style.translate = ''
      const style = getComputedStyle(box)
      // On a phone it is part of its line.
      if (style.position !== 'absolute') return
      const room = lines.getBoundingClientRect()
      const self = box.getBoundingClientRect()
      // Its edge goes beyond the lines by as much as it is padded, so that its words line up with theirs.
      const pad = Number.parseFloat(style.paddingInlineStart)
      const by = Math.min(0, room.right + pad - self.right) || Math.max(0, room.left - pad - self.left)
      if (by) box.style.translate = `${by}px`
    }
    place()
    const sizes = new ResizeObserver(place)
    sizes.observe(box)
    sizes.observe(lines)
    return () => {
      sizes.disconnect()
      box.style.translate = ''
    }
  }, [row, on])
}

/** Whether the focus went somewhere else than the line, or what opened from it. */
function leftFor(line: HTMLElement | null, next: EventTarget | null) {
  if (!(next instanceof Element)) return document.hasFocus()
  if (line?.contains(next)) return false
  return !next.closest('[role=dialog],[role=alertdialog],[role=listbox],[role=menu],[data-slot=popover]')
}

/** Links and files change as they are chosen, because uploads and new entries can't wait for Enter. */
function Direct({
  id,
  field,
  value,
  onValue,
  onSave,
  linked,
  onPicked,
  onCreate,
  self,
  chosen,
  onDone,
}: LineProps & { id: string; onDone: () => void }) {
  const { t } = useTranslation()
  const save = (next: unknown) => {
    onValue!(next)
    onSave?.()
  }
  return (
    <div className="flex flex-col gap-2 pt-1 pb-2">
      <ValueInput
        field={field}
        value={value}
        onChange={next => {
          save(next)
          // A link to one thing is done once it is chosen.
          if (field.kind === 'link' && !field.many && Array.isArray(next) && next.length) onDone()
        }}
        linked={linked}
        onPicked={onPicked ?? (() => {})}
        {...(onCreate ? { onCreate } : {})}
        self={self}
        chosen={chosen}
        attributes={{ id: `${id}-input`, 'aria-label': field.name, autoFocus: true }}
      />
      <Button variant="outline" size="sm" className="self-end" onClick={onDone}>
        {t('done')}
      </Button>
    </div>
  )
}

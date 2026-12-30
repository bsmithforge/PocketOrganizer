// The fields of an entry as lines under its face. What has a value is a line. What is empty and not needed is a
// "+ Name" button until someone reaches for it, and "+ Add…" finds the rest, or adds a field for this one only.

import { Link } from '@tanstack/react-router'
import { PlusIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Entry, type ExtraField, extraKinds, type LinkBack, mostExtra } from '../../shared/entries.ts'
import { isEmpty, rules } from '../../shared/fields/index.ts'
import { canFill, canRun, type EntryType, type Field, type Kind, most } from '../../shared/types.ts'
import { useMayUpload } from '../files/upload.ts'
import { askFirst } from '../parts/ask.tsx'
import { Button } from '../parts/button.tsx'
import { Input } from '../parts/input.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { notify } from '../parts/notice.tsx'
import { Select } from '../parts/select.tsx'
import { Switch } from '../parts/switch.tsx'
import { useMe } from '../screens/shell.tsx'
import { useUnsaved } from '../unsaved.ts'
import { AddField } from './add-field.tsx'
import { current, type ExtraPart, extrasOf, newId } from './draft.ts'
import { beginsFrom } from './ends.ts'
import { Clash, type FormState, Refusal, useOthers } from './fields.tsx'
import { guessKind, typed } from './guess.ts'
import { focusBack, Line, type LineField } from './line.tsx'
import { LinkChip } from './rest.tsx'
import { Value } from './value.tsx'

/** A field for this entry only, before its first value says what kind it is. */
interface Starting {
  part: string
  name: string
  /** What was chosen, rather than guessed. */
  kind?: Kind
  value?: unknown
}

/** A dashed button that adds what isn't there yet. */
export const addPill =
  'flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border px-3 text-sm text-muted-foreground outline-none hover:border-solid hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50'

export interface LinesProps {
  /** In the language shown. */
  type: EntryType
  form: FormState
  canWrite: boolean
  entry: Entry | undefined
  /** The line that is being changed. */
  open: string | undefined
  onOpen: (part: string | undefined) => void
}

/** Fields that the lines leave to others: the name and the steps on the face, and text below. */
export const inLines = (field: Field, steps: Field | undefined) =>
  !field.hidden && !field.title && field.id !== steps?.id && field.kind !== 'long_text' && field.kind !== 'rich_text'

export function Lines({
  type,
  form,
  canWrite,
  entry,
  open,
  onOpen,
  fields,
  texts,
}: LinesProps & {
  fields: Field[]
  /** Long texts that are empty, which are added below the lines. */
  texts: { field: Field; onAdd: () => void }[]
}) {
  const { t } = useTranslation()
  // A line that had a value stays a line until the page is left, also once it is emptied.
  const seen = useRef(new Set<string>())
  const [starting, setStarting] = useState<Starting>()
  const shownValue = (field: Field) => (field.running ? form.newest(field.id).value : current(form.draft, field.id))
  // A running field that was emptied still has its values before, so it stays a line too.
  for (const field of fields)
    if (!isEmpty(shownValue(field)) || (field.running && form.newest(field.id).last)) seen.current.add(field.id)
  // Someone who may only look sees what is there, and nothing of what isn't. So does someone who can't fill it.
  const isLine = (field: Field) =>
    seen.current.has(field.id) ||
    (canWrite &&
      canFill(field) &&
      (open === field.id ||
        field.required ||
        form.draft.refused[field.id] ||
        (field.running && !isEmpty(form.draft.mine[field.id]))))
  const lines = fields.filter(isLine)
  const unused = canWrite ? fields.filter(each => !isLine(each) && canFill(each)) : []
  const extras = extrasOf(form.draft).filter(
    ([, value]) => value && (canWrite || !isEmpty(value.value) || value.running),
  )
  // Removed here while someone else changed it, so it has no line, only the question which to keep.
  const removed = canWrite ? extrasOf(form.draft).filter(([, value]) => !value) : []
  const reach = (part: string) => onOpen(part)
  // A field for files asks for them at once, and its line shows once something was chosen, so nothing moves before.
  const mayUpload = useMayUpload()
  const picker = useRef<HTMLInputElement>(null)
  const choosing = useRef<Field>(undefined)
  const [chosen, setChosen] = useState<{ part: string; files: File[] }>()
  useEffect(() => {
    if (chosen && open !== chosen.part) setChosen(undefined)
  }, [open, chosen])
  const reachField = (field: Field) => {
    if (field.kind !== 'file' || field.running || !mayUpload || !picker.current) return reach(field.id)
    choosing.current = field
    picker.current.multiple = field.many ?? false
    picker.current.click()
  }
  const startsFrom = (field: Field) => beginsFrom(type, field.id, part => current(form.draft, part))

  return (
    <>
      {(lines.length > 0 || extras.length > 0 || removed.length > 0 || starting || entry) && (
        <div data-slot="field-lines" className="grid grid-cols-1 gap-x-8 @lg:grid-cols-2 @3xl:grid-cols-3">
          {lines.map(field => (
            <TypeLine
              key={field.id}
              field={field}
              form={form}
              canWrite={canWrite && canFill(field)}
              open={open}
              onOpen={onOpen}
              startsFrom={startsFrom(field)}
              chosen={chosen?.part === field.id ? chosen.files : undefined}
            />
          ))}
          {extras.map(([part, value]) => (
            <ExtraLine
              key={part}
              part={part}
              value={value!}
              form={form}
              type={type}
              saved={entry?.extra ?? []}
              canWrite={canWrite}
              open={open === part}
              onOpen={is => onOpen(is ? part : undefined)}
            />
          ))}
          {removed.map(([part]) => (
            <div key={part} data-part={part} className="col-span-full">
              <ExtraClash part={part} form={form} />
            </div>
          ))}
          {starting && (
            <StartingLine
              starting={starting}
              onChange={setStarting}
              form={form}
              onDone={() => {
                setStarting(undefined)
                onOpen(undefined)
              }}
            />
          )}
          {entry && <LinkedFrom id={entry.id} />}
        </div>
      )}
      {canWrite && (
        <div data-slot="add-fields" className="flex flex-wrap gap-2">
          {[...unused.map(field => ({ field, onAdd: () => reachField(field) })), ...texts].map(({ field, onAdd }) => (
            <button
              key={field.id}
              type="button"
              data-slot="add-field"
              data-part={field.id}
              data-back
              aria-label={t('page.add', { name: field.name })}
              className={addPill}
              onClick={onAdd}
            >
              <PlusIcon aria-hidden className="size-3.5" />
              {field.name}
            </button>
          ))}
          <AddField
            fields={[...unused, ...texts.map(each => each.field)]}
            taken={[
              ...type.fields.filter(each => !each.hidden).map(each => each.name),
              ...extras.map(([, v]) => v!.name),
            ]}
            canOwn={extras.length < mostExtra && !starting}
            onField={field => (texts.find(each => each.field.id === field.id)?.onAdd ?? (() => reachField(field)))()}
            onOwn={name => {
              const part = `extra.${newId()}`
              setStarting({ part, name })
              onOpen(part)
            }}
          />
          <input
            ref={picker}
            type="file"
            hidden
            onChange={({ target }) => {
              const files = [...(target.files ?? [])]
              // So that choosing the same one again counts as well.
              target.value = ''
              const field = choosing.current
              if (!field || !files.length) return
              setChosen({ part: field.id, files })
              reach(field.id)
            }}
          />
        </div>
      )}
    </>
  )
}

function TypeLine({
  field,
  form,
  canWrite,
  open,
  onOpen,
  startsFrom,
  chosen,
}: {
  field: Field
  form: FormState
  canWrite: boolean
  open: string | undefined
  onOpen: (part: string | undefined) => void
  startsFrom: unknown
  chosen: File[] | undefined
}) {
  const refused = form.draft.refused[field.id]
  const newest = field.running ? form.newest(field.id) : undefined
  return (
    <Line
      field={field}
      value={current(form.draft, field.id)}
      {...(canWrite ? { onValue: (value: unknown) => form.onChange(field.id, value), onSave: form.onSave } : {})}
      open={open === field.id}
      onOpen={is => onOpen(is ? field.id : undefined)}
      startsFrom={startsFrom}
      chosen={chosen}
      linked={form.linked}
      onPicked={form.onPicked}
      onCreate={form.onCreate}
      self={form.self}
      running={
        newest && {
          newest,
          onAdd: (said, once) => form.onAdd({ ...said, field: field.id }, once),
          onShowLog: form.onShowLog && (() => form.onShowLog!(field.id)),
          // Someone may have made it a running field while this was being typed.
          left: form.draft.mine[field.id],
          onLeft: () => field.id in form.draft.mine && form.onDecide(field.id, 'theirs'),
        }
      }
      invalid={Boolean(refused)}
      below={
        <>
          <Refusal id={field.id} refused={refused} as={`value_${field.kind}`} />
          <Clash part={field.id} form={form}>
            {theirs => (isEmpty(theirs) ? undefined : <Value field={field} value={theirs} linked={form.linked} />)}
          </Clash>
        </>
      }
    />
  )
}

/** A field that only this entry has. Its name opens it, to change its name or take it out. */
function ExtraLine({
  part,
  value,
  form,
  type,
  saved,
  canWrite,
  open,
  onOpen,
}: {
  part: string
  value: ExtraPart
  form: FormState
  type: EntryType
  saved: ExtraField[]
  canWrite: boolean
  open: boolean
  onOpen: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const id = part.slice('extra.'.length)
  const others = useOthers(type, saved)
  const refused = form.draft.refused[part]
  const aboutName = refused?.problem.field?.endsWith('.name')
  const name = value.name || t('field.unnamed')
  const change = (more: Partial<ExtraPart>) => form.onChange(part, { ...value, ...more })
  const newest = value.running ? form.newest(id) : undefined
  const remove = async () => {
    // The values it kept go from the story with it, and can't come back, so that asks first. Links always ask, since
    // some may lead to what is hidden from this person, and nothing here says so.
    const kept = saved.find(each => each.id === id)
    const count = kept?.last?.count ?? 0
    const asks = count > 0 || (kept?.running && kept.kind === 'link')
    const ask = { title: t('page.removeValues', { name }), text: t('page.removeValuesHint', { count }) }
    if (asks && !(await askFirst({ ...ask, stay: t('page.keepIt'), leave: t('field.remove', { name }) }))) return
    form.onChange(part, undefined)
    form.onSave?.()
    notify({
      text: t('thing.removed', { name }),
      ...(asks
        ? {}
        : {
            undo: async () => {
              form.onChange(part, value)
              form.onSave?.()
            },
          }),
    })
  }
  const field: LineField = {
    id: part,
    name,
    kind: value.kind,
    many: true,
    to: [],
    ...(value.unit ? { unit: value.unit } : {}),
  }
  const count = others(value)
  return (
    <Line
      field={field}
      value={value.value}
      {...(canWrite ? { onValue: (next: unknown) => change({ value: next }), onSave: form.onSave } : {})}
      open={open}
      onOpen={onOpen}
      linked={form.linked}
      onPicked={form.onPicked}
      self={form.self}
      running={
        newest && {
          newest,
          onAdd: (said, once) => form.onAdd({ ...said, field: id }, once),
          onShowLog: form.onShowLog && (() => form.onShowLog!(id)),
        }
      }
      tag={<OnlyHere />}
      nameOpens={t('page.changeField', { name })}
      invalid={Boolean(refused)}
      more={
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t('entry.extraName')}
              placeholder={t('entry.extraName')}
              className="w-auto min-w-40 flex-1"
              maxLength={most.name}
              value={value.name}
              onChange={({ target }) => change({ name: target.value })}
              {...(aboutName ? { 'aria-invalid': true } : {})}
            />
            {value.kind === 'number' && (
              <Input
                aria-label={t('field.unit')}
                placeholder={t('field.unit')}
                className="w-24"
                maxLength={most.unit}
                value={value.unit ?? ''}
                onChange={({ target }) => change({ unit: target.value })}
              />
            )}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={remove}>
              <XIcon data-icon="inline-start" />
              {t('field.remove', { name })}
            </Button>
          </div>
          {canRun(value.kind) && (
            // biome-ignore lint/a11y/noLabelWithoutControl: the switch inside is one
            <label className="flex items-center gap-2 self-start text-sm text-muted-foreground">
              <Switch
                size="sm"
                checked={value.running ?? false}
                onCheckedChange={on => {
                  const { running: _, ...rest } = value
                  // Its newest value is the one it goes on with.
                  change(on ? { ...rest, running: true } : { ...rest, value: form.newest(id).value })
                }}
              />
              {t('field.running')}
            </label>
          )}
          {count > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('entry.othersHaveIt', { count })}{' '}
              <Link to="/types/$id" params={{ id: type.id }} className="text-link hover:underline">
                {t('entry.addToAll', { name: type.plural })}
              </Link>
            </p>
          )}
        </>
      }
      below={
        <>
          <Refusal id={part} refused={refused} as={aboutName ? 'extra_name' : `value_${value.kind}`} />
          <ExtraClash part={part} form={form} />
        </>
      }
    />
  )
}

/** Someone else changed a field of this entry's own, also when it was removed here. */
function ExtraClash({ part, form }: { part: string; form: FormState }) {
  return (
    <Clash part={part} form={form}>
      {theirs => {
        const extra = theirs as ExtraPart | undefined
        return (
          extra && (
            <>
              <p className="font-medium">{extra.name}</p>
              {!isEmpty(extra.value) && <Value field={extra} value={extra.value} linked={form.linked} />}
            </>
          )
        )
      }}
    </Clash>
  )
}

function OnlyHere() {
  const { t } = useTranslation()
  return (
    <span
      data-slot="only-here"
      className="shrink-0 rounded border border-border px-1 text-[11px] leading-4 text-muted-foreground"
    >
      {t('page.onlyHere')}
    </span>
  )
}

/** A new field of this entry's own. It is only added once it has a first value. */
function StartingLine({
  starting,
  onChange,
  form,
  onDone,
}: {
  starting: Starting
  onChange: (starting: Starting) => void
  form: FormState
  onDone: () => void
}) {
  const { t } = useTranslation()
  const { timeZone } = useMe()
  const { part, name, value } = starting
  // Leaving it saves it, but closing the window doesn't leave it first.
  useUnsaved(!isEmpty(value), () => true)
  const kind = starting.kind ?? (typeof value === 'string' ? guessKind(value) : 'text')
  // Typed kinds are typed as text until the line is saved, so that the box doesn't change while typing.
  const shown: Kind = typed.includes(kind) ? 'text' : kind
  const save = () => {
    if (isEmpty(value)) return onDone()
    let saved = value
    if (typeof value === 'string' && kind !== 'text') {
      const field = { kind, name } as Field
      const rule = rules[kind]
      saved = rule.fromText?.(value.trim(), field, timeZone) ?? rule.check(value.trim(), field, timeZone)
    }
    // What doesn't fit the kind that was guessed stays as it was typed.
    const isText = isEmpty(saved) && typeof value === 'string'
    form.onChange(part, { name, kind: isText ? 'text' : kind, value: isText ? value : saved })
    form.onSave?.()
    onDone()
  }
  return (
    <Line
      field={{ id: part, name, kind: shown, many: true, to: [] }}
      value={value}
      onValue={next => onChange({ ...starting, value: next })}
      onSave={save}
      open
      onOpen={() => {}}
      onCancel={() => {
        onDone()
        focusBack('add-any', true)
      }}
      linked={form.linked}
      onPicked={form.onPicked}
      self={form.self}
      tag={<OnlyHere />}
      more={
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Select
            aria-label={t('page.kindOf', { name })}
            className="w-auto"
            value={kind}
            onChange={({ target }) => {
              const chosen = target.value as Kind
              // A value of another sort of box doesn't fit the new one.
              const keeps = typed.includes(chosen) === typed.includes(kind)
              onChange({ ...starting, kind: chosen, ...(keeps ? {} : { value: undefined }) })
            }}
          >
            {extraKinds.map(each => (
              <option key={each} value={each}>
                {t(`kinds.${each}`)}
              </option>
            ))}
          </Select>
          {!starting.kind && typeof value === 'string' && value.trim() && <span>{t('page.guessed')}</span>}
        </div>
      }
    />
  )
}

function LinkedFrom({ id }: { id: string }) {
  const { t } = useTranslation()
  const list = useList<LinkBack>('linked', `/entries/${id}/linked-from`)
  if (!list.items?.length) return null
  return (
    <div data-slot="field-line" data-part="linked-from" className="flex min-w-0 flex-col border-b border-border py-1.5">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span data-slot="field-line-name" className="text-sm text-muted-foreground">
          {t('entry.linkedFrom')}
        </span>
        <span className="flex min-w-0 flex-wrap justify-end gap-1.5">
          {list.items.map(each => (
            <LinkChip key={each.id} id={each.id} linked={[each]} />
          ))}
        </span>
      </div>
      <ShowMore list={list} />
    </div>
  )
}

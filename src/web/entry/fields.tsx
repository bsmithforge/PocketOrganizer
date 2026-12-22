// The form of an entry: the fields of its type, and those that only it has.

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PlusIcon, XIcon } from 'lucide-react'
import { type ReactNode, type PointerEvent as ReactPointerEvent, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type ExtraField, extraKinds, isTranslatable, type Linked, mostExtra } from '../../shared/entries.ts'
import type { Problem } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import type { List } from '../../shared/people.ts'
import { canRun, type EntryType, type Field, type Kind, most } from '../../shared/types.ts'
import { extraKey, type ExtraPart as SharedExtra } from '../../shared/views.ts'
import { ask } from '../api.ts'
import { kindIcons } from '../builder/kinds.tsx'
import { type Newest, Running } from '../log/running.tsx'
import type { Saying } from '../log/say.tsx'
import { Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { problemText } from '../parts/form.tsx'
import { goTo } from '../parts/go-to.ts'
import { Input } from '../parts/input.tsx'
import { notify } from '../parts/notice.tsx'
import { panel } from '../parts/panel.tsx'
import { Switch } from '../parts/switch.tsx'
import { useMe } from '../screens/shell.tsx'
import { languageName } from '../text/format.ts'
import { current, type Draft, type ExtraPart, extrasOf, newId } from './draft.ts'
import { ValueInput } from './input.tsx'
import { Value } from './value.tsx'

export interface FormState {
  draft: Draft
  onChange: (part: string, value: unknown) => void
  /** The same for formatted text, which is only read when it is saved. */
  onHold?: (part: string, read: () => unknown) => void
  onDecide: (part: string, whose: 'mine' | 'theirs') => void
  linked: Linked[]
  onPicked: (picked: Linked) => void
  /** Makes a linked entry from a name typed into a link picker. */
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
  /** The entry, once it was saved. */
  self: string | undefined
  /** What a running field says now. */
  newest: (field: string) => Newest
  /** Adds to the log, after saving whatever has to be there first. */
  onAdd: (said: Saying & { field?: string }, once: string) => Promise<unknown>
  /** Goes to the log, with only this field in it. */
  onShowLog?: (field: string) => void
}

export function EntryField({
  field,
  form,
  autoFocus,
  isShared,
}: {
  field: Field
  form: FormState
  autoFocus?: boolean
  /** Written in another language than the first, where it is the same in all of them. */
  isShared?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  if (field.running) return <RunningField field={field} form={form} />
  const value = current(form.draft, field.id)
  const refused = form.draft.refused[field.id]
  const label = (
    <FieldLabel id={`${id}-label`} htmlFor={id}>
      {field.name}
      {field.required && isEmpty(value) && (
        <span className="font-normal text-muted-foreground">{t('entry.needed')}</span>
      )}
      {isShared && <span className="font-normal text-muted-foreground">{t('entry.everywhere')}</span>}
    </FieldLabel>
  )
  const input = (
    <ValueInput
      field={field}
      value={value}
      onChange={value => form.onChange(field.id, value)}
      onHold={form.onHold && (read => form.onHold!(field.id, read))}
      linked={form.linked}
      onPicked={form.onPicked}
      onCreate={form.onCreate}
      self={form.self}
      attributes={describe(id, refused, field.help, autoFocus)}
    />
  )
  return (
    <Row {...(refused ? { 'data-invalid': true } : {})} data-part={field.id}>
      {field.kind === 'toggle' ? (
        <div className="flex items-center gap-3">
          {input}
          {label}
        </div>
      ) : (
        <>
          {label}
          {input}
        </>
      )}
      <Refusal id={id} refused={refused} as={`value_${field.kind}`} />
      {field.help && <FieldDescription id={`${id}-help`}>{field.help}</FieldDescription>}
      <Clash part={field.id} form={form}>
        {theirs => (isEmpty(theirs) ? undefined : <Value field={field} value={theirs} linked={form.linked} />)}
      </Clash>
    </Row>
  )
}

function RunningField({ field, form }: { field: Field; form: FormState }) {
  const { t } = useTranslation()
  const id = useId()
  const { mine } = form.draft
  return (
    <Row data-part={field.id}>
      <FieldLabel id={`${id}-label`} htmlFor={id}>
        {field.name}
        {field.required && isEmpty(form.newest(field.id).value) && (
          <span className="font-normal text-muted-foreground">{t('entry.needed')}</span>
        )}
      </FieldLabel>
      <div {...panel('row')}>
        <Running
          id={id}
          fieldId={field.id}
          field={field}
          form={form}
          // Someone may have made it a running field while this was being typed.
          left={mine[field.id]}
          onLeft={() => field.id in mine && form.onDecide(field.id, 'theirs')}
        />
      </div>
      {field.help && <FieldDescription>{field.help}</FieldDescription>}
    </Row>
  )
}

const describe = (id: string, refused: Draft['refused'][string] | undefined, help = '', autoFocus = false) => {
  const described = [refused && `${id}-problem`, help && `${id}-help`].filter(Boolean).join(' ')
  return {
    id,
    ...(refused ? { 'aria-invalid': true as const } : {}),
    ...(described ? { 'aria-describedby': described } : {}),
    ...(autoFocus ? { autoFocus } : {}),
  }
}

/** What is wrong with a value, in our own words for its kind. */
function Refusal({ id, refused, as }: { id: string; refused: { problem: Problem } | undefined; as: string }) {
  const { t } = useTranslation()
  return refused && <FieldError id={`${id}-problem`}>{problemText(t, { ...refused.problem, field: as })}</FieldError>
}

/** Someone else changed the same. Shows what they made of it, so that a person decides and not the computer. */
function Clash({ part, form, children }: { part: string; form: FormState; children: (theirs: unknown) => ReactNode }) {
  const { t } = useTranslation()
  const clash = form.draft.clashes[part]
  if (!clash) return null
  const { by: name, theirs } = clash
  const shown = children(theirs)
  return (
    <div role="alert" data-invalid {...panel('row', 'flex flex-col gap-2.5 border-destructive/40 text-sm')}>
      <p className="font-medium">{t(shown ? 'entry.clash' : 'entry.clashEmptied', { name })}</p>
      {shown && <div className="max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2">{shown}</div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onPointerDown={press('mine')} onClick={click('mine')}>
          {t('entry.keepMine')}
        </Button>
        <Button type="button" size="sm" variant="outline" onPointerDown={press('theirs')} onClick={click('theirs')}>
          {t('entry.useTheirs')}
        </Button>
      </div>
      <p className="text-muted-foreground">{t('entry.clashKept')}</p>
    </div>
  )

  function click(whose: 'mine' | 'theirs') {
    return () => form.onDecide(part, whose)
  }

  function press(whose: 'mine' | 'theirs') {
    return (event: ReactPointerEvent) => {
      event.preventDefault()
      form.onDecide(part, whose)
    }
  }
}

/** Fields that only this entry has, for what doesn't come up often enough to belong to the type. */
export function Extras({
  form,
  type,
  saved,
  first,
}: {
  form: FormState
  type: EntryType
  saved: ExtraField[]
  /** Written in another language than the first: that one's code, and the text there. */
  first?: { language: string; extra: ExtraField[] | undefined } | undefined
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLDivElement>(null)
  const extras = extrasOf(form.draft)
  const others = useOthers(type, saved)
  const add = (kind: Kind) => {
    const part = `extra.${newId()}`
    goTo(
      () => form.onChange(part, { name: '', kind }),
      () => list.current?.querySelector<HTMLElement>(`[data-part="${part}"] input`),
    )
  }
  return (
    <section ref={list} className="flex flex-col items-start gap-3">
      {extras.length > 0 && (
        <ul className="flex w-full flex-col gap-3">
          {extras.map(([part, value]) => (
            <ExtraRow
              key={part}
              part={part}
              value={value}
              form={form}
              first={first && { ...first, value: first.extra?.find(each => `extra.${each.id}` === part)?.value }}
            >
              {value && others(value) > 0 && (
                <p className="px-2.5 text-sm text-muted-foreground">
                  {t('entry.othersHaveIt', { count: others(value) })}{' '}
                  <Link to="/types/$id" params={{ id: type.id }} className="text-link hover:underline">
                    {t('entry.addToAll', { name: type.plural })}
                  </Link>
                </p>
              )}
            </ExtraRow>
          ))}
        </ul>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={extras.length >= mostExtra} />}>
          <PlusIcon data-icon="inline-start" />
          {t('entry.addExtra')}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          {extraKinds.map(kind => {
            const Icon = kindIcons[kind]
            return (
              <DropdownMenuItem key={kind} onClick={() => add(kind)}>
                <Icon className="text-muted-foreground" />
                {t(`kinds.${kind}`)}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="text-sm text-muted-foreground">{t('entry.addExtraHint')}</p>
    </section>
  )
}

/** How many other entries have the same field for themselves. Then it may belong to all of them. */
function useOthers(type: EntryType, saved: ExtraField[]) {
  const { access } = useMe()
  const refOf = ({ kind, name }: Pick<ExtraField, 'kind' | 'name'>) => `extra:${extraKey(kind, name)}`
  const refs = saved.map(refOf)
  const { data } = useQuery({
    // Asks again once one was added here or got another name.
    queryKey: ['entries', 'extra-fields', type.id, refs.join()],
    queryFn: () => ask<List<SharedExtra>>(`/types/${type.id}/extra-fields`),
    enabled: can(access, 'types') && refs.length > 0,
    placeholderData: keepPreviousData,
  })
  return (extra: ExtraPart) => {
    const found = refs.includes(refOf(extra)) && data?.items.find(each => each.ref === refOf(extra))
    return found ? found.entries - 1 : 0
  }
}

function ExtraRow({
  part,
  value,
  form,
  first,
  children,
}: {
  part: string
  value: ExtraPart | undefined
  form: FormState
  first: { language: string; value: unknown } | undefined
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const fieldId = part.slice('extra.'.length)
  const newest = form.newest(fieldId)
  const refused = form.draft.refused[part]
  const aboutName = refused?.problem.field?.endsWith('.name')
  const change = (more: Partial<ExtraPart>) => form.onChange(part, { ...value!, ...more })
  const run = (on: boolean) => {
    const { running: _, ...rest } = value!
    // Its newest value is the one it goes on with.
    form.onChange(part, on ? { ...rest, running: true } : { ...rest, value: newest.value })
  }
  const remove = () => {
    const name = value?.name || t('field.unnamed')
    form.onChange(part, undefined)
    notify({ text: t('thing.removed', { name }), undo: async () => form.onChange(part, value) })
  }
  const cross = {
    variant: 'ghost',
    size: 'icon-sm',
    className: 'absolute end-2.5 top-3 text-muted-foreground',
    'aria-label': t('field.remove', { name: value?.name || t('field.unnamed') }),
  } as const
  return (
    <li data-part={part} {...panel('box', 'relative flex flex-col gap-2 bg-transparent p-3')}>
      {value && (
        <>
          <div className="flex items-center gap-2 pe-9">
            <Input
              aria-label={t('entry.extraName')}
              placeholder={t('entry.extraName')}
              className="flex-1 border-transparent font-medium not-focus:not-placeholder-shown:bg-transparent"
              maxLength={most.name}
              value={value.name}
              onChange={({ target }) => change({ name: target.value })}
              {...(aboutName ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {})}
            />
            {value.kind === 'number' && (
              <Input
                aria-label={t('field.unit')}
                placeholder={t('field.unit')}
                className="w-20"
                maxLength={most.unit}
                value={value.unit ?? ''}
                onChange={({ target }) => change({ unit: target.value })}
              />
            )}
          </div>
          {value.running ? (
            <>
              <span id={`${id}-label`} hidden>
                {value.name}
              </span>
              <Running
                id={id}
                fieldId={fieldId}
                field={{ ...value, many: true, to: [] }}
                form={form}
                className="px-2.5"
              />
            </>
          ) : (
            <ValueInput
              field={{ ...value, unit: '', many: true, to: [] }}
              value={value.value}
              onChange={value => change({ value })}
              linked={form.linked}
              onPicked={form.onPicked}
              onCreate={form.onCreate}
              self={form.self}
              attributes={{ ...describe(id, aboutName ? undefined : refused), 'aria-label': value.name }}
            />
          )}
          {first && !isTranslatable(value) && (
            <p className="px-2.5 text-sm text-muted-foreground">{t('entry.everywhere')}</p>
          )}
          {first && isTranslatable(value) && !isEmpty(first.value) && (
            <p className="px-2.5 text-sm break-words whitespace-pre-wrap text-muted-foreground" lang={first.language}>
              {t('entry.inFirst', { name: languageName(first.language), text: String(first.value) })}
            </p>
          )}
          {canRun(value.kind) && (
            // biome-ignore lint/a11y/noLabelWithoutControl: the switch inside is one
            <label className="flex items-center gap-2 self-start px-2.5 text-sm text-muted-foreground">
              <Switch size="sm" checked={value.running ?? false} onCheckedChange={run} />
              {t('field.running')}
            </label>
          )}
          {children}
          {/* Last, so that Tab goes from the name to the value. */}
          <Button {...cross} onClick={remove}>
            <XIcon />
          </Button>
          <Refusal id={id} refused={refused} as={aboutName ? 'extra_name' : `value_${value.kind}`} />
        </>
      )}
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
    </li>
  )
}

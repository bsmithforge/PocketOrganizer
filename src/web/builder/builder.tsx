// Where people define a kind of thing: what it is called, how it looks, and its fields.

import { useMutation } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { can } from '../../shared/access.ts'
import { type Problem, Refused } from '../../shared/errors.ts'
import { makeKey } from '../../shared/keys.ts'
import { sharedFirst } from '../../shared/sending.ts'
import { type EntryType, type Field, type Kind, kinds, most } from '../../shared/types.ts'
import { queries, refreshAccess, send } from '../api.ts'
import { Button } from '../parts/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../parts/dropdown-menu.tsx'
import { FieldDescription, FieldError, FieldLabel, Field as Row } from '../parts/field.tsx'
import { ProblemText, problemText } from '../parts/form.tsx'
import { goTo } from '../parts/go-to.ts'
import { IconPicker } from '../parts/icon-picker.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { Reorder } from '../parts/reorder.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { useMe } from '../screens/shell.tsx'
import { useUnsaved } from '../unsaved.ts'
import { TypeBoard } from './board.tsx'
import { TypeCalendar } from './calendar.tsx'
import { ChangeKind } from './change-kind.tsx'
import { type Draft, draftOf, isNew, moved, newField, pluralOf, toSend } from './draft.ts'
import { FieldRow } from './field-row.tsx'
import { kindIcons } from './kinds.tsx'
import { TypeLanguages } from './languages.tsx'
import { TypeNames } from './names.tsx'
import { Preview } from './preview.tsx'
import { Removed } from './removed.tsx'
import { Repeated } from './repeated.tsx'
import { TypeSending } from './sending.tsx'
import { Settings } from './settings.tsx'
import { Who } from './who.tsx'

const same = (a: Draft, b: Draft) => JSON.stringify(toSend(a)) === JSON.stringify(toSend(b))

export function Builder({
  type,
  start,
  types,
  onSaved,
  children,
}: {
  /** The type to change, or nothing for a new one. */
  type?: EntryType
  start: Draft
  types: EntryType[]
  onSaved: (type: EntryType) => void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const { access, languages } = useMe()
  // What was last saved. Someone else's later changes don't replace what is being typed here.
  const [saved, setSaved] = useState(type)
  const [draft, setDraft] = useState(start)
  // Fields only say whether they go out once something in the place is sent.
  const sharing = draft.sending || types.some(each => each.sending)
  const [open, setOpen] = useState<string>()
  const [guessPlural, setGuessPlural] = useState(!start.plural)
  const form = useRef<HTMLFormElement>(null)
  const dirty = !same(draft, saved ? draftOf(saved) : start)

  const keep = (type: EntryType) => {
    setSaved(type)
    setDraft(draftOf(type))
  }
  const save = useMutation({
    mutationFn: () =>
      saved
        ? send<EntryType>('PATCH', `/types/${saved.id}`, { ...toSend(draft), marker: saved.marker })
        : send<EntryType>('POST', '/types', toSend(draft)),
    onSuccess: async type => {
      keep(type)
      // Making a type, or making one private, can add to what this person may do.
      await refreshAccess().catch(() => {})
      onSaved(type)
    },
  })
  const done = (type: EntryType) => {
    keep(type)
    queries.invalidateQueries({ queryKey: ['types'] })
  }
  useUnsaved(dirty, () => confirm(t('type.leave')))

  const problems = save.error instanceof Refused ? save.error.problems : []
  // Some share a name with other forms, but need other words here.
  const about = (name: string) =>
    problems.filter(each => each.field === name).map(each => ({ ...each, field: `type_${name}` }))
  const aboutField = (field: Field) => {
    const at = `fields.${draft.fields.indexOf(field)}.`
    return problems.filter(each => each.field?.startsWith(at)).map(each => ({ ...each, field: shorten(each, at) }))
  }
  useEffect(() => {
    if (save.error) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
  }, [save.error])

  const change = (more: Partial<Draft>) => {
    if (save.error) save.reset()
    setDraft(draft => ({ ...draft, ...more }))
  }
  const shown = draft.fields.filter(each => !each.hidden)
  const hidden = draft.fields.filter(each => each.hidden)
  const setFields = (shown: Field[], rest = hidden) => change({ fields: [...shown, ...rest] })
  const changeField = (field: Field, more: Partial<Field>) =>
    change({
      fields: draft.fields.map(each =>
        each.id === field.id ? { ...each, ...more } : more.steps ? { ...each, steps: false } : each,
      ),
    })
  const nameOf = (field: string) => form.current?.querySelector<HTMLElement>(`[data-field="${field}"] input`)
  const add = (kind: Kind) => {
    const field = newField(kind, { shared: sharedFirst(kind, draft.sending) })
    goTo(
      () => {
        setFields([...shown, field])
        setOpen(field.id)
      },
      () => nameOf(field.id),
    )
  }
  const remove = (field: Field) => {
    const others = shown.filter(each => each !== field)
    goTo(
      () => setFields(others, isNew(field) ? hidden : [...hidden, { ...field, hidden: true }]),
      () => nameOf((others[shown.indexOf(field)] ?? others.at(-1)!).id),
    )
  }
  const makeTitle = (field: Field) =>
    change({
      fields: draft.fields.map(each => ({
        ...each,
        title: each.id === field.id,
        ...(each.id === field.id ? { required: true, inList: true, running: false, perLanguage: true } : {}),
      })),
    })

  const targets = [
    ...types.map(each => ({ id: each.id, name: each.plural })),
    ...(saved ? [] : [{ id: 'self', name: draft.plural || t('field.self') }]),
  ]
  const general = problems.filter(
    each =>
      !['name', 'plural', 'key', 'guidance', 'language', 'languageFiles'].includes(each.field ?? '') &&
      !/^(fields\.\d+\.|channels|dates\.)/.test(each.field ?? ''),
  )

  return (
    <form
      ref={form}
      noValidate
      className="flex flex-col gap-10"
      onSubmit={event => {
        event.preventDefault()
        if (!save.isPending) save.mutate()
      }}
      onKeyDown={event => {
        // Enter in a field shouldn't save a type that is only half done.
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
      }}
    >
      <section className="flex items-start gap-3 sm:gap-4">
        <div className="pt-5">
          <IconPicker icon={draft.icon} color={draft.color} onChange={change} />
        </div>
        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <Words
            label={t('type.name')}
            hint={t('type.nameHint')}
            problems={about('name')}
            value={draft.name}
            autoFocus={!draft.name}
            onChange={name => change({ name, ...(guessPlural ? { plural: pluralOf(name) } : {}) })}
          />
          <Words
            label={t('type.plural')}
            hint={t('type.pluralHint')}
            problems={about('plural')}
            value={draft.plural}
            onChange={plural => {
              setGuessPlural(!plural)
              change({ plural })
            }}
          />
        </div>
      </section>

      <section aria-labelledby={`${id}-fields`} className="flex flex-col items-start gap-3">
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-fields`} className="font-medium">
            {t('type.fields')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('type.fieldsHint')}</p>
        </div>
        <Reorder
          items={shown}
          nameOf={each => each.name || t('field.unnamed')}
          onMove={(from, to) => setFields(moved(shown, from, to))}
          className="flex w-full flex-col gap-2"
        >
          {(field, handle) => (
            <FieldRow
              field={field}
              handle={handle}
              open={open === field.id}
              onOpen={isOpen => setOpen(isOpen ? field.id : undefined)}
              onChange={more => changeField(field, more)}
              onRemove={() => remove(field)}
              problems={aboutField(field)}
              languages={draft.languages && languages.length > 1}
              sharing={sharing}
              sending={draft.sending}
            >
              <Settings
                field={field}
                languages={draft.languages}
                sharing={sharing}
                targets={targets}
                onChange={more => changeField(field, more)}
                onReplace={next => change({ fields: draft.fields.map(each => (each.id === field.id ? next : each)) })}
                onUseAsTitle={() => makeTitle(field)}
                changeKind={
                  saved && !isNew(field) && <ChangeKind type={saved} field={field} onDone={done} disabled={dirty} />
                }
              />
            </FieldRow>
          )}
        </Reorder>
        <div className="flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" disabled={draft.fields.length >= most.fields} />}>
              <PlusIcon data-icon="inline-start" />
              {t('type.addField')}
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-80 max-w-[calc(100vw-2rem)]">
              {kinds.map(kind => {
                const Icon = kindIcons[kind]
                return (
                  <DropdownMenuItem key={kind} className="items-start gap-2.5 py-1.5" onClick={() => add(kind)}>
                    <Icon className="mt-0.5 text-muted-foreground" />
                    <span className="flex flex-col">
                      {t(`kinds.${kind}`)}
                      <span className="text-xs text-muted-foreground">{t(`kindHints.${kind}`)}</span>
                    </span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* What is saved is what a new entry shows. Changes not saved yet can only be tried here. */}
          <Preview fields={shown} saved={dirty ? undefined : saved} />
        </div>
      </section>

      {saved && <Repeated type={saved} onAdopted={done} disabled={dirty} />}

      {saved && hidden.length > 0 && (
        <Removed
          type={saved}
          fields={hidden}
          onShow={field =>
            goTo(
              () =>
                setFields(
                  [...shown, { ...field, hidden: false }],
                  hidden.filter(each => each !== field),
                ),
              () => nameOf(field.id),
            )
          }
          onDeleted={done}
          canDelete={can(access, 'purge') && !dirty}
        />
      )}

      <Who type={saved} closed={draft.private} onChange={closed => change({ private: closed })} />

      <TypeLanguages
        draft={draft}
        saved={saved}
        problems={about('language')}
        fileProblems={about('languageFiles')}
        onChange={change}
      />

      <TypeSending
        draft={draft}
        saved={saved}
        problems={problems.filter(each => each.field?.startsWith('channels'))}
        onChange={change}
      />

      <TypeCalendar
        draft={draft}
        problems={problems.filter(each => each.field?.startsWith('dates.'))}
        onChange={change}
      />

      <TypeBoard draft={draft} onChange={change} />

      <section className="grid gap-6 sm:grid-cols-[2fr_1fr]">
        <Row>
          <FieldLabel htmlFor={`${id}-guidance`}>{t('type.guidance')}</FieldLabel>
          <Textarea
            id={`${id}-guidance`}
            maxLength={most.guidance}
            value={draft.guidance}
            onChange={({ target }) => change({ guidance: target.value })}
            aria-describedby={`${id}-guidance-hint`}
          />
          <FieldDescription id={`${id}-guidance-hint`}>{t('type.guidanceHint')}</FieldDescription>
        </Row>
        <Words
          label={t('type.key')}
          hint={t(saved ? 'type.keyHintSaved' : 'type.keyHint')}
          problems={about('key')}
          value={draft.key}
          placeholder={makeKey(draft.name, '-')}
          className="font-mono"
          autoCapitalize="none"
          spellCheck={false}
          onChange={key => change({ key })}
        />
      </section>

      <TypeNames draft={draft} onChange={change} onField={changeField} />

      {(dirty || !saved) && (
        <div {...panel('bar')}>
          <Button type="submit" disabled={save.isPending} focusableWhenDisabled>
            {saved ? t('save') : t('type.add')}
          </Button>
          {saved && (
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => {
                save.reset()
                setDraft(draftOf(saved))
              }}
            >
              {t('cancel')}
            </Button>
          )}
          {general.length > 0 || (save.error && !problems.length) ? (
            <ProblemText error={general.length ? new Refused(...(general as [Problem])) : save.error} />
          ) : (
            problems.length > 0 && <p className="text-sm text-destructive">{t('type.lookAbove')}</p>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {save.isSuccess && !dirty && t('saved')}
      </p>
      {children}
    </form>
  )
}

/** "fields.2.options.1.name" becomes "field_options_name", so that it can have its own words. */
const shorten = ({ field }: Problem, at: string) =>
  `field_${field!.slice(at.length).replace(/\.\d+/g, '').replaceAll('.', '_')}`

function Words({
  label,
  hint,
  problems,
  onChange,
  className = '',
  ...props
}: {
  label: string
  hint: string
  problems: Problem[]
  onChange: (value: string) => void
} & Omit<React.ComponentProps<'input'>, 'onChange'>) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <Row {...(problems.length ? { 'data-invalid': true } : {})}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        {...props}
        id={id}
        className={className}
        maxLength={most.name}
        aria-invalid={problems.length > 0 || undefined}
        aria-describedby={`${id}-hint${problems.length ? ` ${id}-problem` : ''}`}
        onChange={({ target }) => onChange(target.value)}
      />
      <FieldError id={`${id}-problem`} errors={problems.map(each => ({ message: problemText(t, each) }))} />
      <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
    </Row>
  )
}

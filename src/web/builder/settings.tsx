// Everything about one field that isn't its name.

import { type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { makeKey } from '../../shared/keys.ts'
import { canRun, type Field, type Kind, kinds, most, settingsOf } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { FieldDescription, FieldLabel, Field as Row } from '../parts/field.tsx'
import { Input } from '../parts/input.tsx'
import { Select } from '../parts/select.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { Textarea } from '../parts/textarea.tsx'
import { isNew, withKind } from './draft.ts'
import { Options } from './options.tsx'

/** A type that a link can point to. */
export interface Target {
  id: string
  name: string
}

interface Props {
  field: Field
  onChange: (change: Partial<Field>) => void
}

export function Settings({
  field,
  languages,
  sharing,
  targets,
  onChange,
  onReplace,
  onUseAsTitle,
  changeKind,
}: Props & {
  /** Whether the type is written in several languages. */
  languages: boolean
  /** Whether anything of the place is sent. */
  sharing: boolean
  targets: Target[]
  onReplace: (field: Field) => void
  onUseAsTitle: () => void
  /** For a saved field, whose values have to change too. */
  changeKind: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const [more, setMore] = useState(false)
  const has = (setting: (typeof settingsOf)[Kind][number]) => settingsOf[field.kind].includes(setting)
  return (
    <div className="flex flex-col gap-5 border-t p-4">
      {!field.title && (
        <div className="flex flex-col items-start gap-2">
          <label htmlFor={`${id}-kind`} className="text-sm font-medium">
            {t('field.kind')}
          </label>
          <div className="flex w-full flex-wrap items-center gap-2">
            {isNew(field) ? (
              <Select
                id={`${id}-kind`}
                className="max-w-xs"
                value={field.kind}
                onChange={({ target }) => onReplace(withKind(field, target.value as Kind))}
              >
                {kinds.map(each => (
                  <option key={each} value={each}>
                    {t(`kinds.${each}`)}
                  </option>
                ))}
              </Select>
            ) : (
              <>
                <span id={`${id}-kind`} className="text-sm">
                  {t(`kinds.${field.kind}`)}
                </span>
                {changeKind}
              </>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{t(`kindHints.${field.kind}`)}</p>
        </div>
      )}
      {has('options') && <Options field={field} onChange={onChange} />}
      {has('to') && <Targets field={field} targets={targets} onChange={onChange} />}
      {has('many') && (
        <SwitchRow
          label={t(field.kind === 'link' ? 'field.manyLinks' : 'field.manyFiles')}
          checked={field.many ?? false}
          onChange={many => onChange({ many })}
        />
      )}
      {has('unit') && (
        <Row>
          <FieldLabel htmlFor={`${id}-unit`}>{t('field.unit')}</FieldLabel>
          <Input
            id={`${id}-unit`}
            className="max-w-32"
            maxLength={most.unit}
            value={field.unit ?? ''}
            onChange={({ target }) => onChange({ unit: target.value })}
            aria-describedby={`${id}-unit-hint`}
          />
          <FieldDescription id={`${id}-unit-hint`}>{t('field.unitHint')}</FieldDescription>
        </Row>
      )}
      <Row>
        <FieldLabel htmlFor={`${id}-help`}>{t('field.help')}</FieldLabel>
        <Input
          id={`${id}-help`}
          maxLength={most.help}
          value={field.help}
          onChange={({ target }) => onChange({ help: target.value })}
          aria-describedby={`${id}-help-hint`}
        />
        <FieldDescription id={`${id}-help-hint`}>{t('field.helpHint')}</FieldDescription>
      </Row>
      {!field.title && (
        <>
          {canRun(field.kind) && (
            <SwitchRow
              label={t('field.running')}
              hint={t('field.runningHint')}
              checked={field.running ?? false}
              // The log belongs to the whole entry, so such a field is the same in every language.
              onChange={running => onChange({ running, ...(running ? { perLanguage: false } : {}) })}
            />
          )}
          {languages && !field.running && (
            <SwitchRow
              label={t('field.perLanguage')}
              hint={t('field.perLanguageHint')}
              checked={field.perLanguage}
              onChange={perLanguage => onChange({ perLanguage })}
            />
          )}
          {sharing && (
            <SwitchRow
              label={t('field.shared')}
              hint={t('field.sharedHint')}
              checked={field.shared}
              onChange={shared => onChange({ shared })}
            />
          )}
          {field.kind === 'choice' && (
            <SwitchRow
              label={t('thing.steps')}
              checked={field.steps ?? false}
              onChange={steps => onChange({ steps })}
            />
          )}
          <SwitchRow
            label={t('field.required')}
            hint={t('field.requiredHint')}
            checked={field.required}
            onChange={required => onChange({ required })}
          />
          <SwitchRow
            label={t('field.inList')}
            hint={t('field.inListHint')}
            checked={field.inList}
            onChange={inList => onChange({ inList })}
          />
        </>
      )}
      {has('default') && !field.title && <Default field={field} onChange={onChange} />}
      {more ? (
        <>
          <Row>
            <FieldLabel htmlFor={`${id}-key`}>{t('field.key')}</FieldLabel>
            <Input
              id={`${id}-key`}
              className="max-w-xs font-mono"
              maxLength={60}
              autoCapitalize="none"
              spellCheck={false}
              value={field.key}
              placeholder={makeKey(field.name, '_')}
              onChange={({ target }) => onChange({ key: target.value })}
              aria-describedby={`${id}-key-hint`}
            />
            <FieldDescription id={`${id}-key-hint`}>{t('field.keyHint')}</FieldDescription>
          </Row>
          {field.kind === 'text' && !field.title && (
            <div className="flex flex-col items-start gap-2">
              <Button variant="outline" size="sm" onClick={onUseAsTitle}>
                {t('field.useAsTitle')}
              </Button>
              <p className="text-sm text-muted-foreground">{t('field.useAsTitleHint')}</p>
            </div>
          )}
        </>
      ) : (
        <Button variant="link" size="sm" className="self-start px-0" onClick={() => setMore(true)}>
          {t('field.more')}
        </Button>
      )}
    </div>
  )
}

/** Boxes to tick. */
function Ticks({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: { id: string; name: string }[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {items.map(({ id, name }) => (
          <label key={id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={value.includes(id)}
              onChange={({ target }) => onChange(target.checked ? [...value, id] : value.filter(each => each !== id))}
            />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Targets({ field: { to = [] }, targets, onChange }: Props & { targets: Target[] }) {
  const { t } = useTranslation()
  // Types that this person can't see are kept, or taken out, all together.
  const others = to.includes('other') ? [{ id: 'other', name: t('field.otherTypes') }] : []
  return (
    <div className="flex flex-col gap-2">
      <Ticks label={t('field.to')} items={[...targets, ...others]} value={to} onChange={to => onChange({ to })} />
      <p className="text-sm text-muted-foreground">{t('field.toHint')}</p>
    </div>
  )
}

/** What new entries start with. */
function Default({ field, onChange }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { kind, options = [], default: value } = field
  const set = (value: unknown) => onChange({ default: value })
  const named = options.filter(each => !each.hidden && each.name.trim())
  if (kind === 'toggle')
    return <SwitchRow label={t('field.startsOn')} checked={value === true} onChange={on => set(on || undefined)} />
  if (kind === 'date' || kind === 'date_time')
    return (
      <SwitchRow
        label={t(kind === 'date' ? 'field.startsToday' : 'field.startsNow')}
        checked={value === 'now'}
        onChange={on => set(on ? 'now' : undefined)}
      />
    )
  if (kind === 'choices')
    return named.length ? (
      <Ticks label={t('field.default')} items={named} value={(value as string[]) ?? []} onChange={set} />
    ) : null
  if (kind === 'choice' && !named.length) return null
  return (
    <Row>
      <FieldLabel htmlFor={id}>{t('field.default')}</FieldLabel>
      {kind === 'choice' ? (
        <Select
          id={id}
          className="max-w-xs"
          value={(value as string) ?? ''}
          onChange={({ target }) => set(target.value || undefined)}
        >
          <option value="">{t('field.noDefault')}</option>
          {named.map(each => (
            <option key={each.id} value={each.id}>
              {each.name}
            </option>
          ))}
        </Select>
      ) : kind === 'long_text' ? (
        <Textarea id={id} value={(value as string) ?? ''} onChange={({ target }) => set(target.value)} />
      ) : kind === 'tags' ? (
        <TagsDefault id={id} value={(value as string[]) ?? []} onChange={set} />
      ) : (
        <Input
          id={id}
          className={kind === 'number' ? 'max-w-32' : ''}
          inputMode={kind === 'number' ? 'decimal' : kind === 'url' ? 'url' : 'text'}
          value={String(value ?? '')}
          onChange={({ target }) => set(target.value)}
        />
      )}
    </Row>
  )
}

function TagsDefault({ id, value, onChange }: { id: string; value: string[]; onChange: (value: string[]) => void }) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState(value.join(', '))
  return (
    <>
      <Input
        id={id}
        value={typed}
        aria-describedby={`${id}-hint`}
        onChange={({ target }) => {
          setTyped(target.value)
          onChange(
            target.value
              .split(',')
              .map(each => each.trim())
              .filter(Boolean),
          )
        }}
      />
      <FieldDescription id={`${id}-hint`}>{t('field.tagsHint')}</FieldDescription>
    </>
  )
}

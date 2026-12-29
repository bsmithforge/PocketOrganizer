// The type suggested from a folder, which can be changed before it is made: its names, whether it is private, each
// field's name and kind, what is left out, and the folders inside it.

import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImportShape, ImportSuggested, ImportType } from '../../shared/imports.ts'
import type { Kind } from '../../shared/types.ts'
import { Button } from '../parts/button.tsx'
import { Input } from '../parts/input.tsx'
import { panel } from '../parts/panel.tsx'
import { Select } from '../parts/select.tsx'
import { SwitchRow } from '../parts/switch-row.tsx'
import { TypeIcon } from '../parts/type-icon.tsx'
import { formatList } from '../text/format.ts'
import { under } from './said.ts'
import { Section } from './section.tsx'

/** Kinds that what a file says can be read as, without anything more to set up. */
const readable: Kind[] = ['text', 'long_text', 'number', 'toggle', 'date', 'date_time', 'tags', 'url', 'email', 'phone']

/** A field that was found, as it is with what someone changed about it, which shows before it is worked out again. */
type Found = ImportSuggested['fields'][number] & { isOut: boolean }
/** How many folders are named before the rest are only counted. */
const named = 3

export function NewTypeShape({
  id,
  type,
  shape,
  onShape,
}: {
  id: string
  type: ImportType
  shape: ImportShape
  /** Changes what was chosen last, which can be newer than what is shown here. */
  onShape: (next: (had: ImportShape) => ImportShape) => void
}) {
  const { t } = useTranslation()
  const suggested = type.suggested!
  const change = (key: string, more: NonNullable<ImportShape['fields']>[string]) =>
    onShape(had => ({ ...had, fields: { ...had.fields, [key]: { ...under(had.fields, key), ...more } } }))
  const fields = suggested.fields.map((each): Found => {
    const { name = each.name, kind = each.kind, leave = each.left ?? false } = under(shape.fields, each.key) ?? {}
    return { ...each, name, kind, isOut: leave }
  })

  return (
    <Section id={`${id}-type`} title={t('bring.aNewType')}>
      <div data-part="import-type" {...panel('box', 'flex flex-col gap-5')}>
        <div className="flex flex-wrap items-end gap-3">
          <TypeIcon icon={type.icon!} color={type.color!} className="size-9 rounded-lg" />
          <Name
            label={t('bring.typeName')}
            value={shape.plural ?? type.plural}
            onChange={plural => onShape(had => ({ ...had, plural }))}
          />
          <Name
            label={t('bring.typeOne')}
            value={shape.name ?? type.name}
            onChange={name => onShape(had => ({ ...had, name }))}
          />
        </div>

        <ul {...panel('list')}>
          {fields.map(field => (
            <li
              key={field.key}
              data-field={field.key}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3"
            >
              {field.isOut ? (
                <p className="min-w-0 flex-1 basis-48 text-muted-foreground break-words">
                  {t('bring.leftOut', { name: field.name })}
                </p>
              ) : (
                <>
                  <FieldName field={field} onChange={name => change(field.key, { name })} />
                  <FieldKind field={field} onChange={kind => change(field.key, { kind })} />
                  <p className="min-w-0 flex-1 basis-48 text-muted-foreground break-words">
                    {field.title && suggested.title !== 'top' ? (
                      <Select
                        aria-label={t('bring.fromOf', { name: field.name })}
                        value={shape.title ?? suggested.title}
                        onChange={({ target }) =>
                          onShape(had => ({ ...had, title: target.value as 'heading' | 'file' }))
                        }
                      >
                        <option value="heading">{t('bring.fromHeading')}</option>
                        <option value="file">{t('bring.fromFile')}</option>
                      </Select>
                    ) : (
                      <From field={field} />
                    )}
                  </p>
                </>
              )}
              {!field.title && (
                <Button
                  variant={field.isOut ? 'outline' : 'ghost'}
                  size="sm"
                  aria-label={t(field.isOut ? 'bring.backNamed' : 'bring.leaveNamed', { name: field.name })}
                  onClick={() => change(field.key, { leave: !field.isOut })}
                >
                  {t(field.isOut ? 'bring.back' : 'bring.leave')}
                </Button>
              )}
            </li>
          ))}
        </ul>

        {suggested.folders.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="font-medium">{t('bring.folders')}</h3>
            <ul {...panel('list')}>
              {suggested.folders.map(folder => {
                const isLeft = shape.leave?.includes(folder) ?? false
                return (
                  <li key={folder} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-all">
                      {isLeft ? t('bring.folderLeft', { name: folder }) : folder}
                    </span>
                    <Button
                      variant={isLeft ? 'outline' : 'ghost'}
                      size="sm"
                      aria-label={t(isLeft ? 'bring.backNamed' : 'bring.leaveNamed', { name: folder })}
                      onClick={() =>
                        onShape(had => {
                          const others = had.leave?.filter(each => each !== folder) ?? []
                          return { ...had, leave: isLeft ? others : [...others, folder] }
                        })
                      }
                    >
                      {t(isLeft ? 'bring.back' : 'bring.leave')}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {suggested.stays.length > 0 && (
          <p className="text-muted-foreground break-words">
            {t('bring.nested', { count: suggested.stays.length, names: formatList(suggested.stays) })}
          </p>
        )}

        <SwitchRow
          label={t('bring.private')}
          hint={t(suggested.private ? 'bring.privatePersonal' : 'bring.privateHint')}
          checked={shape.private ?? suggested.private}
          onChange={on => onShape(had => ({ ...had, private: on }))}
        />
      </div>
    </Section>
  )
}

/**
 * A name that is taken once someone leaves it or presses Enter. An empty one goes back to what it was. Until then it is
 * marked, so that the keys that bring everything in only take the name first. See the bar.
 */
function Text({
  value,
  onChange,
  ...more
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  'aria-label'?: string
}) {
  const [typed, setTyped] = useState({ of: value, text: value })
  if (typed.of !== value) setTyped({ of: value, text: value })
  const take = () => {
    const next = typed.text.trim()
    if (!next) setTyped({ of: value, text: value })
    else if (next !== value) onChange(next)
  }
  return (
    <Input
      {...more}
      maxLength={100}
      value={typed.text}
      data-typed={typed.text !== value || undefined}
      onChange={({ target }) => setTyped({ of: value, text: target.value })}
      onBlur={take}
      onKeyDown={event => event.key === 'Enter' && !event.nativeEvent.isComposing && take()}
    />
  )
}

function Name({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1 sm:max-w-52">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Text id={id} value={value} onChange={onChange} />
    </div>
  )
}

function FieldName({ field, onChange }: { field: Found; onChange: (name: string) => void }) {
  const { t } = useTranslation()
  return (
    <span className="min-w-0 flex-1 basis-36">
      <Text aria-label={t('bring.nameOf', { name: field.name })} value={field.name} onChange={onChange} />
    </span>
  )
}

function FieldKind({ field, onChange }: { field: Found; onChange: (kind: Kind) => void }) {
  const { t } = useTranslation()
  // Each entry is named by text.
  if (field.title) return <span className="flex-1 basis-36 px-1">{t('kinds.text')}</span>
  const offered: Kind[] =
    'text' in field.from
      ? ['rich_text', 'long_text']
      : [...readable, ...(field.options ? (['choice', 'choices'] as const) : [])]
  return (
    <span className="min-w-0 flex-1 basis-36">
      <Select
        aria-label={t('bring.kindOf', { name: field.name })}
        value={field.kind}
        onChange={({ target }) => onChange(target.value as Kind)}
      >
        {[...new Set([...offered, field.kind])].map(each => (
          <option key={each} value={each}>
            {t(`kinds.${each}`)}
          </option>
        ))}
      </Select>
    </span>
  )
}

/** Where each entry's value comes from, as a fact. */
function From({ field }: { field: Found }) {
  const { t } = useTranslation()
  const { from, files } = field
  if ('top' in from) return t('bring.fromTop', { name: from.top, count: files })
  if ('heading' in from) return t('bring.fromHeading')
  if ('file' in from) return t('bring.fromFile')
  if ('day' in from) return t('bring.fromDay')
  if ('folder' in from) {
    const { options = [] } = field
    if (!options.length) return t('bring.fromFolderBare')
    const names = options.slice(0, named)
    if (options.length > named) names.push(t('bring.more_names', { count: options.length - named }))
    return t('bring.fromFolder', { names: formatList(names) })
  }
  return t('bring.fromText')
}

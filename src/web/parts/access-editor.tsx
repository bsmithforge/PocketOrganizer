// Chooses what someone may do: a role to start from, then anything different for this person.

import { LockIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type Access,
  atLeast,
  can,
  covers,
  type Level,
  levelOn,
  levels,
  permissions,
  roles,
  startingAccess,
} from '../../shared/access.ts'
import type { EntryType } from '../../shared/types.ts'
import { Button } from './button.tsx'
import { Field, FieldContent, FieldDescription, FieldLabel } from './field.tsx'
import { panel } from './panel.tsx'
import { RadioGroup, RadioGroupItem } from './radio-group.tsx'
import { Select } from './select.tsx'
import { Switch } from './switch.tsx'
import { TypeIcon } from './type-icon.tsx'

/** What differs from the role this access started from. */
const differences = ({ role, usual, permissions: own, types }: Access) => ({
  usual: usual !== startingAccess[role].usual,
  permissions: permissions.filter(each => own.includes(each) !== startingAccess[role].permissions.includes(each)),
  types: Object.keys(types),
})

const isChanged = (access: Access) => {
  const { usual, permissions, types } = differences(access)
  return usual || permissions.length + types.length > 0
}

/** The role in words, and whether anything was changed for this person. */
export function RoleName({ access }: { access: Access }) {
  const { t } = useTranslation()
  const role = t(`roles.${access.role}`)
  return isChanged(access) ? t('access.roleChanged', { role }) : role
}

/** Lowers the level on single types to that of whoever is choosing, since they can't give more. */
export function within(mine: Access, access: Access, types: EntryType[]): Access {
  const less = types.filter(each => !atLeast(levelOn(mine, each), levelOn(access, each)))
  return {
    ...access,
    types: { ...access.types, ...Object.fromEntries(less.map(each => [each.id, levelOn(mine, each)])) },
  }
}

/** One level for one type, or whatever is usual for this person. */
export function LevelSelect({
  mine,
  access,
  type,
  onChange,
  ...props
}: {
  mine: Access
  access: Access
  type: EntryType
  onChange: (access: Access) => void
} & Omit<React.ComponentProps<typeof Select>, 'onChange'>) {
  const { t } = useTranslation()
  const { [type.id]: own, ...others } = access.types
  const usual = type.private ? 'none' : access.usual
  const tooMuch = (level: Level) => !atLeast(levelOn(mine, type), level)
  return (
    <Select
      {...props}
      value={own ?? 'usual'}
      onChange={({ target }) =>
        onChange({
          ...access,
          types: target.value === 'usual' ? others : { ...others, [type.id]: target.value as Level },
        })
      }
    >
      {/* Without a choice, nobody sees a private type, so there it is the same as "None". */}
      <option value="usual" disabled={tooMuch(usual)}>
        {type.private ? t('levels.none') : t('access.asUsual', { level: t(`levels.${usual}`) })}
      </option>
      {levels
        .filter(each => !type.private || each !== 'none' || own === 'none')
        .map(each => (
          <option key={each} value={each} disabled={tooMuch(each)}>
            {t(`levels.${each}`)}
          </option>
        ))}
    </Select>
  )
}

export function AccessEditor({
  mine,
  types,
  value,
  onChange,
  disabled = false,
}: {
  /** The access of whoever is choosing. They can't give more. */
  mine: Access
  types: EntryType[]
  value: Access
  onChange: (access: Access) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const isOwner = value.role === 'owner'
  const different = differences(value)
  const changedMark = <span className="text-xs font-normal text-muted-foreground">{t('access.changed')}</span>
  const change = (access: Access) => onChange(within(mine, access, types))
  const tooMuch = (access: Access) => !covers(mine, within(mine, access, types), types)
  const start = startingAccess[value.role]

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={`${id}-role`} className="flex flex-col gap-2">
        <h3 id={`${id}-role`} className="text-sm font-medium">
          {t('access.role')}
        </h3>
        <RadioGroup
          aria-labelledby={`${id}-role`}
          className="sm:grid-cols-2"
          value={value.role}
          onValueChange={role => change({ ...startingAccess[role], types: value.types })}
          disabled={disabled}
        >
          {roles.map(role => {
            const off = tooMuch({ ...startingAccess[role], types: value.types })
            return (
              <FieldLabel key={role} htmlFor={`${id}-${role}`}>
                <Field orientation="horizontal" data-disabled={disabled || off}>
                  <FieldContent>
                    {t(`roles.${role}`)}
                    <FieldDescription>{t(`roles.${role}Hint`)}</FieldDescription>
                  </FieldContent>
                  <RadioGroupItem id={`${id}-${role}`} value={role} disabled={off} />
                </Field>
              </FieldLabel>
            )
          })}
        </RadioGroup>
      </section>

      {isOwner ? (
        <p className="text-sm text-muted-foreground">{t('access.ownerHasAll')}</p>
      ) : (
        <>
          <section aria-labelledby={`${id}-usual`} className="flex flex-col gap-2">
            <h3 id={`${id}-usual`} className="flex items-baseline gap-2 text-sm font-medium">
              {t('access.usual')}
              {different.usual && changedMark}
            </h3>
            <RadioGroup
              aria-labelledby={`${id}-usual`}
              className="sm:grid-cols-3"
              value={value.usual}
              onValueChange={usual => change({ ...value, usual })}
              disabled={disabled}
            >
              {levels.map(usual => {
                const off = tooMuch({ ...value, usual, permissions: [] })
                return (
                  <FieldLabel key={usual} htmlFor={`${id}-${usual}`}>
                    <Field orientation="horizontal" data-disabled={disabled || off}>
                      <FieldContent>
                        {t(`levels.${usual}`)}
                        <FieldDescription>{t(`levels.${usual}Hint`)}</FieldDescription>
                      </FieldContent>
                      <RadioGroupItem id={`${id}-${usual}`} value={usual} disabled={off} />
                    </Field>
                  </FieldLabel>
                )
              })}
            </RadioGroup>
          </section>

          {types.length > 0 && (
            <section aria-labelledby={`${id}-types`} className="flex flex-col gap-2">
              <h3 id={`${id}-types`} className="text-sm font-medium">
                {t('access.types')}
              </h3>
              <ul {...panel('list', 'rounded-lg')}>
                {types.map(type => (
                  <li key={type.id} className="flex items-center gap-2.5 px-2.5 py-1.5">
                    <TypeIcon icon={type.icon} color={type.color} />
                    <label htmlFor={`${id}-${type.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
                      <span className="truncate">{type.plural}</span>
                      {type.private && <LockIcon aria-label={t('type.private')} className="size-3.5 shrink-0" />}
                      {different.types.includes(type.id) && changedMark}
                    </label>
                    <LevelSelect
                      id={`${id}-${type.id}`}
                      className="w-36 shrink-0"
                      mine={mine}
                      access={value}
                      type={type}
                      onChange={onChange}
                      disabled={disabled}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby={`${id}-also`} className="flex flex-col gap-3">
            <h3 id={`${id}-also`} className="text-sm font-medium">
              {t('access.also')}
            </h3>
            {/* Sending is only there once a type uses it. */}
            {permissions
              .filter(each => each !== 'send' || types.some(type => type.sending))
              .map(each => {
                const on = value.permissions.includes(each)
                const off = !can(mine, each)
                return (
                  <Field key={each} orientation="horizontal" data-disabled={disabled || off}>
                    <FieldContent>
                      <FieldLabel htmlFor={`${id}-may-${each}`} className="items-baseline">
                        {t(`permissions.${each}`)}
                        {different.permissions.includes(each) && changedMark}
                      </FieldLabel>
                      <FieldDescription id={`${id}-may-${each}-hint`}>{t(`permissions.${each}Hint`)}</FieldDescription>
                    </FieldContent>
                    <Switch
                      // Not only the name of the permission: one of them is also the name of a heading above.
                      id={`${id}-may-${each}`}
                      aria-describedby={`${id}-may-${each}-hint`}
                      checked={on}
                      disabled={disabled || off}
                      onCheckedChange={checked =>
                        onChange({
                          ...value,
                          permissions: permissions.filter(one =>
                            one === each ? checked : value.permissions.includes(one),
                          ),
                        })
                      }
                    />
                  </Field>
                )
              })}
          </section>
        </>
      )}

      {isChanged(value) && !disabled && !tooMuch(start) && (
        <Button variant="outline" className="self-start" onClick={() => change(start)}>
          {t('access.startAgain', { role: t(`roles.${value.role}`) })}
        </Button>
      )}
    </div>
  )
}

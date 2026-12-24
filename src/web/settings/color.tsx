// Choosing the one color that all others follow from.

import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { CheckIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { ColorName } from '../../shared/looks.ts'

const own = '#02657c'
const suggested: [ColorName, string][] = [
  ['teal', '#00736d'],
  ['green', '#277539'],
  ['yellow', '#7d5e00'],
  ['orange', '#9b4805'],
  ['red', '#a83634'],
  ['pink', '#a13567'],
  ['purple', '#7b46a4'],
  ['indigo', '#4d57b7'],
  ['blue', '#0068a7'],
  ['gray', '#5f6469'],
]

export function ColorPicker({ color, onChange }: { color: string | null; onChange: (color: string | null) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const swatch = (value: string, label: string, shown: string) => (
    <Radio.Root
      key={label}
      value={value}
      aria-label={label}
      title={label}
      style={{ backgroundColor: shown }}
      data-slot="swatch"
      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Radio.Indicator>
        <CheckIcon className="size-4" />
      </Radio.Indicator>
    </Radio.Root>
  )
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="text-sm font-medium">
        {t('settings.color')}
      </span>
      <RadioGroup
        aria-labelledby={id}
        aria-describedby={`${id}-hint`}
        className="flex flex-wrap gap-2"
        value={color ?? ''}
        onValueChange={value => onChange(value || null)}
      >
        {swatch('', t('settings.ownColor'), own)}
        {suggested.map(([name, value]) => swatch(value, t(`colors.${name}`), value))}
      </RadioGroup>
      <label className="flex items-center gap-2 self-start text-sm">
        <input
          type="color"
          value={color ?? own}
          onChange={({ target }) => onChange(target.value)}
          className="h-8 w-12 cursor-pointer rounded-lg border border-input bg-card p-1 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {t('settings.otherColor')}
      </label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t('settings.colorHint')}
      </p>
    </div>
  )
}

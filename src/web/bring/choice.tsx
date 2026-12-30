// One answer of a few, each as a whole row to press, with a short line under it saying what it means.

import { useId } from 'react'
import { panel } from '../parts/panel.tsx'
import { RadioGroup, RadioGroupItem } from '../parts/radio-group.tsx'

export function Choice<Value extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string
  value: Value
  options: { value: Value; label: string; hint: string }[]
  onChange: (value: Value) => void
  className?: string
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <h3 id={id} className="font-medium break-words">
        {label}
      </h3>
      <RadioGroup<Value> aria-labelledby={id} value={value} onValueChange={onChange} className={className ?? ''}>
        {options.map(each => (
          // biome-ignore lint/a11y/noLabelWithoutControl: the radio button is inside
          <label
            key={each.value}
            {...panel('row', 'flex cursor-pointer items-start gap-3 has-data-checked:border-primary')}
          >
            <RadioGroupItem<Value> value={each.value} aria-labelledby={`${id}-${each.value}`} className="mt-0.5" />
            <span className="flex min-w-0 flex-col">
              <span id={`${id}-${each.value}`} className="font-medium">
                {each.label}
              </span>
              <span className="text-muted-foreground">{each.hint}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

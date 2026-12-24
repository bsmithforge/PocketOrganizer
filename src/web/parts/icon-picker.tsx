// Chooses an icon and a color for a type.

import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { CheckIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { colors, icons, isIcon } from '../../shared/looks.ts'
import { Button } from './button.tsx'
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './dialog.tsx'
import { Field, FieldDescription, FieldLabel } from './field.tsx'
import { Input } from './input.tsx'
import { TypeIcon } from './type-icon.tsx'

const ring = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function IconPicker({
  icon,
  color,
  onChange,
}: {
  icon: string
  color: string
  onChange: (look: { icon: string; color: string }) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [typed, setTyped] = useState((icons as readonly string[]).includes(icon) ? '' : icon)
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" className="size-auto rounded-xl p-1" aria-label={t('looks.choose')}>
            <TypeIcon icon={icon} color={color} className="size-11 rounded-lg text-2xl" />
          </Button>
        }
      />
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-5 overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('looks.choose')}</DialogTitle>
        </DialogHeader>
        <section className="flex flex-col gap-2">
          <h3 id={`${id}-color`} className="font-medium">
            {t('looks.color')}
          </h3>
          <RadioGroup
            aria-labelledby={`${id}-color`}
            className="flex flex-wrap gap-2"
            value={color}
            onValueChange={color => onChange({ icon, color })}
          >
            {colors.map(each => (
              <Radio.Root
                key={each}
                value={each}
                aria-label={t(`colors.${each}`)}
                data-tone={each}
                data-slot="swatch"
                className={`flex size-7 cursor-pointer items-center justify-center rounded-full bg-(--tone) text-(--tone-soft) ${ring}`}
              >
                <Radio.Indicator>
                  <CheckIcon className="size-4" />
                </Radio.Indicator>
              </Radio.Root>
            ))}
          </RadioGroup>
        </section>
        <section className="flex flex-col gap-2">
          <h3 id={`${id}-icon`} className="font-medium">
            {t('looks.icon')}
          </h3>
          <RadioGroup
            aria-labelledby={`${id}-icon`}
            className="grid grid-cols-8 gap-1"
            value={icon}
            onValueChange={icon => {
              setTyped('')
              onChange({ icon, color })
            }}
          >
            {icons.map(each => (
              <Radio.Root
                key={each}
                value={each}
                aria-label={t(`icons.${each}`)}
                className={`flex aspect-square cursor-pointer items-center justify-center rounded-lg hover:bg-muted data-checked:bg-muted ${ring}`}
              >
                <TypeIcon icon={each} color={each === icon ? color : 'gray'} className="size-8 bg-transparent" />
              </Radio.Root>
            ))}
          </RadioGroup>
        </section>
        <Field>
          <FieldLabel htmlFor={`${id}-emoji`}>{t('looks.emoji')}</FieldLabel>
          <Input
            id={`${id}-emoji`}
            className="w-20"
            value={typed}
            aria-describedby={`${id}-emoji-hint`}
            onChange={({ target }) => {
              // Typing another replaces the one before.
              const last = [...new Intl.Segmenter().segment(target.value.trim())].at(-1)?.segment ?? ''
              setTyped(last)
              if (isIcon(last)) onChange({ icon: last, color })
            }}
          />
          <FieldDescription id={`${id}-emoji-hint`}>{t('looks.emojiHint')}</FieldDescription>
        </Field>
        <DialogClose render={<Button className="justify-self-start" />}>{t('done')}</DialogClose>
      </DialogContent>
    </Dialog>
  )
}

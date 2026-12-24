// Shows a type as its entries will be. Once it is saved, that is a new entry, which saves nothing until it has a
// name. Before, it is the fields as the lines of an entry, to try out.

import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { startValue } from '../../shared/fields/start.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { change, current, draftFrom } from '../entry/draft.ts'
import type { FormState, Newest } from '../entry/fields.tsx'
import { Line } from '../entry/line.tsx'
import { mainText, Texts } from '../entry/texts.tsx'
import { MayUpload } from '../files/upload.ts'
import { asButton, Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { useMe } from '../screens/shell.tsx'
import { inSentence } from '../text/format.ts'

export function Preview({ fields, saved }: { fields: Field[]; saved: EntryType | undefined }) {
  const { t } = useTranslation()
  if (saved)
    return (
      <Link to="/entries/$id" params={{ id: 'new' }} search={{ type: saved.key }} {...asButton({ variant: 'outline' })}>
        {t('type.tryNew', { name: inSentence(saved.name, saved.language) })}
      </Link>
    )
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>{t('type.try')}</DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('type.tryTitle')}</DialogTitle>
          <DialogDescription>{t('type.tryHint')}</DialogDescription>
        </DialogHeader>
        <MayUpload value={false}>
          <Form fields={fields} />
        </MayUpload>
      </DialogContent>
    </Dialog>
  )
}

function Form({ fields: given }: { fields: Field[] }) {
  const { t } = useTranslation()
  const { timeZone, person } = useMe()
  // Blank options are left out when saving, and so is a name that is still missing.
  const fields = given.map(field => ({
    ...field,
    name: field.name || t('field.unnamed'),
    ...(field.options ? { options: field.options.filter(each => each.name.trim()) } : {}),
  }))
  const [draft, setDraft] = useState(() =>
    draftFrom(Object.fromEntries(fields.map(each => [each.id, startValue(each, timeZone)]))),
  )
  const [linked, setLinked] = useState<Linked[]>([])
  const [added, setAdded] = useState<Record<string, Newest>>({})
  const [open, setOpen] = useState<string>()
  const form: FormState = {
    draft,
    onChange: (part, value) => setDraft(draft => change(draft, part, value)),
    onHold: (part, read) => setDraft(draft => change(draft, part, read())),
    onDecide: () => {},
    linked,
    onPicked: each => setLinked(all => [...all, each]),
    self: undefined,
    newest: id => added[id] ?? { value: draft.base[id] },
    onAdd: async ({ field = '', value, at = new Date().toISOString() }) =>
      setAdded(all => ({
        ...all,
        [field]: { value, last: { at, by: person, count: (all[field]?.last?.count ?? 0) + 1 } },
      })),
  }
  const isText = (field: Field) => field.kind === 'long_text' || field.kind === 'rich_text'
  const main = mainText(fields)
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {fields
          .filter(each => !each.hidden && !isText(each))
          .map(field => (
            <Line
              key={field.id}
              field={field}
              value={current(draft, field.id)}
              onValue={value => form.onChange(field.id, value)}
              open={open === field.id}
              onOpen={is => setOpen(is ? field.id : undefined)}
              linked={linked}
              onPicked={form.onPicked}
              self={undefined}
              running={
                field.running
                  ? {
                      newest: form.newest(field.id),
                      onAdd: (said, once) => form.onAdd({ ...said, field: field.id }, once),
                    }
                  : undefined
              }
            />
          ))}
      </div>
      <Texts
        fields={fields.filter(each => !each.hidden && isText(each) && each.id !== main?.id)}
        main={main}
        form={form}
        canWrite
        shown={fields.map(each => each.id)}
      />
    </div>
  )
}

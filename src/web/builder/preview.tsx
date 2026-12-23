// Shows a type as its entries will be. Once it is saved, that is a new entry, which saves nothing until it has a
// name. Before, it is the fields as a form, to try out.

import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import type { EntryType, Field } from '../../shared/types.ts'
import { change, draftFrom } from '../entry/draft.ts'
import { EntryField } from '../entry/fields.tsx'
import { MayUpload } from '../files/upload.ts'
import type { Newest } from '../log/running.tsx'
import { asButton, Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { useMe } from '../screens/shell.tsx'

export function Preview({ fields, saved }: { fields: Field[]; saved: EntryType | undefined }) {
  const { t } = useTranslation()
  if (saved)
    return (
      <Link to="/entries/$id" params={{ id: 'new' }} search={{ type: saved.key }} {...asButton({ variant: 'outline' })}>
        {t('type.try')}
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

function Form({ fields }: { fields: Field[] }) {
  const { t } = useTranslation()
  const { person } = useMe()
  const [draft, setDraft] = useState(() => draftFrom(Object.fromEntries(fields.map(each => [each.id, undefined]))))
  const [linked, setLinked] = useState<Linked[]>([])
  const [added, setAdded] = useState<Record<string, Newest>>({})
  return (
    <div className="flex flex-col gap-5">
      {fields.map(field => (
        <EntryField
          key={field.id}
          // Blank options are left out when saving, and so is a name that is still missing.
          field={{
            ...field,
            name: field.name || t('field.unnamed'),
            ...(field.options ? { options: field.options.filter(each => each.name.trim()) } : {}),
          }}
          form={{
            draft,
            onChange: (part, value) => setDraft(draft => change(draft, part, value)),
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
          }}
        />
      ))}
    </div>
  )
}

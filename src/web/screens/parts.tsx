// Every part of the interface on one page, for checking its look. Only exists while developing.
// The words here are examples, so they aren't translated.

import { PlusIcon, Trash2Icon } from 'lucide-react'
import { CardPicture, CardRow, CardTile, type Shown } from '../card/card.tsx'
import { Button } from '../parts/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../parts/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../parts/dropdown-menu.tsx'
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '../parts/field.tsx'
import { Input } from '../parts/input.tsx'
import { Mark } from '../parts/mark.tsx'
import { panel } from '../parts/panel.tsx'
import { Switch } from '../parts/switch.tsx'
import { ThemeMenu } from '../parts/theme-menu.tsx'

const cards: Shown[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    type: { icon: 'music', color: 'blue' },
    title: 'Harbour lights',
    line: 'Demo · 3:40',
    next: 'Tempo is needed',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    type: { icon: '🐐', color: 'green' },
    title: 'Juniper, the goat who came on the last ferry of the year',
    line: 'Goat · 13.1 kg · limps on her front left leg',
    next: 'Birthday in 9 days, on 28 Dec',
  },
  { id: '00000000-0000-4000-8000-000000000003', type: { icon: 'user', color: 'orange' }, title: 'Ada', line: '' },
]

const brands = ['oklch(0.47 0.085 220)', '#b3261e', '#e9a23b', '#2f6b2f', '#6b4fa0', '#222222']

export default function Parts() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <header className="flex items-center gap-3">
        <Mark className="size-9" />
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">Parts</h1>
        {brands.map(brand => (
          <button
            key={brand}
            type="button"
            aria-label={`Use ${brand} as the brand color`}
            className="size-6 rounded-full"
            style={{ background: brand }}
            onClick={() => document.documentElement.style.setProperty('--brand', brand)}
          />
        ))}
        <ThemeMenu />
      </header>

      <section className="flex flex-wrap items-center gap-2">
        <Button>
          <PlusIcon data-icon="inline-start" />
          New song
        </Button>
        <Button variant="outline">Outline</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">
          <Trash2Icon data-icon="inline-start" />
          Delete
        </Button>
        <Button variant="link">Link</Button>
        <Button disabled>Disabled</Button>
      </section>

      <div className="grid items-start gap-6 sm:grid-cols-2">
        <div {...panel('box', 'flex flex-col gap-4')}>
          <h2 className="font-medium">A box</h2>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="title">Title</FieldLabel>
              <Input id="title" defaultValue="Harbour lights" />
              <FieldDescription>Everything needs one. The rest can wait.</FieldDescription>
            </Field>
            <Field data-invalid>
              <FieldLabel htmlFor="tempo">Tempo</FieldLabel>
              <Input id="tempo" defaultValue="fast" aria-invalid aria-describedby="tempo-error" />
              <FieldError id="tempo-error">Tempo must be a number, such as 120.</FieldError>
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="finished">Finished</FieldLabel>
                <FieldDescription>Ready to record</FieldDescription>
              </FieldContent>
              <Switch id="finished" defaultChecked />
            </Field>
          </FieldGroup>
          <div className="flex justify-end gap-2">
            <Button variant="ghost">Cancel</Button>
            <Button>Save</Button>
          </div>
        </div>

        <div className="flex flex-col items-start gap-3">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Open a dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete Harbour lights?</DialogTitle>
                <DialogDescription>It goes to the trash for 30 days, and can be restored from there.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
                <Button variant="destructive">Delete</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Open a menu</DropdownMenuTrigger>
            <DropdownMenuContent className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Harbour lights</DropdownMenuLabel>
                <DropdownMenuItem>Rename</DropdownMenuItem>
                <DropdownMenuItem>Copy link</DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ul {...panel('list', 'w-full')}>
            <li className="px-4 py-3">A list</li>
            <li className="px-4 py-3">With lines between</li>
          </ul>
          <a href="/parts" {...panel('tile', 'w-full')}>
            A tile leads somewhere
          </a>
          <div {...panel('row', 'w-full')}>A row in a form</div>
          <div {...panel('empty', 'w-full')}>Nothing here yet</div>
        </div>
      </div>
      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Cards: a row, tiles and the face's picture</h2>
        <ul {...panel('list')}>
          {cards.map(card => (
            <li key={card.id} data-slot="line" className="flex px-4 py-2">
              <CardRow {...card} />
            </li>
          ))}
        </ul>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,156px),1fr))] gap-2.5 max-sm:grid-cols-2 max-sm:gap-2">
          {cards.map(card => (
            <li key={card.id}>
              <CardTile {...card} />
            </li>
          ))}
        </ul>
        <CardPicture {...cards[1]!} size="face" />
      </section>
      <div {...panel('bar')}>
        <Button>A bar at the bottom</Button>
      </div>
    </main>
  )
}

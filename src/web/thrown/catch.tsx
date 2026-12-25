// Throwing things at an entry: a picture, a file or a web address dropped or pasted on its page goes where it fits.
// When more than one field fits, it asks which. When none does, it gets a field of this entry's own. Either way the
// notice says where it went, with Undo, once it is there: a file shows how far it got until then. One Markdown file
// dropped by itself is the entry as a file, and shows what it would change instead.

import { Popover } from '@base-ui/react/popover'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { mostExtra } from '../../shared/entries.ts'
import { shownAs } from '../../shared/files.ts'
import type { EntryType } from '../../shared/types.ts'
import { current, type ExtraPart, extrasOf, newId } from '../entry/draft.ts'
import type { FormState } from '../entry/fields.tsx'
import { isMarkdown } from '../entry/from-file.tsx'
import { UploadList } from '../files/field.tsx'
import { filesFrom, useMayUpload, useUploads } from '../files/upload.ts'
import { notify } from '../parts/notice.tsx'
import { addressIn, type Place, placesFor } from './places.ts'

type Thrown = { files: File[] } | { url: string }

/** Files on their way to one place. */
interface Throw {
  place: Place
  /** A field of the entry's own, which is made once the first file arrives. */
  own?: ExtraPart
  waiting: Set<number>
  arrived: string[]
}

/** Where it was dropped, to ask there. A paste asks beside the name. */
type At = { x: number; y: number } | undefined

const listOf = (value: unknown) => (Array.isArray(value) ? (value as string[]) : [])

/** What has a drop or paste of its own, such as a field being written in. */
const takesItself = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest('input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]'))

/** Whether what is dragged is one Markdown file, as far as a browser says before it is dropped. */
const isOneMarkdown = (data: DataTransfer | null) => {
  const files = [...(data?.items ?? [])].filter(each => each.kind === 'file')
  return files.length === 1 && /markdown/.test(files[0]!.type)
}

export function Catch({
  type,
  form,
  onFile,
}: {
  type: EntryType
  form: FormState
  /** Shows what a Markdown file would change. */
  onFile?: ((file: File) => void) | undefined
}) {
  const { t } = useTranslation()
  const mayUpload = useMayUpload()
  const [isOver, setOver] = useState<'thrown' | 'file'>()
  const fileTo = useRef(onFile)
  const takesFiles = onFile !== undefined
  const [asking, setAsking] = useState<{ thrown: Thrown; places: Place[]; at: At }>()
  const latest = useRef(form)
  // What changed since this was last drawn, because several files can arrive before that.
  const now = useRef<Record<string, unknown>>({})
  useLayoutEffect(() => {
    latest.current = form
    now.current = {}
    fileTo.current = onFile
  })
  const valueIn = (part: string) => (part in now.current ? now.current[part] : current(latest.current.draft, part))
  const set = (part: string, value: unknown) => {
    now.current[part] = value
    latest.current.onChange(part, value)
  }
  /** Changes the value of a field, also of one of the entry's own, where the value is inside. */
  const change = (part: string, to: (value: unknown) => unknown) => {
    const was = valueIn(part)
    if (!part.startsWith('extra.')) set(part, to(was))
    else if (was) set(part, { ...(was as ExtraPart), value: to((was as ExtraPart).value) })
  }
  const save = () => latest.current.onSave?.()

  const throws = useRef(new Map<number, Throw>())
  /** Once nothing is on its way any more. A file that couldn't be added waits until it is tried again or let go. */
  const settle = (thrown: Throw) => {
    if (thrown.waiting.size || !thrown.arrived.length) return
    const { part, name } = thrown.place
    notify({
      text: t('thrown.filesTo', { count: thrown.arrived.length, name }),
      undo: async () => {
        if (thrown.own) set(part, undefined)
        else change(part, value => listOf(value).filter(id => !thrown.arrived.includes(id)))
        save()
      },
    })
  }
  const { uploads, add, retry, cancel } = useUploads(({ id }, key) => {
    const thrown = throws.current.get(key)
    throws.current.delete(key)
    if (!thrown) return
    thrown.waiting.delete(key)
    thrown.arrived.push(id)
    const { part, many } = thrown.place
    if (thrown.own && thrown.arrived.length === 1) set(part, { ...thrown.own, value: [id] })
    else change(part, value => (many ? [...listOf(value), id] : [id]))
    save()
    settle(thrown)
  })

  /** A name for a field of the entry's own that no field has yet. */
  const freeName = (name: string) => {
    const taken = [
      ...type.fields.map(each => each.name),
      ...extrasOf(latest.current.draft).map(([, own]) => own?.name ?? ''),
    ].map(each => each.toLocaleLowerCase())
    let number = 1
    while (taken.includes((number > 1 ? `${name} ${number}` : name).toLocaleLowerCase())) number++
    return number > 1 ? `${name} ${number}` : name
  }

  const putFiles = (files: File[], place: Place | undefined) => {
    const pictures = files.every(each => shownAs(each.type) === 'picture')
    const own: ExtraPart | undefined = place
      ? undefined
      : { name: freeName(t(pictures ? 'thrown.picture' : 'thrown.files', { count: files.length })), kind: 'file' }
    const where = place ?? { part: `extra.${newId()}`, name: own!.name, many: true }
    const sent = where.many ? files : files.slice(0, 1)
    const thrown: Throw = { place: where, ...(own ? { own } : {}), waiting: new Set(add(sent)), arrived: [] }
    for (const key of thrown.waiting) throws.current.set(key, thrown)
  }

  const putAddress = (url: string, place: Place | undefined) => {
    const part = place?.part ?? `extra.${newId()}`
    const name = place?.name ?? freeName(t('thrown.address'))
    const was = valueIn(part)
    if (place) change(part, () => url)
    else set(part, { name, kind: 'url', value: url })
    save()
    notify({
      text: t('thrown.addressTo', { name }),
      undo: async () => {
        set(part, was)
        save()
      },
    })
  }

  const put = (thrown: Thrown, place: Place | undefined) => {
    if (!place && extrasOf(latest.current.draft).length >= mostExtra) return notify({ text: t('thrown.noRoom') })
    if ('url' in thrown) putAddress(thrown.url, place)
    else putFiles(thrown.files, place)
  }

  const take = (thrown: Thrown, at: At) => {
    const places = placesFor(
      'url' in thrown ? 'url' : 'file',
      'url' in thrown ? 1 : thrown.files.length,
      type.fields,
      extrasOf(latest.current.draft),
      valueIn,
    )
    if (places.length > 1) setAsking({ thrown, places, at })
    else put(thrown, places[0])
  }
  const taking = useRef(take)
  useLayoutEffect(() => {
    taking.current = take
  })

  useEffect(() => {
    // Something dragged from this page, such as a link, isn't thrown at it.
    let fromHere = false
    let left: number | undefined
    const carries = (data: DataTransfer | null) =>
      !fromHere &&
      Boolean(
        data && (((mayUpload || takesFiles) && data.types.includes('Files')) || data.types.includes('text/uri-list')),
      )
    const over = (event: DragEvent) => {
      if (event.defaultPrevented || takesItself(event.target) || !carries(event.dataTransfer)) return
      event.preventDefault()
      setOver(takesFiles && isOneMarkdown(event.dataTransfer) ? 'file' : 'thrown')
      // Dragging over goes on all the time, so a moment without it means that it left.
      clearTimeout(left)
      left = window.setTimeout(() => setOver(undefined), 200)
    }
    const drop = (event: DragEvent) => {
      setOver(undefined)
      if (event.defaultPrevented || takesItself(event.target) || !carries(event.dataTransfer)) return
      event.preventDefault()
      const all = filesFrom(event.dataTransfer)
      if (fileTo.current && all.length === 1 && isMarkdown(all[0]!)) return fileTo.current(all[0]!)
      const files = mayUpload ? all : []
      const address = (event.dataTransfer?.getData('text/uri-list') ?? '').split(/\r?\n/).find(each => !/^#/.test(each))
      const url = addressIn(address ?? '')
      const at = { x: event.clientX, y: event.clientY }
      if (files.length) taking.current({ files }, at)
      else if (url) taking.current({ url }, at)
    }
    const paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || takesItself(event.target)) return
      const files = mayUpload ? filesFrom(event.clipboardData) : []
      const url = addressIn(event.clipboardData?.getData('text/plain') ?? '')
      if (!files.length && !url) return
      event.preventDefault()
      taking.current(files.length ? { files } : { url: url! }, undefined)
    }
    const start = () => {
      fromHere = true
    }
    const end = () => {
      fromHere = false
    }
    const listening = [
      ['dragstart', start],
      ['dragend', end],
      ['dragover', over],
      ['drop', drop],
      ['paste', paste],
    ] as const
    for (const [name, listener] of listening) document.addEventListener(name, listener as EventListener)
    return () => {
      clearTimeout(left)
      for (const [name, listener] of listening) document.removeEventListener(name, listener as EventListener)
    }
  }, [mayUpload, takesFiles])

  const at = asking?.at
  return (
    <>
      {isOver &&
        createPortal(
          <div
            data-slot="drop-area"
            className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-ring bg-background/60"
          >
            {isOver === 'file' ? (
              <p className="flex flex-col items-center gap-1 rounded-2xl bg-card px-5 py-3 text-center text-sm shadow-md">
                <span className="font-medium">{t('fromFile.drop')}</span>
                <span className="text-muted-foreground">{t('fromFile.dropHint')}</span>
              </p>
            ) : (
              <p className="rounded-full bg-card px-4 py-2 text-sm font-medium shadow-md">{t('thrown.drop')}</p>
            )}
          </div>,
          document.body,
        )}
      <UploadList
        uploads={uploads}
        onRetry={retry}
        onCancel={key => {
          const thrown = throws.current.get(key)
          throws.current.delete(key)
          cancel(key)
          if (!thrown) return
          thrown.waiting.delete(key)
          settle(thrown)
        }}
      />
      {asking && (
        <Popover.Root open onOpenChange={open => open || setAsking(undefined)}>
          <Popover.Portal>
            <Popover.Positioner
              anchor={
                at
                  ? { getBoundingClientRect: () => DOMRect.fromRect({ x: at.x, y: at.y, width: 0, height: 0 }) }
                  : document.querySelector('[data-slot=face-name]')
              }
              sideOffset={6}
              align="start"
              className="z-50"
            >
              <Popover.Popup
                data-slot="popover"
                className="flex min-w-48 flex-col rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
              >
                <Popover.Title className="px-2 py-1 text-xs font-medium text-muted-foreground">
                  {t('thrown.where')}
                </Popover.Title>
                {asking.places.map(place => (
                  <button
                    key={place.part}
                    type="button"
                    className="rounded-md px-2 py-1.5 text-start outline-none hover:bg-accent focus-visible:bg-accent focus-visible:text-accent-foreground"
                    onClick={() => {
                      setAsking(undefined)
                      put(asking.thrown, place)
                    }}
                  >
                    {place.name}
                  </button>
                ))}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </>
  )
}

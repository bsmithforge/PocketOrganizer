// The editor for formatted text. It takes and gives Markdown, which nobody who writes ever sees.

import { Editor as Base } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { shownAs } from '../../shared/files.ts'
import { openText, saveText } from '../../shared/text/blocks.ts'
import type { EntryType } from '../../shared/types.ts'
import type { InputAttributes } from '../entry/input.tsx'
import { UploadList } from '../files/field.tsx'
import { useMayUpload, useUploads } from '../files/upload.ts'
import { extensionsFor } from './extensions.ts'
import { forgetPlace, keepPlaces, placeFile } from './files.ts'
import { Handle } from './handle.tsx'
import { LinkBox, LinkInfo } from './link-box.tsx'
import { PictureInfo, Undescribed } from './picture.tsx'
import { type OnKey, Slash } from './slash.tsx'
import { Toolbar } from './toolbar.tsx'

interface Props {
  value: string
  /** After every change. Reading a long text takes a while, so it waits until someone asks for it. */
  onChange: (read: () => string) => void
  attributes: InputAttributes
  linked: Linked[]
  onPicked: (picked: Linked) => void
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
  self: string | undefined
  /** For a short note, with fewer buttons and no blocks to move around. */
  simple?: boolean
  /** Without an edge, and with its buttons only while it is being written in, as the main text of an entry. */
  quiet?: boolean
  placeholder?: string
  /** What was pasted or dropped into the first line of a note while the editor was loading. */
  initialFiles?: File[]
  /** Says when a file is still on its way. */
  onBusy?: ((busy: boolean) => void) | undefined
}

export default function Editor({
  value,
  onChange,
  attributes: { autoFocus = false, ...attributes },
  linked,
  onPicked,
  onCreate,
  self,
  simple = false,
  quiet = false,
  placeholder,
  initialFiles,
  onBusy,
}: Props) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const element = useRef<HTMLDivElement>(null)
  const hint = useId()
  const [pictures, setPictures] = useState(0)
  const [isLinking, setLinking] = useState(false)
  const onKey: OnKey = useRef(undefined)
  const latest = useRef({ onChange, addFiles: (_files: File[], _at?: number) => {} })
  useLayoutEffect(() => {
    latest.current = { onChange, addFiles }
  })

  const [{ editor, text }] = useState(() => {
    const editor = new Base({
      element: null,
      extensions: extensionsFor(t, placeholder ?? t('write.placeholder'), {
        onPictures: setPictures,
        onFiles: (files, at) => latest.current.addFiles(files, at),
      }),
      content: openText(value).doc,
      // Pasted Markdown is read as a whole. Anything else that is pasted only gets links.
      enablePasteRules: ['link'],
    })
    /** The text that the blocks came from, what it said when it was last read, and whether that is still so. */
    const text = { opened: value, read: value, isRead: true, isOpening: false }
    const read = () => {
      if (!text.isRead) Object.assign(text, { read: saveText(text.opened, editor.getJSON()), isRead: true })
      return text.read
    }
    editor.on('update', () => {
      if (text.isOpening) return
      text.isRead = false
      latest.current.onChange(read)
    })
    return { editor, text }
  })

  const mayUpload = useMayUpload()
  const chooser = useRef<HTMLInputElement>(null)
  /** Pictures that were just added, to ask what they show. */
  const [added, setAdded] = useState<string[]>([])
  const { uploads, isBusy, add, retry, cancel } = useUploads((file, key) => {
    placeFile(editor, key, file)
    if (shownAs(file.type) === 'picture') setAdded(all => [...all, file.id])
  })
  // A failed upload still has a place in the note until it is retried or cancelled.
  const waiting = isBusy || uploads.length > 0
  useEffect(() => onBusy?.(waiting), [waiting, onBusy])
  const addFiles = (files: File[], at?: number) => {
    if (!mayUpload) return
    const keys = add(files)
    keepPlaces(
      editor,
      files.map(({ name }, i) => ({ key: keys[i]!, name })),
      at,
    )
  }

  useLayoutEffect(() => {
    editor.mount(element.current!)
    return () => editor.unmount()
  }, [editor])
  useLayoutEffect(() => {
    if (autoFocus) {
      editor.commands.focus('end')
      // A second key can arrive before the next animation frame.
      editor.view.focus()
    }
  }, [editor, autoFocus])
  const first = useRef(initialFiles)
  useLayoutEffect(() => {
    if (!first.current?.length) return
    latest.current.addFiles(first.current)
    first.current = undefined
  }, [])

  // Something else than what was written here: someone else's text, or an empty form after sending it.
  // Before anything else is typed, because otherwise an older text of this same editor would look like that.
  useLayoutEffect(() => {
    if (!text.isRead || value.trim() === text.read.trim()) return
    Object.assign(text, { opened: value, read: value, isOpening: true })
    const { from } = editor.state.selection
    editor
      .chain()
      .setMeta('addToHistory', false)
      .setContent(openText(value).doc, { emitUpdate: false })
      .setTextSelection(from)
      .run()
    text.isOpening = false
  }, [editor, text, value])

  // Where Tab goes when it was asked to leave the text.
  const isLeaving = useRef(false)
  const described = [attributes['aria-describedby'], hint].filter(Boolean).join(' ')
  const now = JSON.stringify({
    ...(attributes['aria-label'] ? {} : { 'aria-labelledby': `${attributes.id}-label` }),
    ...attributes,
    'aria-describedby': described,
  })
  useEffect(() => {
    const onKeyDown = (_: EditorView, event: KeyboardEvent) => {
      if (onKey.current?.(event)) {
        event.preventDefault()
        isLeaving.current = false
        // Not for what is around the text either, such as a dialog that closes with Escape.
        event.stopPropagation()
        return true
      }
      const { key, metaKey, ctrlKey } = event
      if (key.toLowerCase() === 'k' && (metaKey || ctrlKey) && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        if (!editor.isActive('codeBlock')) setLinking(true)
        return true
      }
      const leaves = isLeaving.current && key === 'Tab'
      if (key !== 'Shift') isLeaving.current = key === 'Escape'
      // In a note, Enter adds it, which is up to the form that it is in. Shift and Enter start a new line.
      return leaves || (simple && key === 'Enter' && !event.shiftKey && !event.isComposing)
    }
    editor.setOptions({
      editorProps: {
        attributes: {
          role: 'textbox',
          'aria-multiline': 'true',
          'data-slot': 'text',
          class: `formatted outline-none ${simple ? 'min-h-16 px-2.5 py-2' : quiet ? 'min-h-24 py-2 pe-2 sm:ps-7' : 'min-h-40 px-7 py-3 sm:px-8'}`,
          ...(JSON.parse(now) as Record<string, string>),
        },
        handleDOMEvents: {
          keydown: onKeyDown,
          click: (_, event) => {
            const link = (event.target as HTMLElement).closest('a')
            if (link?.href && (event.metaKey || event.ctrlKey)) window.open(link.href, '_blank', 'noreferrer')
            return false
          },
        },
      },
    })
    // The label isn't of the kind that does this by itself.
    const label = document.getElementById(`${attributes.id}-label`)
    const focus = () => editor.commands.focus()
    label?.addEventListener('click', focus)
    return () => label?.removeEventListener('click', focus)
  }, [editor, now, attributes.id, simple, quiet])

  useSyncExternalStore(
    changed => {
      for (const each of ['transaction', 'focus', 'blur', 'mount'] as const) editor.on(each, changed)
      return () => {
        for (const each of ['transaction', 'focus', 'blur', 'mount'] as const) editor.off(each, changed)
      }
    },
    () => editor.state,
  )
  const isReady = !editor.isDestroyed
  const link = () => setLinking(true)
  const file = mayUpload ? () => chooser.current?.click() : undefined
  const links = { editor, linked, onPicked, onCreate, self }
  return (
    <div
      data-slot="editor"
      data-invalid={attributes['aria-invalid']}
      className={
        // A note has its edge from what it is in, which also has its button.
        simple
          ? 'group/editor'
          : quiet
            ? 'group/editor rounded-lg border border-transparent focus-within:border-input focus-within:bg-card data-invalid:border-destructive sm:-ms-7 max-sm:[&_.cursor-grab]:hidden [&:not(:focus-within):not(:hover)_.cursor-grab]:hidden'
            : 'group/editor rounded-lg border border-input bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 data-invalid:border-destructive'
      }
    >
      <div
        className={`overflow-hidden rounded-t-lg ${simple ? '' : `sticky top-13 z-10 hidden group-focus-within/editor:block group-has-[[aria-expanded=true]]/editor:block md:top-0 ${quiet ? '' : 'md:block'}`}`}
      >
        <Toolbar editor={editor} simple={simple} onLink={link} onFile={file} />
      </div>
      <div ref={box} className="relative">
        <div ref={element} />
        {isReady && !simple && <Handle editor={editor} box={box} />}
      </div>
      {isReady && !simple && <Slash editor={editor} onKey={onKey} onLink={link} onFile={file} />}
      {isReady && !isLinking && <LinkInfo editor={editor} linked={linked} onChange={link} />}
      {isLinking && <LinkBox {...links} onClose={() => setLinking(false)} />}
      {isReady && <PictureInfo editor={editor} />}
      <input
        ref={chooser}
        type="file"
        hidden
        multiple
        onChange={({ target }) => {
          addFiles([...(target.files ?? [])])
          target.value = ''
        }}
      />
      {uploads.length > 0 && (
        <div className="p-2">
          <UploadList
            uploads={uploads}
            onRetry={retry}
            onCancel={key => {
              cancel(key)
              forgetPlace(editor, key)
              editor.commands.focus()
            }}
          />
        </div>
      )}
      {isReady && added.length > 0 && (
        <Undescribed editor={editor} ids={added} onSkip={id => setAdded(all => all.filter(each => each !== id))} />
      )}
      <p id={hint} hidden>
        {t('write.leaveHint')}
      </p>
      <p role="status" className="px-2.5 pb-2 text-sm text-muted-foreground empty:hidden">
        {pictures > 0 && t('write.picturesLeft', { count: pictures })}
      </p>
    </div>
  )
}

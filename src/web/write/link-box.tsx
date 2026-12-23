// Links in a text: choosing where one leads, and seeing that when the cursor is in it.

import { Combobox } from '@base-ui/react/combobox'
import { Popover } from '@base-ui/react/popover'
import { type Editor, getMarkRange } from '@tiptap/core'
import { GlobeIcon } from 'lucide-react'
import { type KeyboardEvent as KeyEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Linked } from '../../shared/entries.ts'
import { linkedEntry, linkedFile, linkToEntry, safeAddress } from '../../shared/text/links.ts'
import type { EntryType } from '../../shared/types.ts'
import { EntryOption, useFound } from '../entry/links.tsx'
import { LinkedName } from '../entry/value.tsx'
import { FileName } from '../files/view.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { Input } from '../parts/input.tsx'
import { addressFrom } from './address.ts'

export const popup = (className: string) => ({
  'data-slot': 'popover',
  className: `rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none ${className}`,
})

/** The link that the cursor is in, or that was selected. */
export function linkAt({ state, schema }: Editor) {
  const { $from, from, to } = state.selection
  const range = getMarkRange($from, schema.marks.link!) ?? getMarkRange(state.doc.resolve(from + 1), schema.marks.link!)
  if (!range || to > range.to) return undefined
  const mark = state.doc.nodeAt(range.from)?.marks.find(each => each.type.name === 'link')
  return mark && { ...range, address: String(mark.attrs.href ?? '') }
}

/** Somewhere in the text, for opening something beside it. */
export const placeOf = ({ view, state }: Editor, pos = state.selection.from) => ({
  contextElement: view.dom,
  getBoundingClientRect: () => {
    const { left, top, bottom } = view.coordsAtPos(Math.min(pos, view.state.doc.content.size))
    return new DOMRect(left, top, 0, bottom - top)
  },
})

interface Props {
  editor: Editor
  linked: Linked[]
  onPicked: (picked: Linked) => void
  onCreate?: (type: EntryType, title: string) => Promise<Linked>
  self: string | undefined
}

type Option = { address: string } | Linked | NewLink

interface NewLink {
  newLink: true
  type: EntryType
  title: string
}

/** One place for both: an address, or the name of something here. */
export function LinkBox({ editor, onPicked, onCreate, self, onClose }: Props & { onClose: () => void }) {
  const { t } = useTranslation()
  const [before] = useState(() => linkAt(editor))
  const [place] = useState(() => placeOf(editor, before?.from))
  const [text, setText] = useState(() =>
    before && !linkedEntry(before.address) && !linkedFile(before.address) ? before.address : '',
  )
  const { items, error, nothing, types } = useFound({ text, to: [], without: self ? [self] : [], enabled: true })
  const address = addressFrom(text)
  const newType = onCreate && types.length === 1 && text.trim() && nothing && !address ? types[0] : undefined
  const options: Option[] = [
    ...(address ? [{ address }] : []),
    ...items,
    ...(newType ? [{ newLink: true as const, type: newType, title: text.trim() }] : []),
  ]
  const [createError, setCreateError] = useState<unknown>()

  const highlighted = useRef<Option>(undefined)

  const pick = async (option: Option) => {
    let entry: Linked | undefined
    if ('newLink' in option) {
      try {
        setCreateError(undefined)
        entry = await onCreate!(option.type, option.title)
      } catch (error) {
        setCreateError(error)
        return
      }
    } else if ('id' in option) {
      entry = option
    }
    if (entry) onPicked(entry)
    const href = entry ? linkToEntry(entry.id) : (option as { address: string }).address
    const words = entry ? entry.title || t('entry.untitled') : text.trim().replace(/^mailto:/, '')
    const { from, to, empty } = editor.state.selection
    const chain = editor.chain().focus()
    const marks = [{ type: 'link', attrs: { href } }]
    if (before) chain.setTextSelection(before).setLink({ href }).setTextSelection(before.to)
    else if (empty) chain.insertContentAt(from, { type: 'text', text: words, marks })
    else chain.setLink({ href }).setTextSelection(to)
    chain.run()
    onClose()
  }

  const remove = () => {
    if (before) editor.chain().focus().setTextSelection(before).unsetLink().setTextSelection(before.to).run()
    onClose()
  }

  return (
    <Combobox.Root
      items={options}
      onItemHighlighted={option => {
        highlighted.current = option
      }}
      filter={null}
      autoHighlight
      value={null}
      open
      onOpenChange={open => {
        if (open) return
        onClose()
        editor.commands.focus()
      }}
      inputValue={text}
      onInputValueChange={(text, { reason }) => reason !== 'item-press' && setText(text)}
      itemToStringLabel={(each: Option) => ('id' in each || 'newLink' in each ? each.title : each.address)}
      onValueChange={(picked: Option | null) => {
        if (picked) void pick(picked)
      }}
    >
      <Combobox.Portal>
        <Combobox.Positioner anchor={place} sideOffset={6} align="start" className="z-50 outline-none">
          <Combobox.Popup
            aria-label={t('write.link')}
            {...popup('max-h-(--available-height) w-80 max-w-(--available-width) overflow-y-auto')}
          >
            <Combobox.Input
              render={<Input />}
              aria-label={t('write.linkTo')}
              placeholder={t('write.linkTo')}
              autoCapitalize="none"
              spellCheck={false}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                // The text gets the focus while the key is still down, and would start a new line.
                event.preventDefault()
                event.preventBaseUIHandler()
                const option = highlighted.current ?? options[0]
                if (option) pick(option)
              }}
            />
            <Combobox.Status className="px-2 py-1.5 text-muted-foreground empty:hidden">
              {createError ? (
                <ProblemText error={createError} />
              ) : error ? (
                <ProblemText error={error} />
              ) : (
                nothing && !address && t('entry.linkNothing')
              )}
            </Combobox.Status>
            <Combobox.List className="mt-1 empty:hidden">
              {(each: Option) =>
                'id' in each ? (
                  <EntryOption key={each.id} entry={each} types={types} />
                ) : 'newLink' in each ? (
                  <Combobox.Item
                    key="new-entry"
                    value={each}
                    data-slot="option"
                    className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent"
                  >
                    <span className="min-w-0 truncate">
                      {t('entry.newLink', { name: each.type.name, title: each.title })}
                    </span>
                  </Combobox.Item>
                ) : (
                  <Combobox.Item
                    key="address"
                    value={each}
                    data-slot="option"
                    className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent"
                  >
                    <GlobeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">
                      {linkedEntry(each.address) || linkedFile(each.address)
                        ? text.trim()
                        : each.address.replace(/^mailto:/, '')}
                    </span>
                  </Combobox.Item>
                )
              }
            </Combobox.List>
            {before && (
              <Button variant="ghost" size="sm" className="mt-1" onClick={remove}>
                {t('write.removeLink')}
              </Button>
            )}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

/** Whether the text or a window that belongs to it has the focus. The other one is for when it left that window. */
export function useNear(editor: Editor, box: RefObject<HTMLElement | null>) {
  const [isNear, setNear] = useState(editor.isFocused)
  useEffect(() => {
    const focus = () => setNear(true)
    const blur = ({ event }: { event: FocusEvent }) =>
      setNear(Boolean(box.current?.contains(event.relatedTarget as Node | null)))
    editor.on('focus', focus)
    editor.on('blur', blur)
    return () => {
      editor.off('focus', focus)
      editor.off('blur', blur)
    }
  }, [editor, box])
  const leave = (to: Element | null) => {
    if (!box.current?.contains(to) && !editor.view.dom.contains(to)) setNear(false)
  }
  return [isNear, leave] as const
}

const reachable = 'a, button, input'

/** Lets Tab lead from the text into a small window about it, and past the last thing in there back to the text. */
export function useTabInto(editor: Editor, box: RefObject<HTMLElement | null>, isOpen: boolean, always = false) {
  useEffect(() => {
    if (!isOpen) return
    const { dom } = editor.view
    const go = (event: KeyboardEvent) => {
      const inner = box.current?.querySelector<HTMLElement>(reachable)
      if (event.key !== 'Tab' || event.shiftKey || !inner) return
      // Where Tab moves the item or goes to the next cell, it still does. Ctrl+K also leads to the link.
      const can = editor.can()
      const isTaken = can.sinkListItem('listItem') || can.sinkListItem('taskItem') || editor.isActive('table')
      if (isTaken && !always) return
      event.preventDefault()
      event.stopImmediatePropagation()
      inner.focus()
    }
    dom.addEventListener('keydown', go, true)
    return () => dom.removeEventListener('keydown', go, true)
  }, [editor, box, isOpen, always])
  return (event: KeyEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>(reachable)]
    if (event.target !== (event.shiftKey ? all[0] : all.at(-1))) return
    event.preventDefault()
    editor.commands.focus()
  }
}

/** Says where the link with the cursor in it leads. The text keeps the focus, until someone goes here with Tab. */
export function LinkInfo({ editor, linked, onChange }: Pick<Props, 'editor' | 'linked'> & { onChange: () => void }) {
  const { t } = useTranslation()
  const [closed, setClosed] = useState<number>()
  const popupRef = useRef<HTMLDivElement>(null)
  const [isNear, leave] = useNear(editor, popupRef)
  const link = editor.state.selection.empty ? linkAt(editor) : undefined
  // Open again once the cursor has been somewhere else.
  if (closed !== undefined && closed !== link?.from) setClosed(undefined)
  const isOpen = Boolean(link && closed === undefined && isNear)
  const onKeyDown = useTabInto(editor, popupRef, isOpen)
  if (!link) return null
  const entry = linkedEntry(link.address)
  const file = linkedFile(link.address)
  const address = safeAddress(link.address)
  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(open, { reason }) => {
        // A click elsewhere moves the cursor or the focus, which already decides whether this shows.
        if (open || reason !== 'escape-key') return
        setClosed(link.from)
        editor.commands.focus()
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={placeOf(editor, link.from)} sideOffset={6} align="start" className="z-40">
          <Popover.Popup
            ref={popupRef}
            onBlur={({ relatedTarget }) => leave(relatedTarget)}
            onKeyDown={onKeyDown}
            initialFocus={false}
            finalFocus={false}
            aria-label={t('write.link')}
            {...popup('flex max-w-80 items-center gap-1')}
            onMouseDown={event => event.preventDefault()}
          >
            <span className="min-w-0 flex-1 truncate px-2">
              {entry ? (
                <LinkedName id={entry} linked={linked} />
              ) : file ? (
                <FileName id={file} />
              ) : address ? (
                <a href={address} target="_blank" rel="noreferrer" className="text-link hover:underline">
                  {address.replace(/^(https?:\/\/(www\.)?|mailto:)/, '')}
                </a>
              ) : (
                link.address
              )}
            </span>
            <Button variant="ghost" size="sm" onClick={onChange}>
              {t('write.changeLink')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()}
            >
              {t('write.removeLink')}
            </Button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

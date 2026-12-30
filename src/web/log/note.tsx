// Keep the first line editable while the formatting tools load. A composition stays in its original box, and so does a
// space just typed, which the editor would leave out as the end of a text, until the next letter.

import { type ComponentProps, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { filesFrom } from '../files/upload.ts'
import { Button } from '../parts/button.tsx'
import { Textarea } from '../parts/textarea.tsx'
import type Editor from '../write/editor.tsx'

export function Note({ onStart, ...props }: ComponentProps<typeof Editor> & { onStart: () => void }) {
  const { t } = useTranslation()
  const [Write, setWrite] = useState<typeof Editor>()
  const [failed, setFailed] = useState(false)
  const [composing, setComposing] = useState(false)
  const [isReady, setReady] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const loading = useRef(false)
  const focused = useRef(false)
  const start = () => {
    if (loading.current) return
    loading.current = true
    onStart()
    setFailed(false)
    import('../write/editor.tsx').then(
      module => setWrite(() => module.default),
      () => {
        loading.current = false
        setFailed(true)
      },
    )
  }
  const attach = (given: File[]) => {
    start()
    setFiles(all => [...all, ...given])
    props.onBusy?.(true)
  }
  // Once the editor is there it stays, whatever its text ends with.
  if (Write && !isReady && !composing && (files.length || !/\s$/.test(props.value))) setReady(true)
  if (Write && isReady)
    return <Write {...props} attributes={{ ...props.attributes, autoFocus: focused.current }} initialFiles={files} />

  return (
    <>
      <Textarea
        {...props.attributes}
        rows={1}
        className="min-h-9 resize-none border-0 bg-transparent focus-visible:ring-0 dark:bg-transparent"
        placeholder={props.placeholder}
        value={props.value}
        onFocus={() => {
          focused.current = true
          start()
        }}
        onBlur={() => {
          focused.current = false
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={({ currentTarget }) => {
          const text = currentTarget.value
          props.onChange(() => text)
          setComposing(false)
        }}
        onChange={({ target }) => {
          const text = target.value
          props.onChange(() => text)
          start()
        }}
        onKeyDown={event => {
          // A new line, as the editor makes one. A plain line break would be read as a space.
          if (event.key !== 'Enter' || !event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          const line = event.currentTarget
          line.setRangeText('  \n', line.selectionStart, line.selectionEnd, 'end')
          const value = line.value
          props.onChange(() => value)
        }}
        onPaste={event => {
          const data = event.clipboardData
          const files = filesFrom(data)
          const text = data.getData('text/plain')
          if (files.length && !text) {
            event.preventDefault()
            attach(files)
          } else if (text) {
            event.preventDefault()
            const line = event.currentTarget
            line.setRangeText(text, line.selectionStart, line.selectionEnd, 'end')
            const value = line.value
            props.onChange(() => value)
            start()
          }
        }}
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={event => {
          const files = filesFrom(event.dataTransfer)
          if (!files.length) return
          event.preventDefault()
          attach(files)
        }}
      />
      {files.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('story.waiting', { files: files.map(each => each.name).join(', ') })}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t('write.notLoaded')}{' '}
          <Button variant="link" onClick={start}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
    </>
  )
}

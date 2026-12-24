// Filling in a field that holds files.

import { RotateCwIcon, UploadIcon, XIcon } from 'lucide-react'
import { type DragEvent, type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { contentOf, shownAs } from '../../shared/files.ts'
import { isAbout, useFile } from '../api.ts'
import type { InputAttributes } from '../entry/input.tsx'
import { Button } from '../parts/button.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { useMe } from '../screens/shell.tsx'
import { formatSize } from '../text/format.ts'
import { FileText } from './describe.tsx'
import { filesFrom, type Upload, useMayUpload, useUploads } from './upload.ts'
import { Details, Gone, IconOfFile } from './view.tsx'

/** A window that was opened from here is somewhere else on the page, but React passes on what happens in it. */
const isHere = ({ currentTarget, target }: SyntheticEvent) => currentTarget.contains(target as Node)

const row = 'flex items-start gap-3 p-2'

export function FileField({
  many,
  value,
  onChange,
  onBusy,
  chosen,
  attributes: { id, autoFocus: _, ...attributes },
}: {
  many: boolean
  value: string[]
  onChange: (ids: string[]) => void
  /** Says when something is still on its way. */
  onBusy?: ((busy: boolean) => void) | undefined
  /** Files chosen before this showed, which it starts with. */
  chosen?: File[] | undefined
  attributes: InputAttributes
}) {
  const { t } = useTranslation()
  const { mostUpload } = useMe()
  const mayUpload = useMayUpload()
  const chooser = useRef<HTMLInputElement>(null)
  // Several can arrive before this is drawn again.
  const now = useRef(value)
  useLayoutEffect(() => {
    now.current = value
  })
  const { uploads, isBusy, add, retry, cancel } = useUploads(({ id }) => {
    now.current = many ? [...now.current, id] : [id]
    onChange(now.current)
  })
  useEffect(() => onBusy?.(isBusy), [isBusy, onBusy])

  const send = (files: File[]) => {
    if (!mayUpload || !files.length) return
    // Only one fits, so whatever was still on its way makes room for it.
    if (!many) for (const each of uploads) cancel(each.key)
    add(many ? files : files.slice(0, 1))
  }
  // Once, also when React draws it twice to check it.
  const started = useRef<File[]>(undefined)
  useEffect(() => {
    if (!chosen?.length || started.current === chosen) return
    started.current = chosen
    send(chosen)
  })
  const button = useRef<HTMLButtonElement>(null)
  /** What had the focus is about to go. */
  const focusButton = () => button.current?.focus()
  const words = t(many ? 'files.addSeveral' : value.length ? 'files.another' : 'files.choose')
  const label = attributes['aria-label']
  const [isOver, setOver] = useState(false)
  const takes = (event: DragEvent) => mayUpload && isHere(event) && event.dataTransfer.types.includes('Files')
  const over = (event: DragEvent) => {
    if (!takes(event)) return
    event.preventDefault()
    setOver(true)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the button does the same, and this only adds to it
    <div
      className="flex flex-col gap-2 rounded-lg data-over:ring-3 data-over:ring-ring/50"
      {...(isOver ? { 'data-over': true } : {})}
      onDragEnter={over}
      onDragOver={over}
      onDragLeave={event => event.currentTarget.contains(event.relatedTarget as Node | null) || setOver(false)}
      onDrop={event => {
        setOver(false)
        if (!takes(event)) return
        event.preventDefault()
        send(filesFrom(event.dataTransfer))
      }}
      onPaste={event => {
        const files = event.target instanceof HTMLInputElement || !isHere(event) ? [] : filesFrom(event.clipboardData)
        if (!files.length) return
        event.preventDefault()
        send(files)
      }}
    >
      {value.length > 0 && (
        <ul className="flex flex-col gap-2">
          {value.map(each => (
            <Chosen
              key={each}
              id={each}
              onRemove={() => {
                focusButton()
                onChange(value.filter(id => id !== each))
              }}
            />
          ))}
        </ul>
      )}
      <UploadList
        uploads={uploads}
        onRetry={retry}
        onCancel={key => {
          focusButton()
          cancel(key)
        }}
      />
      <div
        data-slot="drop-area"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed border-input p-2 has-aria-invalid:border-destructive"
      >
        <Button
          ref={button}
          id={id}
          {...attributes}
          // Both what the field is called and what the button does.
          {...(label ? { 'aria-label': `${label}: ${words}` } : { 'aria-labelledby': `${id}-label ${id}` })}
          variant="outline"
          size="sm"
          className="data-disabled:opacity-50"
          disabled={!mayUpload}
          focusableWhenDisabled
          onClick={() => chooser.current?.click()}
        >
          <UploadIcon data-icon="inline-start" />
          {words}
        </Button>
        <span className="text-sm text-muted-foreground">
          {mayUpload ? t('files.drop', { size: formatSize(mostUpload), count: many ? 2 : 1 }) : t('files.notHere')}
        </span>
        <input
          ref={chooser}
          type="file"
          hidden
          multiple={many}
          onChange={({ target }) => {
            send([...(target.files ?? [])])
            // So that choosing the same one again counts as well.
            target.value = ''
          }}
        />
      </div>
    </div>
  )
}

function Chosen({ id, onRemove }: { id: string; onRemove: () => void }) {
  const { t } = useTranslation()
  const { file, isGone } = useFile(id)
  const shown = shownAs(file?.type ?? '')
  return (
    <li {...panel('row', row)}>
      {file ? (
        <>
          <Details file={file} className="shrink-0 rounded-md">
            {shown === 'picture' ? (
              <img
                src={contentOf(id)}
                alt={file.description}
                loading="lazy"
                className="size-20 rounded-md object-cover"
              />
            ) : (
              <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                <IconOfFile type={file.type} />
              </span>
            )}
          </Details>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="flex min-h-7 items-center gap-2 text-sm">
              <span className="min-w-0 truncate">{file.name}</span>
              <span className="shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
            </p>
            {shown === 'picture' && <FileText file={file} part="description" label={t('files.describeIfYouLike')} />}
          </div>
        </>
      ) : (
        <p className="flex min-h-7 flex-1 items-center">{isGone && <Gone />}</p>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label={t('files.takeOut', { name: file?.name ?? t('files.file') })}
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </li>
  )
}

/** Sending these again gives the same answer. */
const final = ['too_large', 'file_empty', 'file_unsafe', 'file_disguised'] as const

/** What is on its way, and what didn't arrive. */
export function UploadList({
  uploads,
  onRetry,
  onCancel,
}: {
  uploads: Upload[]
  onRetry: (key: number) => void
  onCancel: (key: number) => void
}) {
  const { t } = useTranslation()
  if (!uploads.length) return null
  return (
    <ul className="flex flex-col gap-2">
      {uploads.map(({ key, file: { name }, part, error }) => (
        <li key={key} {...panel('row', `${row} items-center`)}>
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <span className="truncate">{name}</span>
            {error ? (
              <ProblemText error={error} />
            ) : (
              <progress aria-label={t('files.uploading', { name })} value={part} className="progress h-1.5 w-full" />
            )}
          </div>
          {Boolean(error) && !final.some(code => isAbout(error, code)) && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('files.retry', { name })}
              title={t('tryAgain')}
              onClick={() => onRetry(key)}
            >
              <RotateCwIcon />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={t(error ? 'files.dismiss' : 'files.stop', { name })}
            onClick={() => onCancel(key)}
          >
            <XIcon />
          </Button>
        </li>
      ))}
    </ul>
  )
}

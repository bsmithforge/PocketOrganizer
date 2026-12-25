// Everything about one file: a large view, its name and description, and where it is used.

import { useQuery } from '@tanstack/react-query'
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contentOf, type FileDetails as Known, shownAs } from '../../shared/files.ts'
import { ask, queries, sayFileDeleted, send } from '../api.ts'
import { useOtherLanguages } from '../entry/languages.tsx'
import { refreshLists, Sure } from '../entry/trash.tsx'
import { LinkedName } from '../entry/value.tsx'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../parts/dialog.tsx'
import { ProblemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { formatSize, formatTime, languageName } from '../text/format.ts'
import { FileText } from './describe.tsx'
import { roomFor } from './room.ts'

export function FileDetails({ id, open, onOpen }: { id: string; open: boolean; onOpen: (open: boolean) => void }) {
  const { data: file, error } = useQuery({
    queryKey: ['file-details', id],
    queryFn: () => ask<Known>(`/files/${id}`),
    enabled: open,
    // Where it is used changes with every entry.
    staleTime: 0,
  })
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl"
        // What is typed here isn't about the form that this was opened from.
        onKeyDown={event => event.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="pe-8 leading-snug break-words">{file?.name ?? t('files.file')}</DialogTitle>
          <DialogDescription>
            {file &&
              t('files.facts', {
                size: formatSize(file.size),
                name: file.added.by.name,
                time: formatTime(file.added.at),
              })}
          </DialogDescription>
        </DialogHeader>
        <ProblemText error={error} />
        {file && <About file={file} onGone={() => onOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function About({ file, onGone }: { file: Known; onGone: () => void }) {
  const { t } = useTranslation()
  const { id, name, type, description, uses, entries, canChange, canDelete } = file
  const content = contentOf(id)
  const shown = shownAs(type)
  const others = useOtherLanguages()
  return (
    <>
      {shown === 'picture' && (
        <img
          src={content}
          alt={description}
          // Leaves room for what is below it.
          style={roomFor(file, '45svh')}
          className="justify-self-center rounded-lg"
        />
      )}
      {shown === 'audio' && (
        // biome-ignore lint/a11y/useMediaCaption: what is said in it can be written in its description
        <audio src={content} controls preload="metadata" aria-label={name} className="w-full" />
      )}
      {shown === 'video' && (
        // biome-ignore lint/a11y/useMediaCaption: the same
        <video
          src={content}
          controls
          playsInline
          preload="metadata"
          aria-label={name}
          className="aspect-video max-h-[45svh] w-full rounded-lg bg-black"
        />
      )}
      {canChange ? (
        <>
          <FileText
            file={file}
            part="description"
            label={t(`files.describe.${shown}`)}
            hint={t('files.describeHint')}
          />
          <FileText file={file} part="name" label={t('files.name')} />
          {others.map(code =>
            (['description', 'name'] as const).map(part => (
              <FileText
                key={`${code}.${part}`}
                file={file}
                part={part}
                language={code}
                label={t('names.in', {
                  name: part === 'name' ? t('files.name') : t(`files.describe.${shown}`),
                  language: languageName(code),
                })}
              />
            )),
          )}
        </>
      ) : (
        description && <p className="break-words whitespace-pre-wrap">{description}</p>
      )}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm text-muted-foreground">{t('files.usedIn')}</h3>
        {uses.length > 0 && (
          <ul {...panel('list', 'max-h-48 overflow-y-auto rounded-lg')}>
            {uses.map(each => (
              <li key={each.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <LinkedName id={each.id} linked={[each]} />
                <span className="shrink-0 text-muted-foreground">
                  {[
                    ...each.fields,
                    ...(each.inNotes ? [t('files.inNotes')] : []),
                    ...(each.isPast ? [t('files.isPast')] : []),
                  ].join(', ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        {entries > uses.length && <p>{t('files.more', { count: entries - uses.length })}</p>}
        {!entries && <p>{t('files.notUsed')}</p>}
      </section>
      <div className="flex flex-wrap items-center gap-2">
        {shown !== 'other' && (
          <Button variant="outline" nativeButton={false} render={<a href={content} target="_blank" rel="noreferrer" />}>
            <ExternalLinkIcon data-icon="inline-start" />
            {t('files.open')}
          </Button>
        )}
        <Button variant="outline" nativeButton={false} render={<a href={`${content}?download`} download={name} />}>
          <DownloadIcon data-icon="inline-start" />
          {t('files.download')}
        </Button>
        {canDelete && (
          <Sure
            trigger={
              <DialogTrigger render={<Button variant="ghost" className="ms-auto text-destructive" />}>
                {t('removed.delete')}
              </DialogTrigger>
            }
            title={t('removed.sure', { name })}
            hint={
              <>
                {entries > 0 && <p>{t('files.deleteUsed', { count: entries })}</p>}
                <p>{t('files.deleteHint')}</p>
              </>
            }
            action={t('removed.delete')}
            work={() => send('POST', `/files/${id}/delete-for-good`)}
            onDone={async () => {
              onGone()
              sayFileDeleted(id)
              const about = ['file', 'entry', 'log'].map(each => queries.invalidateQueries({ queryKey: [each] }))
              await Promise.all([...about, refreshLists()])
            }}
          />
        )}
      </div>
    </>
  )
}

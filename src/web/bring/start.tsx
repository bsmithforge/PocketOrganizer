// Bringing files in, as far as the page that shows what it would do: choosing them or taking what was dropped, reading
// them, and saying why when a zip can't be brought in at all.

import { useNavigate } from '@tanstack/react-router'
import { FileArchiveIcon, FolderIcon, TriangleAlertIcon, UploadIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Problem } from '../../shared/errors.ts'
import type { EntryType } from '../../shared/types.ts'
import type { Brought } from '../files/pack.ts'
import { Button } from '../parts/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../parts/dialog.tsx'
import { problemsIn, problemText } from '../parts/form.tsx'
import { panel } from '../parts/panel.tsx'
import { type From, isAll } from './from.ts'
import { chosenFiles, mostFiles, nameOf, TooMany } from './gather.ts'
import { keepLook } from './look.ts'
import { type Reading, sendBrought } from './send.ts'

type Step =
  | { is: 'choosing' }
  | { is: 'reading'; name: string; reading: Reading }
  /** Without a name when there were too many to look at. */
  | { is: 'refused'; name?: string | undefined; reasons: string[] }

/**
 * "into" is the type whose list the files were brought to. Without one, "from" says where someone chose to bring in a
 * folder or everything.
 */
export function useBringIn(into?: EntryType, from?: From) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>()
  const stop = useRef<AbortController>(undefined)
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  // Leaving the screen stops the reading.
  useEffect(() => () => stop.current?.abort(), [])

  const close = () => {
    stop.current?.abort()
    setStep(undefined)
  }

  const reason = (problem: Problem) => {
    // What the server says of a zip names the file, which the general words can't.
    if (problem.code.startsWith('zip_')) return problem.message
    if (problem.code === 'too_large' && problem.most) return t('bring.tooLarge', { most: problem.most })
    return problemText(t, problem)
  }

  const take = async (gather: () => Brought[] | Promise<Brought[]>) => {
    stop.current?.abort()
    const now = new AbortController()
    stop.current = now
    let name: string | undefined
    try {
      const found = await gather()
      const called = nameOf(found)
      const known = called.name ?? t('bring.files', { count: called.count })
      name = known
      if (!found.length) return setStep({ is: 'refused', name, reasons: [t('bring.nothingInIt')] })
      const say = (reading: Reading) => now.signal.aborted || setStep({ is: 'reading', name: known, reading })
      say('working')
      const preview = await sendBrought(found, into?.id, say, now.signal)
      if (now.signal.aborted) return
      keepLook(preview)
      setStep(undefined)
      await navigate({
        to: '/bring/$id',
        params: { id: preview.id },
        search: { name: known, ...(into ? { type: into.key } : {}), ...(from ? { from } : {}) },
      })
    } catch (error) {
      if (now.signal.aborted) return
      const reasons =
        error instanceof TooMany
          ? [t('bring.tooMany', { count: mostFiles })]
          : problemsIn(error).map(reason).filter(Boolean)
      setStep({ is: 'refused', name, reasons: reasons.length ? reasons : [t('problems.unexpected')] })
    }
  }

  const input = (ref: typeof files, more: object) => (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      {...more}
      onChange={({ target }) => {
        // Read before the choice is cleared, which empties the list.
        let found: Brought[] | undefined
        let failed: unknown
        try {
          found = chosenFiles(target.files)
        } catch (error) {
          failed = error
        }
        target.value = ''
        if (found && !found.length) return
        void take(() => {
          if (failed) throw failed
          return found!
        })
      }}
    />
  )

  const head = (icon: ReactNode, title: string, about?: string, tone = 'bg-muted text-muted-foreground') => (
    <DialogHeader className="flex-row items-start gap-3 pe-8">
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5 ${tone}`}>{icon}</span>
      <div className="flex min-w-0 flex-col gap-1">
        <DialogTitle className="leading-snug break-words">{title}</DialogTitle>
        {about && <DialogDescription>{about}</DialogDescription>}
      </div>
    </DialogHeader>
  )
  // A long list of reasons scrolls, so that the buttons stay on the screen of a phone.
  const content = 'flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-md'

  const dialog = (
    <>
      {step && (
        <Dialog open onOpenChange={open => open || close()}>
          <DialogContent className={content} data-part="bring-in" showCloseButton={step.is !== 'reading'}>
            {step.is === 'choosing' && (
              <>
                {input(files, from ? { accept: '.zip,application/zip', multiple: false } : {})}
                {input(folder, { webkitdirectory: '' })}
                {from === 'new' && head(<FolderIcon />, t('bring.chooseNew'), t('bring.chooseNewHint'))}
                {isAll(from) && head(<UploadIcon />, t('bring.chooseAll'), t('bring.chooseAllHint'))}
                {!from && head(<UploadIcon />, t('bring.choose'), t('bring.chooseHint'))}
                <div className="flex flex-col gap-2">
                  {from !== 'new' && (
                    <Button variant="outline" className="justify-start" onClick={() => files.current?.click()}>
                      <FileArchiveIcon data-icon="inline-start" />
                      {t(from ? 'bring.chooseZip' : 'bring.chooseFiles')}
                    </Button>
                  )}
                  {!isAll(from) && (
                    <Button variant="outline" className="justify-start" onClick={() => folder.current?.click()}>
                      <FolderIcon data-icon="inline-start" />
                      {t('bring.chooseFolder')}
                    </Button>
                  )}
                  {from === 'new' && (
                    <Button variant="outline" className="justify-start" onClick={() => files.current?.click()}>
                      <FileArchiveIcon data-icon="inline-start" />
                      {t('bring.chooseZip')}
                    </Button>
                  )}
                </div>
              </>
            )}
            {step.is === 'reading' && (
              <>
                {head(<UploadIcon />, t('bring.reading', { name: step.name }), t('bring.notYet'))}
                <Progress reading={step.reading} />
                <DialogFooter>
                  <Button variant="outline" onClick={close}>
                    {t('bring.stop')}
                  </Button>
                </DialogFooter>
              </>
            )}
            {step.is === 'refused' && (
              <>
                {head(
                  <TriangleAlertIcon />,
                  step.name ? t('bring.refused', { name: step.name }) : t('bring.refusedBare'),
                  t('bring.refusedHint'),
                  'bg-destructive/10 text-destructive',
                )}
                <ul {...panel('list', 'min-h-0 overflow-y-auto')}>
                  {step.reasons.map(each => (
                    <li key={each} className="px-3 py-2 break-words">
                      {each}
                    </li>
                  ))}
                </ul>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setStep({ is: 'choosing' })}>
                    {t('bring.another')}
                  </Button>
                  <Button onClick={close}>{t('close')}</Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  )
  return { choose: () => setStep({ is: 'choosing' }), take, dialog, isOpen: step !== undefined }
}

/** How far the reading has got. What the server does with it can't say, so then the bar only moves. */
function Progress({ reading }: { reading: Reading }) {
  const { t } = useTranslation()
  const part =
    reading === 'working' ? undefined : 'sent' in reading ? reading.sent : reading.packed / (reading.count || 1)
  const said =
    reading === 'working'
      ? t('bring.working')
      : 'sent' in reading
        ? t('bring.sending', { percent: Math.round(reading.sent * 100) })
        : t('bring.packing', { done: reading.packed, count: reading.count })
  return (
    <div className="flex flex-col gap-2">
      <div
        role="progressbar"
        aria-label={said}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(part === undefined ? {} : { 'aria-valuenow': Math.round(part * 100) })}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full rounded-full bg-primary ${part === undefined ? 'w-1/3 animate-pulse' : ''}`}
          {...(part === undefined ? {} : { style: { width: `${part * 100}%` } })}
        />
      </div>
      <p className="text-muted-foreground" aria-live="polite">
        {said}
      </p>
    </div>
  )
}

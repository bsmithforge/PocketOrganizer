// Sends files to the server, one after the other, and shows how far each one is.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Problem, Refused } from '../../shared/errors.ts'
import type { FileInfo } from '../../shared/files.ts'
import { onRefused, rememberFiles } from '../api.ts'
import { useMe } from '../screens/shell.tsx'
import { useUnsaved } from '../unsaved.ts'

/** Off where a form is only being tried out. */
export const MayUpload = createContext(true)
export const useMayUpload = () => useContext(MayUpload)

export interface Upload {
  key: number
  file: File
  /** How much of it has arrived, from 0 to 1. */
  part: number
  error?: unknown
}

interface Sending {
  most: number
  onProgress: (part: number) => void
  signal: AbortSignal
}

function sendFile(file: File, { most, onProgress, signal }: Sending): Promise<FileInfo> {
  const sent = new Promise<FileInfo>((done, fail) => {
    const refuse = (problem: Omit<Problem, 'message'>) => fail(new Refused({ ...problem, message: '' }))
    if (file.size > most) return refuse({ code: 'too_large', field: 'file', most: Math.floor(most / 1024 / 1024) })
    // The newer way to send can't say how far it is.
    const request = new XMLHttpRequest()
    request.open('POST', `/api/v1/files?name=${encodeURIComponent(file.name.slice(-200) || 'file')}`)
    request.responseType = 'json'
    request.upload.onprogress = ({ loaded, total }) => total && onProgress(loaded / total)
    request.onload = () => {
      const { status, response } = request
      if (status === 201) done(response)
      else if (response?.errors) fail(new Refused(...(response.errors as [Problem])))
      // Many proxies have a lower limit of their own.
      else if (status === 413) refuse({ code: 'too_large', field: 'proxy' })
      else refuse({ code: 'unexpected' })
    }
    request.onerror = () => refuse({ code: 'not_ready' })
    request.onabort = () => fail(new Error('Canceled'))
    signal.addEventListener('abort', () => request.abort())
    request.send(file)
  })
  return sent.then(file => {
    rememberFiles([file])
    return file
  }, onRefused)
}

let lastKey = 0

/** Uploads what is added, in that order. "onDone" hears of each one as it arrives. */
export function useUploads(onDone: (file: FileInfo, key: number) => void) {
  const { t } = useTranslation()
  const { mostUpload: most } = useMe()
  const [uploads, setUploads] = useState<Upload[]>([])
  const now = useRef<{ key: number; stop: AbortController }>(undefined)
  // The list can still have one that has just ended, and it must not be sent again.
  const ended = useRef(new Set<number>())
  const latest = useRef(onDone)
  useLayoutEffect(() => {
    latest.current = onDone
  })

  useEffect(() => {
    const next = uploads.find(each => !each.error && !ended.current.has(each.key))
    if (!next || now.current) return
    const { key, file } = next
    const stop = new AbortController()
    now.current = { key, stop }
    const set = (more: Partial<Upload>) =>
      setUploads(all => all.map(each => (each.key === key ? { ...each, ...more } : each)))
    const forget = () => setUploads(all => all.filter(each => each.key !== key))
    sendFile(file, { most, signal: stop.signal, onProgress: part => set({ part }) })
      .finally(() => {
        ended.current.add(key)
        now.current = undefined
      })
      .then(
        file => {
          forget()
          latest.current(file, key)
        },
        error => (stop.signal.aborted ? forget() : set({ error })),
      )
  }, [uploads, most])
  useEffect(() => () => now.current?.stop.abort(), [])
  const isBusy = uploads.some(each => !each.error)
  useUnsaved(isBusy, () => confirm(t('files.leave')))

  return {
    uploads,
    isBusy,
    add(files: File[]) {
      const added = files.map(file => ({ key: ++lastKey, file, part: 0 }))
      setUploads(all => [...all, ...added])
      return added.map(each => each.key)
    },
    retry(key: number) {
      ended.current.delete(key)
      setUploads(all => all.map(each => (each.key === key ? { key, file: each.file, part: 0 } : each)))
    },
    cancel(key: number) {
      if (now.current?.key === key) now.current.stop.abort()
      setUploads(all => all.filter(each => each.key !== key))
    },
  }
}

/** What was dropped or pasted, apart from folders, which can't be sent. */
export function filesFrom(data: DataTransfer | null): File[] {
  const items = [...(data?.items ?? [])].filter(each => each.kind === 'file')
  return items.flatMap(each => (each.webkitGetAsEntry()?.isDirectory ? [] : (each.getAsFile() ?? [])))
}

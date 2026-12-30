// Sends what someone brought to the server as one zip, saying how far it has got.

import { type Problem, Refused } from '../../shared/errors.ts'
import type { ImportPreview } from '../../shared/imports.ts'
import { onRefused } from '../api.ts'
import type { Brought } from '../files/pack.ts'
import { isZip } from './gather.ts'

export type Reading = { packed: number; count: number } | { sent: number } | 'working'

export async function sendBrought(
  found: Brought[],
  into: string | undefined,
  say: (reading: Reading) => void,
  signal: AbortSignal,
): Promise<ImportPreview> {
  let zip = found[0]!.file
  if (!isZip(found)) {
    const { pack } = await import('../files/pack.ts')
    say({ packed: 0, count: found.length })
    zip = await pack(found, packed => {
      // Stops the packing too, since nothing else would.
      signal.throwIfAborted()
      say({ packed, count: found.length })
    })
  }
  signal.throwIfAborted()
  return new Promise<ImportPreview>((done, fail) => {
    const refuse = (problem: Omit<Problem, 'message'>) => fail(new Refused({ ...problem, message: '' }))
    // The newer way to send can't say how far it is.
    const request = new XMLHttpRequest()
    request.open('POST', `/api/v1/imports${into ? `?into=${encodeURIComponent(into)}` : ''}`)
    request.responseType = 'json'
    request.upload.onprogress = ({ loaded, total }) => total && say({ sent: loaded / total })
    request.upload.onload = () => say('working')
    request.onload = () => {
      const { status, response } = request
      if (status === 201) done(response)
      else if (response?.errors) fail(new Refused(...(response.errors as [Problem])))
      // Many proxies have a lower limit of their own.
      else if (status === 413) refuse({ code: 'too_large', field: 'proxy' })
      else refuse({ code: 'unexpected' })
    }
    request.onerror = () => refuse({ code: 'not_ready' })
    request.onabort = () => fail(signal.reason)
    signal.addEventListener('abort', () => request.abort())
    request.send(zip)
  }).catch(onRefused)
}

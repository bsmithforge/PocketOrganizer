// Taking a list, or everything, out as a zip. The browser does the taking, so that a large one is never held in the
// page. It would save a refusal as if it were the zip, so the server is asked first whether it will give it.

import type { TFunction } from 'i18next'
import { ask } from '../api.ts'
import { problemsIn, problemText } from '../parts/form.tsx'
import { notify } from '../parts/notice.tsx'

/** "query" is what to take out, such as "?type=…". Without one, everything. */
export async function downloadExport(t: TFunction, query = '') {
  try {
    const path = `/export${query}`
    const head = await fetch(`/api/v1${path}`, { method: 'HEAD' })
    // The answer to that has no words, so what was wrong is asked for, which says it.
    if (!head.ok) await ask(path)
    const link = document.createElement('a')
    link.href = `/api/v1${path}`
    link.download = ''
    document.body.append(link)
    link.click()
    link.remove()
  } catch (error) {
    notify({
      text: problemsIn(error)
        .map(each => problemText(t, each))
        .join(' '),
    })
  }
}

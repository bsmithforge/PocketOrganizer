// Saves an entry while someone writes, and keeps what they wrote whatever happens on the way.

import type { Entry } from '../../shared/entries.ts'
import { type ErrorCode, Refused } from '../../shared/errors.ts'
import { isEmpty } from '../../shared/fields/index.ts'
import {
  accept,
  change,
  type Draft,
  decide,
  draftFrom,
  merge,
  newId,
  type Parts,
  refuse,
  type Sending,
  toSend,
  unsaved,
} from './draft.ts'

export interface Server {
  add(body: Sending['body'] & { once: string }): Promise<Entry>
  change(id: string, body: Sending['body'] & { marker: string }): Promise<Entry>
  read(id: string): Promise<Entry>
}

export interface State {
  /** Nothing until a new entry was saved for the first time. */
  entry: Entry | undefined
  draft: Draft
  /** Formatted text that was changed. Reading it back takes a while, so that waits until it is needed. */
  held: Record<string, () => unknown>
  doing: 'nothing' | 'saving' | 'retrying'
  /** Why it stopped trying. Changing anything makes it try again. */
  error: unknown
}

/** Saves this long after the last change, and at least this often while someone keeps typing. */
const pause = 2000
const longest = 10_000
/** How long to wait before trying again, longer each time. */
const waits = [2000, 5000, 10_000, 30_000]

/** Trying the same again can help with these, and with no answer at all. */
const passing: ErrorCode[] = ['unexpected', 'not_ready', 'too_many_tries', 'not_signed_in', 'changed']

export function createSaver({
  entry,
  start = {},
  title,
  server,
  partsOf,
  onSaved = () => {},
}: {
  entry?: Entry | undefined
  /** What a new entry starts with. */
  start?: Parts
  /** The part that a new entry needs before it can be saved. */
  title: string
  server: Server
  partsOf: (entry: Entry) => Parts
  onSaved?: (entry: Entry) => void
}) {
  const first = draftFrom(entry ? partsOf(entry) : start)
  let state: State = { entry, draft: first, held: {}, doing: 'nothing', error: undefined }
  const listeners = new Set<() => void>()
  const set = (more: Partial<State>) => {
    state = { ...state, ...more }
    for (const each of listeners) each()
  }

  // One request at a time, so that an older answer never arrives after a newer one.
  let queue = Promise.resolve()
  const next = (work: () => Promise<void>) => {
    queue = queue.then(work, work)
    return queue
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let waitingSince = 0
  const schedule = (wait: number) => {
    clearTimeout(timer)
    timer = setTimeout(save, wait)
  }
  const scheduleSave = () => {
    waitingSince ||= Date.now()
    schedule(Math.max(0, Math.min(pause, waitingSince + longest - Date.now())))
  }

  const once = newId()
  /** An answer got lost, so a new entry may be there already with what was sent the first time. */
  let uncertain = false
  let tries = 0

  const readHeld = () => {
    const held = Object.entries(state.held)
    if (held.length)
      set({ draft: held.reduce((draft, [part, read]) => change(draft, part, read()), state.draft), held: {} })
  }

  const ready = () => {
    readHeld()
    const sending = toSend(state.draft)
    if (state.entry || !sending) return sending
    return isEmpty(title in sending.parts ? sending.parts[title] : state.draft.base[title]) ? undefined : sending
  }

  async function store(sent: Sending) {
    const { entry } = state
    const saved = entry
      ? await server.change(entry.id, { ...sent.body, marker: entry.marker })
      : await server.add({ ...sent.body, once })
    const draft = accept(state.draft, partsOf(saved), uncertain && !entry ? undefined : sent)
    uncertain = false
    tries = 0
    set({ entry: saved, draft })
    onSaved(saved)
  }

  /** Returns whether to go on at once. */
  async function recover(error: unknown, sent: Sending): Promise<boolean> {
    const problems = error instanceof Refused ? error.problems : []
    if (problems.some(each => each.code === 'changed') && state.entry)
      try {
        const latest = await server.read(state.entry.id)
        readHeld()
        set({ entry: latest, draft: merge(state.draft, partsOf(latest), latest.changed.by.name) })
        return true
      } catch (later) {
        return recover(later, sent)
      }
    const { draft, rest } = refuse(state.draft, sent, problems)
    if (problems.length && !rest.length) {
      set({ draft })
      return true
    }
    if (problems.length && !problems.some(each => passing.includes(each.code))) {
      set({ doing: 'nothing', error })
      return false
    }
    uncertain = true
    set({ doing: 'retrying' })
    schedule(waits[Math.min(tries++, waits.length - 1)]!)
    return false
  }

  const save = () =>
    next(async () => {
      clearTimeout(timer)
      waitingSince = 0
      // Each round settles a clash or leaves out what was refused, so there are never many.
      for (let round = 0; round < 10; round++) {
        const sent = ready()
        if (!sent) break
        set({ doing: 'saving', error: undefined })
        try {
          await store(sent)
          break
        } catch (error) {
          if (!(await recover(error, sent))) return
        }
      }
      set({ doing: 'nothing' })
      if (ready()) scheduleSave()
    })

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    change(part: string, value: unknown) {
      set({ draft: change(state.draft, part, value), error: undefined })
      scheduleSave()
    },
    /** The same for something that is only read once it is needed. "read" always gives what it says by then. */
    hold(part: string, read: () => unknown) {
      if (state.held[part] !== read) set({ held: { ...state.held, [part]: read }, error: undefined })
      scheduleSave()
    },
    decide(part: string, whose: 'mine' | 'theirs') {
      readHeld()
      set({ draft: decide(state.draft, part, whose) })
      scheduleSave()
    },
    save,
    /** Saves now, also what is typed meanwhile. Says whether everything arrived. */
    async finish() {
      for (let i = 0; i < 3; i++) {
        await save()
        if (!ready()) break
      }
      return isSaved(state)
    },
    /** Looks for what others changed. */
    refresh: () =>
      next(async () => {
        if (!state.entry) return
        try {
          const latest = await server.read(state.entry.id)
          const isSame = latest.marker === state.entry.marker
          readHeld()
          // The log can have grown without any change to what is written here.
          set({
            entry: latest,
            ...(isSame ? {} : { draft: merge(state.draft, partsOf(latest), latest.changed.by.name) }),
          })
        } catch (error) {
          // It was deleted, or is hidden now. When there is simply no answer, saving finds out soon enough.
          if (error instanceof Refused && error.problems.some(each => each.code === 'not_found')) set({ error })
        }
      }),
    stop: () => clearTimeout(timer),
  }
}

export type Saver = ReturnType<typeof createSaver>

export const isSaved = ({ draft, held }: State) =>
  Object.keys(held).length === 0 && Object.keys(unsaved(draft)).length === 0 && draft.asides.length === 0

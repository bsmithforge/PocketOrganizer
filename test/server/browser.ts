// Uses the API the way a browser does, keeping cookies between requests.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Hono } from 'hono'
import { afterAll } from 'vitest'
import { z } from 'zod'
import { prepareSetup } from '../../src/server/actions/setup.ts'
import type { Database } from '../../src/server/data/database.ts'
import { places } from '../../src/server/data/folder.ts'
import { createSessions } from '../../src/server/data/sign-in.ts'
import { folderStorage } from '../../src/server/data/storage.ts'
import { folderThemes } from '../../src/server/data/themes.ts'
import { problems } from '../../src/server/routes/answers.ts'
import { createApp } from '../../src/server/routes/app.ts'
import { type Address, addressesOf, statusOf } from '../../src/server/routes/reference.ts'
import type { Tools } from '../../src/server/tools.ts'
import { startingAccess } from '../../src/shared/access.ts'

const root = mkdtempSync(join(tmpdir(), 'pocketorganizer-files-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const folders = new WeakMap<Tools, string>()
/** Where the files of these tools are kept. */
export const folderOf = (tools: Tools) => folders.get(tools)!

export function toolsFor(db: Database, address = ''): Tools {
  const folder = mkdtempSync(join(root, 'data-'))
  const tools = {
    db,
    sessions: createSessions(db, 's'.repeat(32), address),
    address,
    files: folderStorage(places(folder)),
    themes: folderThemes(places(folder).themes),
    openings: new Map(),
    undos: new Map(),
    mostUpload: 1024 * 1024,
    held: new Map(),
    mostImport: 4 * 1024 * 1024,
    imports: { reading: new Set<string>(), undos: new Map() },
  }
  folders.set(tools, folder)
  return tools
}

/** Compares every answer that the tests get with what the reference says about it. */
let known: { method: string; path: RegExp; about: Address }[] | undefined
function checkAnswer(app: Hono, method: string, path: string, status: number, json: unknown) {
  known ??= addressesOf(app).map(about => ({
    method: about.method,
    path: new RegExp(`^${about.path.replace(/:\w+/g, '[^/]+')}$`),
    about,
  }))
  const address = known.find(each => each.method === method && each.path.test(path.split('?')[0]!))?.about
  if (!address) return
  const isWell = status < 400
  if (isWell && status !== statusOf(address)) throw new Error(`${method} ${path} answered ${status}`)
  const shape = isWell ? address.gives : problems
  const result = shape?.safeParse(json)
  if (result?.error) throw new Error(`${method} ${path} isn't as described: ${z.prettifyError(result.error)}`)
  if (!shape && json !== undefined && !address.givesFile) throw new Error(`${method} ${path} should give nothing`)
}

export function openBrowser(app: Hono, from = '10.0.0.1') {
  const cookies = new Map<string, string>()

  async function ask(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const answer = await app.request(
      `/api/v1${path}`,
      {
        method,
        headers: { cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: from } } },
    )
    for (const line of answer.headers.getSetCookie()) {
      const [, name, value, rest] = /^([^=]+)=([^;]*)(.*)$/.exec(line)!
      if (/max-age=0/i.test(rest!)) cookies.delete(name!)
      else cookies.set(name!, value!)
    }
    const bytes = new Uint8Array(await answer.arrayBuffer())
    const text = new TextDecoder().decode(bytes)
    // A file, such as an entry as Markdown or a zip, is read as it is.
    const isJson = answer.headers.get('content-type')?.includes('json')
    // biome-ignore lint/suspicious/noExplicitAny: tests look at whatever arrives
    const json: any = text && isJson ? JSON.parse(text) : undefined
    checkAnswer(app, method, path, answer.status, json)
    const codes = (json?.errors ?? []).map((each: { code: string; field?: string }) =>
      each.field ? `${each.code} ${each.field}` : each.code,
    )
    return { status: answer.status, json, text, bytes, codes, headers: answer.headers }
  }

  return { ask, cookies }
}
export type Browser = ReturnType<typeof openBrowser>

export const password = 'a long password'
const inLink = ({ link }: { link: string }) => link.split('#')[1]!

/** An install that was just set up, and quick ways to add people to it. */
export async function setUpInstall(db: Database, proxies = 0) {
  const tools = toolsFor(db)
  const code = await prepareSetup(tools)
  const app = createApp(tools, '.', proxies)
  const owner = openBrowser(app)
  const account = { name: 'Sam', email: 'sam@example.com', password }
  await owner.ask('POST', '/setup', { ...account, code, place: 'Harbour', timeZone: 'Europe/Paris' })

  /** Invites someone and has them join. Returns their browser and ID. */
  async function add(name: string, access: object = startingAccess.viewer, by = owner) {
    const email = `${name.toLowerCase()}@example.com`
    const invited = await by.ask('POST', '/invitations', { email, access })
    if (invited.status !== 201) throw new Error(`Not invited: ${invited.codes}`)
    const browser = openBrowser(app)
    await browser.ask('POST', '/links/join', { token: inLink(invited.json), name, password })
    const session = await browser.ask('GET', '/session')
    return { ...browser, email, id: session.json.person.id as string }
  }
  return { app, tools, owner, add, inLink }
}

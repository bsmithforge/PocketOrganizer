// Starts and stops the app.

import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { clearOut } from './actions/activity.ts'
import { cleanFiles } from './actions/files.ts'
import { letGoOfAll } from './actions/held.ts'
import { trimHistory } from './actions/history.ts'
import { prepareSetup } from './actions/setup.ts'
import { emptyTrash } from './actions/trash.ts'
import { looksTemporary, openFolder } from './data/folder.ts'
import { secretChanged } from './data/install.ts'
import { createSessions } from './data/sign-in.ts'
import { startJobs } from './jobs.ts'
import { CannotRun, say } from './problem.ts'
import { createApp } from './routes/app.ts'
import type { Settings } from './settings.ts'
import type { Tools } from './tools.ts'

/** Long enough for a large file over a slow connection. */
const longestUpload = 60 * 60 * 1000

const isOwnComputer = (address: string) => /^(localhost|127\..*|\[::1\]|.*\.localhost)$/.test(new URL(address).hostname)

/** Starts everything. Returns the port, and a way to stop that lets open work finish. */
export async function start(settings: Settings, webFolder: string) {
  if (looksTemporary(settings.folder))
    say(
      `WARNING: ${settings.folder} is inside the container, so everything will be lost when the container is replaced. Attach a volume there.`,
    )
  if (settings.address.startsWith('http:') && !isOwnComputer(settings.address))
    say('WARNING: APP_URL starts with http, so passwords can be read on the way here. Use https if you can.')
  const folder = await openFolder(settings.folder, settings.secret)
  const { db, secret } = folder
  if (await secretChanged(db, secret))
    say("WARNING: The app secret isn't the one used before, so everyone has to sign in again.")

  for (const each of await folder.themes.problems()) say(`WARNING: ${each}`)

  const tools: Tools = {
    db,
    sessions: createSessions(db, secret, settings.address),
    address: settings.address,
    files: folder.files,
    themes: folder.themes,
    openings: new Map(),
    undos: new Map(),
    mostUpload: settings.mostUpload * 1024 * 1024,
    held: new Map(),
    mostImport: settings.mostImport * 1024 * 1024,
    imports: { reading: new Set<string>(), undos: new Map() },
  }
  const code = await prepareSetup(tools, settings.setupCode)
  const app = createApp(tools, webFolder, settings.proxies)
  const server = await new Promise<Server>((ready, failed) => {
    const server = serve(
      { fetch: app.fetch, port: settings.port, serverOptions: { requestTimeout: longestUpload } },
      () => ready(server),
    ) as Server
    server.once('error', failed)
  }).catch(async error => {
    await folder.close()
    throw error.code === 'EADDRINUSE'
      ? new CannotRun(`Port ${settings.port} is already in use. Stop the other program, or set PORT to another number.`)
      : error
  })
  const stopJobs = await startJobs(db, {
    empty_trash: emptyTrash(folder.files),
    clean_files: cleanFiles(folder.files),
    trim_history: trimHistory,
    clear_out: clearOut,
  })

  return {
    /** Claims a new install. Empty once it is set up. */
    code,
    port: (server.address() as AddressInfo).port,
    async stop() {
      const closed = new Promise(done => server.close(done))
      server.closeIdleConnections()
      await Promise.all([closed, stopJobs()])
      await letGoOfAll(tools)
      await folder.close()
    },
  }
}

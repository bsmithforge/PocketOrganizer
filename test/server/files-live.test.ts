// Files with a real server and real connections: what is cut off halfway, and what stays open.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as pause } from 'node:timers/promises'
import { expect, onTestFinished, test, vi } from 'vitest'
import { makeBackup, restoreBackup } from '../../src/server/backup.ts'
import { places } from '../../src/server/data/folder.ts'
import { start } from '../../src/server/start.ts'
import * as sample from './file-samples.ts'
import { temporaryFolder } from './temporary.ts'

vi.spyOn(console, 'log').mockImplementation(() => {})

// Never the same twice, because the connections that fetch keeps open belong to the earlier one.
let lastPort = 3921
async function freePort() {
  for (let port = lastPort + 1; port < 4100; port++) {
    lastPort = port
    const server = createServer()
    server.listen(port, '127.0.0.1')
    const result = await Promise.race([
      once(server, 'listening').then(() => true),
      once(server, 'error').then(() => false),
    ])
    if (result) {
      server.close()
      await once(server, 'close')
      return port
    }
  }
  throw new Error('No free port')
}

/** Starts the app for real on its own folder, with one person signed in. */
async function launch(folder = temporaryFolder(), mostUpload = 2) {
  const port = await freePort()
  const app = await start(
    { port, folder, address: '', secret: '', setupCode: '', proxies: 0, mostUpload, mostImport: 4 },
    '.',
  )
  let stopped = false
  const stop = async () => {
    if (!stopped) await app.stop()
    stopped = true
  }
  onTestFinished(stop)
  const base = `http://127.0.0.1:${port}/api/v1`
  let cookie = ''
  let type = ''
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const answer = await fetch(`${base}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), cookie, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const lines = answer.headers.getSetCookie().map(each => each.split(';')[0]!)
    if (lines.length) cookie = lines.join('; ')
    const text = await answer.text()
    return { status: answer.status, json: text ? JSON.parse(text) : undefined }
  }
  if (app.code) {
    const account = { name: 'Sam', email: 'sam@example.com', password: 'a long password' }
    const set = await call('POST', '/setup', { ...account, code: app.code, place: 'Harbour', timeZone: 'UTC' })
    expect(set.status).toBeLessThan(300)
    // Nobody can add files before there is something to put them in.
    const made = await call('POST', '/types', {
      ...{ name: 'Doc', plural: 'Docs', icon: 'star', color: 'green', private: false },
      fields: [
        { name: 'Name', kind: 'text', title: true },
        { name: 'Photos', kind: 'file', many: true },
      ],
    })
    expect(made.status).toBe(201)
    type = made.json.id
  }
  return {
    ...{ app, stop, port, folder, call, place: places(folder) },
    type: () => type,
    cookie: () => cookie,
    async add(name: string, data: Buffer) {
      const answer = await fetch(`${base}/files?name=${name}`, {
        method: 'POST',
        headers: { cookie },
        body: data as BodyInit,
      })
      return { status: answer.status, json: await answer.json() }
    },
    /** What the database says, without going through the app. */
    ask<T>(question: string) {
      const raw = new DatabaseSync(places(folder).database, { readOnly: true })
      try {
        return raw.prepare(question).all() as T[]
      } finally {
        raw.close()
      }
    },
  }
}
type Running = Awaited<ReturnType<typeof launch>>

/** A connection to the app that is written by hand. */
function socket(running: Running) {
  const connection = connect(running.port, '127.0.0.1')
  let received = ''
  connection.on('data', text => {
    received += text
  })
  connection.on('error', () => {})
  onTestFinished(() => {
    connection.destroy()
  })
  return {
    connection,
    received: () => received,
    write: (text: string | Buffer) => new Promise<void>(done => connection.write(text, () => done())),
    head: (method: string, path: string, headers: Record<string, string> = {}) =>
      `${method} /api/v1${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: ${running.cookie()}\r\n${Object.entries(headers)
        .map(([name, value]) => `${name}: ${value}\r\n`)
        .join('')}\r\n`,
    async until(words: string, most = 3000) {
      const end = Date.now() + most
      while (!received.includes(words)) {
        if (Date.now() > end) throw new Error(`Never got "${words}", got: ${received.slice(0, 300)}`)
        await pause(10)
      }
    },
  }
}

const folderFiles = (running: Running) =>
  existsSync(running.place.files)
    ? readdirSync(running.place.files, { recursive: true, withFileTypes: true }).filter(each => each.isFile())
    : []
const nothingStays = async (running: Running) => {
  // The app notices that the connection is gone, and cleans up, soon after.
  const end = Date.now() + 3000
  while (readdirSync(running.place.uploads).length && Date.now() < end) await pause(20)
  expect(readdirSync(running.place.uploads)).toEqual([])
  expect(running.ask('select id from files')).toEqual([])
  expect(folderFiles(running)).toEqual([])
}
const openFiles = () => readdirSync(existsSync('/proc/self/fd') ? '/proc/self/fd' : '/dev/fd').length

test('an upload that is cut off halfway leaves nothing behind, and the next one works', async () => {
  const running = await launch()
  const body = Buffer.alloc(100_000, 97)
  const ways: Record<string, (each: ReturnType<typeof socket>) => Promise<void>> = {
    'with its length, destroyed': async each => {
      await each.write(each.head('POST', '/files?name=a.bin', { 'content-length': '1000000' }))
      await each.write(body)
      await pause(100)
      each.connection.destroy()
    },
    'with its length, closed politely': async each => {
      await each.write(each.head('POST', '/files?name=a.bin', { 'content-length': '1000000' }))
      await each.write(body)
      await pause(100)
      each.connection.end()
    },
    'in pieces, without the end': async each => {
      await each.write(each.head('POST', '/files?name=a.bin', { 'transfer-encoding': 'chunked' }))
      await each.write(`${body.length.toString(16)}\r\n`)
      await each.write(body)
      await each.write('\r\n')
      await pause(100)
      each.connection.destroy()
    },
    'in pieces, halfway through a piece': async each => {
      await each.write(each.head('POST', '/files?name=a.bin', { 'transfer-encoding': 'chunked' }))
      await each.write(`${(body.length * 2).toString(16)}\r\n`)
      await each.write(body)
      await pause(100)
      each.connection.destroy()
    },
    'before anything of it': async each => {
      await each.write(each.head('POST', '/files?name=a.bin', { 'content-length': '1000000' }))
      await pause(100)
      each.connection.destroy()
    },
  }
  for (const [way, cut] of Object.entries(ways)) {
    await cut(socket(running))
    await nothingStays(running)
    expect(await running.call('GET', '/session').then(each => each.status), way).toBe(200)
  }
  const fine = await running.add('after.bin', body)
  expect(fine.status).toBe(201)
  expect(running.ask('select name from files')).toEqual([{ name: 'after.bin' }])
})

test('an upload that is slow, and arrives in pieces, is kept whole', async () => {
  const running = await launch()
  const picture = sample.jpeg({ width: 50, height: 40, padding: 30_000 })
  const each = socket(running)
  await each.write(each.head('POST', '/files?name=slow.jpg', { 'content-length': String(picture.length) }))
  for (let at = 0; at < picture.length; at += 7000) {
    await each.write(picture.subarray(at, at + 7000))
    await pause(30)
  }
  await each.until('201 Created')
  const [row] = running.ask<{ id: string; size: number; hash: string }>('select id, size, hash from files')
  expect(row!.size).toBe(picture.length)
  expect(row!.hash).toBe(createHash('sha256').update(picture).digest('hex'))
  expect(readFileSync(`${running.place.files}/${row!.id.slice(-2)}/${row!.id}`)).toEqual(picture)
})

test('an upload that is too large is refused at once, with or without saying its length', async () => {
  const running = await launch()
  const one = socket(running)
  await one.write(one.head('POST', '/files?name=a.bin', { 'content-length': String(5 * 1024 * 1024) }))
  await one.until('413 Payload Too Large')
  await one.until('"too_large"')
  expect(one.received()).toContain('"most":2')

  const two = socket(running)
  await two.write(two.head('POST', '/files?name=a.bin', { 'transfer-encoding': 'chunked' }))
  const piece = Buffer.alloc(512 * 1024, 97)
  try {
    for (let i = 0; i < 8 && !two.received().includes('413'); i++) {
      await two.write(`${piece.length.toString(16)}\r\n`)
      await two.write(piece)
      await two.write('\r\n')
      await pause(20)
    }
  } catch {}
  await two.until('413 Payload Too Large')
  await nothingStays(running)
})

test('looking at a file, asking about it, or giving up on it halfway leaves nothing open', async () => {
  const running = await launch(temporaryFolder(), 5)
  const _type = await running.call('POST', '/types', {
    ...{ name: 'Doc', plural: 'Docs', icon: 'star', color: 'green', private: false },
    fields: [
      { name: 'Name', kind: 'text', title: true },
      { name: 'Photos', kind: 'file', many: true },
    ],
  })
  const big = Buffer.concat([sample.mp3(), Buffer.alloc(3 * 1024 * 1024, 7)])
  const added = await running.add('big.mp3', big)
  expect(added.status).toBe(201)
  const id = added.json.id as string
  const entry = await running.call('POST', '/entries', { type: running.type(), values: { name: 'One', photos: [id] } })
  expect(entry.status).toBe(201)
  const address = `/files/${id}/content`

  const visit = async (method: string, headers: Record<string, string>, readFor: number, how: 'destroy' | 'end') => {
    const each = socket(running)
    await each.write(each.head(method, address, { ...headers, connection: 'close' }))
    await each.until('HTTP/1.1')
    await pause(readFor)
    if (how === 'destroy') each.connection.destroy()
    else each.connection.end()
    await pause(5)
  }
  // The first ones open the pool of whatever the app keeps ready.
  await visit('HEAD', {}, 10, 'destroy')
  await pause(300)
  const before = openFiles()
  for (let i = 0; i < 40; i++) await visit('HEAD', {}, 5, i % 2 ? 'destroy' : 'end')
  for (let i = 0; i < 40; i++) await visit('GET', i % 3 ? {} : { range: 'bytes=1000-' }, 5, i % 2 ? 'destroy' : 'end')
  const gone = Date.now() + 5000
  while (openFiles() > before + 2 && Date.now() < gone) await pause(50)
  expect(openFiles()).toBeLessThanOrEqual(before + 2)

  // Everything still works, and all of it comes when it is asked for.
  const whole = await fetch(`http://127.0.0.1:${running.port}/api/v1${address}`, {
    headers: { cookie: running.cookie() },
  })
  expect(Buffer.from(await whole.arrayBuffer())).toEqual(big)
})

test('a backup made while files are added has them, and restoring it brings them back', async () => {
  const running = await launch(temporaryFolder(), 3)
  const pictures = Array.from({ length: 12 }, (_, i) => sample.png(i + 1, 2))
  const first = await running.add('first.png', pictures[0]!)
  expect(first.status).toBe(201)
  let adding = true
  const busy = (async () => {
    for (const [i, each] of pictures.entries()) {
      if (!adding) break
      await running.add(`more-${i}.png`, each)
    }
  })()
  const backup = await makeBackup(running.folder)
  adding = false
  await busy
  expect(readdirSync(backup).sort()).toEqual(['database.db', 'files', 'secret', 'themes'])
  await running.stop()

  const elsewhere = temporaryFolder()
  await restoreBackup(elsewhere, backup)
  const restored = await launch(elsewhere, 3)
  const found = restored.ask<{ id: string; hash: string; size: number; name: string }>(
    'select id, hash, size, name from files',
  )
  expect(found.length).toBeGreaterThanOrEqual(1)
  expect(found.map(each => each.name)).toContain('first.png')
  for (const each of found) {
    const kept = readFileSync(`${restored.place.files}/${each.id.slice(-2)}/${each.id}`)
    expect([each.name, kept.length]).toEqual([each.name, each.size])
    expect(createHash('sha256').update(kept).digest('hex')).toBe(each.hash)
  }
  expect(readdirSync(restored.place.uploads)).toEqual([])
})

test('what was still arriving when the app stopped is gone when it starts again', async () => {
  const running = await launch()
  const kept = await running.add('kept.png', sample.png())
  await running.stop()
  writeFileSync(`${running.place.uploads}/half-done`, 'x'.repeat(1000))
  const again = await launch(running.folder)
  expect(readdirSync(again.place.uploads)).toEqual([])
  expect(again.ask('select id from files')).toEqual([{ id: kept.json.id }])
  expect(folderFiles(again)).toHaveLength(1)
})

test('a backup made by another program while files are deleted still has every file that its database knows', async () => {
  const running = await launch(temporaryFolder(), 3)
  const added = []
  for (let i = 0; i < 150; i++) added.push((await running.add(`f${i}.bin`, Buffer.alloc(40_000, i))).json.id as string)
  const child = spawn(process.execPath, ['src/server/main.ts', 'backup'], {
    env: { PATH: process.env.PATH!, DATA_DIR: running.folder },
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', text => {
      output += text
    })
  const ended = once(child, 'exit')
  onTestFinished(() => {
    child.kill('SIGKILL')
  })
  for (const id of added) await running.call('POST', `/files/${id}/delete-for-good`)
  expect((await ended)[0], output).toBe(0)
  const backup = /Backup saved in (\S+)/.exec(output)![1]!
  const raw = new DatabaseSync(`${backup}/database.db`, { readOnly: true })
  const known = raw.prepare('select id from files').all() as { id: string }[]
  raw.close()
  const missing = known.filter(each => !existsSync(`${backup}/files/${each.id.slice(-2)}/${each.id}`))
  expect(missing, 'files that the backup knows of but does not have').toEqual([])
})

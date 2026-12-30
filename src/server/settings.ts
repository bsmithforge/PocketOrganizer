// Reads the environment. Every problem is reported at once, so nobody fixes them one by one.

import { resolve } from 'node:path'
import { CannotRun } from './problem.ts'

export interface Settings {
  port: number
  /** Where the database, uploads and backups live. */
  folder: string
  /** The public address. Empty until someone sets it. */
  address: string
  /** Protects sessions and stored keys. Empty means it is kept in the data folder. */
  secret: string
  /** Claims a new install. Empty means one is made up and shown in the log. */
  setupCode: string
  /** How many proxies stand in front of the app. */
  proxies: number
  /** The most that one file can have, in megabytes. */
  mostUpload: number
  /** The most that files, a folder or a zip brought in at once can have, in megabytes. */
  mostImport: number
}

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const problems: string[] = []
  /** An empty setting counts as missing, because Compose files often pass empty ones. */
  function read(name: string, otherwise: string, valid: (value: string) => boolean, advice: string) {
    const value = env[name]?.trim() || otherwise
    if (value !== otherwise && !valid(value)) problems.push(`${name} ${advice}`)
    return value
  }

  const settings: Settings = {
    port: Number(
      read(
        'PORT',
        '3000',
        value => /^\d+$/.test(value) && Number(value) <= 65535,
        'must be a number up to 65535, such as 3000.',
      ),
    ),
    folder: resolve(read('DATA_DIR', 'data', () => true, '')),
    address: read(
      'APP_URL',
      '',
      isSite,
      'must be a web address without a path, such as https://things.example.com.',
    ).replace(/\/$/, ''),
    secret: read('APP_SECRET', '', value => value.length >= 32, 'must have at least 32 characters.'),
    setupCode: read('SETUP_CODE', '', value => value.length >= 8, 'must have at least 8 characters.'),
    proxies: Number(
      read(
        'TRUSTED_PROXIES',
        '0',
        value => /^\d$/.test(value),
        'must be the number of proxies in front of PocketOrganizer, usually 1.',
      ),
    ),
    mostUpload: Number(
      read(
        'MAX_UPLOAD_MB',
        '25',
        value => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 2000,
        'must be a number of megabytes from 1 to 2000, such as 100.',
      ),
    ),
    mostImport: Number(
      read(
        'MAX_IMPORT_MB',
        '500',
        value => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 20000,
        'must be a number of megabytes from 1 to 20000, such as 1000.',
      ),
    ),
  }
  read(
    'DATABASE_URL',
    '',
    () => false,
    "isn't supported yet. PocketOrganizer uses its built-in database, so remove this setting.",
  )

  if (problems.length)
    throw new CannotRun(`These settings need fixing:\n${problems.map(each => `  - ${each}`).join('\n')}`)
  return settings
}

function isSite(value: string) {
  const url = URL.parse(value)
  return url !== null && /^https?:$/.test(url.protocol) && url.pathname === '/' && !url.search && !url.hash
}

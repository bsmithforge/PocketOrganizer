import { expect, test } from 'vitest'
import { readSettings } from '../../src/server/settings.ts'

test('works without any settings, or with empty ones', () => {
  const folder = `${process.cwd()}/data`
  const expected = {
    port: 3000,
    folder,
    address: '',
    secret: '',
    setupCode: '',
    proxies: 0,
    mostUpload: 25,
    mostImport: 500,
  }
  expect(readSettings({})).toEqual(expected)
  expect(readSettings({ PORT: '', APP_URL: ' ', DATABASE_URL: '' })).toEqual(expected)
})

test('reads every setting', () => {
  const secret = 'x'.repeat(32)
  const env = { PORT: '80', DATA_DIR: '/data', APP_URL: 'https://a.example/', APP_SECRET: secret }
  expect(
    readSettings({
      ...env,
      SETUP_CODE: 'open sesame',
      TRUSTED_PROXIES: '2',
      MAX_UPLOAD_MB: '100',
      MAX_IMPORT_MB: '900',
    }),
  ).toEqual({
    port: 80,
    folder: '/data',
    address: 'https://a.example',
    secret,
    setupCode: 'open sesame',
    proxies: 2,
    mostUpload: 100,
    mostImport: 900,
  })
})

test('reports every problem together, without showing the secret', () => {
  const bad = () =>
    readSettings({
      PORT: '99999',
      APP_URL: 'a.example',
      APP_SECRET: 'short',
      SETUP_CODE: '1234',
      TRUSTED_PROXIES: 'yes',
      MAX_UPLOAD_MB: 'lots',
      MAX_IMPORT_MB: '0',
      DATABASE_URL: 'postgres://x',
    })
  for (const name of [
    'PORT',
    'APP_URL',
    'APP_SECRET',
    'SETUP_CODE',
    'TRUSTED_PROXIES',
    'MAX_UPLOAD_MB',
    'MAX_IMPORT_MB',
    'DATABASE_URL',
  ])
    expect(bad).toThrow(`- ${name} `)
  expect(bad).not.toThrow('- APP_SECRET short')
  for (const address of ['ftp://a.example', 'https://a.example/path', 'https://a.example/?q'])
    expect(() => readSettings({ APP_URL: address })).toThrow('APP_URL')
})

test('takes from 1 to 2000 megabytes for a file', () => {
  for (const [given, most] of [
    ['1', 1],
    ['25', 25],
    ['2000', 2000],
    [' 7 ', 7],
    ['', 25],
  ] as const)
    expect(readSettings({ MAX_UPLOAD_MB: given }).mostUpload, given).toBe(most)
  for (const bad of ['0', '2001', '-5', '1.5', '1e3', '10 MB', 'many', '0x10', '+5', '00000000001000000000'])
    expect(() => readSettings({ MAX_UPLOAD_MB: bad }), bad).toThrow('MAX_UPLOAD_MB')
})

test('takes from 1 to 20000 megabytes for what is brought in at once', () => {
  for (const [given, most] of [
    ['1', 1],
    ['', 500],
    ['20000', 20000],
  ] as const)
    expect(readSettings({ MAX_IMPORT_MB: given }).mostImport, given).toBe(most)
  for (const bad of ['0', '20001', '1.5', '500 MB'])
    expect(() => readSettings({ MAX_IMPORT_MB: bad }), bad).toThrow('MAX_IMPORT_MB')
})

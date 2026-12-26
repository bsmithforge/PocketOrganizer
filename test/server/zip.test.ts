import { randomBytes } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { openZip, type Zip, type ZipLimits, zipLimits } from '../../src/server/zip/read.ts'
import { Refused } from '../../src/shared/errors.ts'
import { inMemory, type RawItem, rawZip } from './zip-making.ts'

const limits = zipLimits(25 * 1024 * 1024)
const open = (bytes: Buffer, given: ZipLimits = limits) => openZip(inMemory(bytes), given)

/** The problems a zip is refused with, as code, path and words. */
async function refusals(bytes: Buffer, given?: ZipLimits) {
  try {
    await open(bytes, given)
  } catch (error) {
    if (error instanceof Refused) return error.problems.map(each => `${each.code} ${each.message}`)
    throw error
  }
  throw new Error('It was read.')
}
const refusalsOf = (items: RawItem[], given?: ZipLimits) => refusals(rawZip(items), given)
const note = (name: string, text = 'A note.'): RawItem => ({ name, data: Buffer.from(text) })

async function readAll(zip: Zip) {
  return Object.fromEntries(await Promise.all(zip.files.map(async file => [file.path, String(await zip.read(file))])))
}
async function streamed(zip: Zip, path: string) {
  const parts: Buffer[] = []
  for await (const bytes of zip.stream(zip.files.find(each => each.path === path)!)) parts.push(bytes)
  return Buffer.concat(parts)
}

describe('a zip', () => {
  test('gives its files and folders, also folders that are only part of a path', async () => {
    const zip = await open(rawZip([{ name: 'docs/', method: 0 }, note('docs/a.md'), note('docs/pics/b.md', 'B')]))
    expect(zip.files).toEqual([
      { path: 'docs/a.md', size: 7 },
      { path: 'docs/pics/b.md', size: 1 },
    ])
    expect(zip.folders).toEqual(['docs', 'docs/pics'])
    expect(await readAll(zip)).toEqual({ 'docs/a.md': 'A note.', 'docs/pics/b.md': 'B' })
    expect(String(await streamed(zip, 'docs/a.md'))).toBe('A note.')
  })

  test('can end with a comment', async () => {
    const zip = await open(rawZip([note('a.md')], { comment: 'Made by hand' }))
    expect(await readAll(zip)).toEqual({ 'a.md': 'A note.' })
  })

  test('leaves out what a Mac adds beside each file', async () => {
    const zip = await open(rawZip([note('a.md'), { name: '__MACOSX/', method: 0 }, note('__MACOSX/._a.md', 'x')]))
    expect(zip.files.map(each => each.path)).toEqual(['a.md'])
    expect(zip.folders).toEqual([])
  })

  test('lists a zip inside it as a file, without opening it', async () => {
    const inner = rawZip([note('../outside.md')])
    const zip = await open(rawZip([{ name: 'old.zip', data: inner, method: 0 }]))
    expect(zip.files).toEqual([{ path: 'old.zip', size: inner.length }])
  })

  test('reads names in the oldest encoding, and the UTF-8 name some tools write beside one', async () => {
    // What Windows Explorer writes for "café.md": CP437, made on Windows, and not saying it is UTF-8.
    const windows = { name: Buffer.from([0x63, 0x61, 0x66, 0x82, 0x2e, 0x6d, 0x64]), madeOn: 0, attributes: 0x20 }
    expect((await open(rawZip([{ ...windows, data: Buffer.from('x') }]))).files[0]!.path).toBe('café.md')
    const old = Buffer.from([0x63, 0x61, 0x66, 0x82, 0x2e, 0x6d, 0x64])
    const unicode = Buffer.concat([Buffer.from([1]), Buffer.alloc(4), Buffer.from('café.md')])
    unicode.writeUInt32LE((await import('node:zlib')).crc32(old), 1)
    const header = Buffer.alloc(4)
    header.writeUInt16LE(0x7075, 0)
    header.writeUInt16LE(unicode.length, 2)
    const named = rawZip([
      { name: Buffer.from('caf_.md'), extra: Buffer.concat([header, unicode]), data: Buffer.from('x') },
    ])
    // The check is of another name, so the UTF-8 name isn't this one's.
    expect((await open(named)).files[0]!.path).toBe('caf_.md')
    const right = Buffer.concat([header, unicode])
    expect((await open(rawZip([{ name: old, extra: right, data: Buffer.from('x') }]))).files[0]!.path).toBe('café.md')
  })

  test('reads UTF-8 names that don’t say so, as a Mac writes them, in the composed form', async () => {
    const zip = await open(rawZip([{ name: Buffer.from('cafe\u0301.md'), data: Buffer.from('x') }]))
    expect(zip.files[0]!.path).toBe('café.md')
  })
})

describe('a zip is refused', () => {
  test('when it isn’t one, or is cut short', async () => {
    expect(await refusals(Buffer.from('Just some words, in a file named .zip'))).toEqual([
      'zip_damaged This isn’t a zip, or it is damaged.',
    ])
    expect(await refusals(Buffer.alloc(0))).toEqual(['zip_damaged This isn’t a zip, or it is damaged.'])
    const whole = rawZip([note('a.md')])
    expect(await refusals(whole.subarray(0, whole.length - 5))).toEqual([
      'zip_damaged This isn’t a zip, or it is damaged.',
    ])
  })

  test('when it is split into parts', async () => {
    expect(await refusals(rawZip([note('a.md')], { disk: 1 }))).toEqual([
      'zip_unreadable This zip is split into parts. Make it one zip first.',
    ])
  })

  test('with too many files', async () => {
    expect(await refusalsOf([note('a.md'), note('b.md'), note('c.md')], { ...limits, files: 2 })).toEqual([
      'too_large A zip can hold up to 2 files and folders.',
    ])
  })

  test.each([
    ['/etc/passwd', 'starts at the top of a disk, outside the zip.'],
    ['C:/Windows/win.ini', 'starts at the top of a disk, outside the zip.'],
    ['../outside.md', 'leads outside the zip.'],
    ['docs/../../outside.md', 'leads outside the zip.'],
    ['docs\\..\\outside.md', 'has a backslash, which some computers read as a folder.'],
    ['docs//a.md', 'has a folder with no name.'],
    ['./a.md', 'has a folder with no name.'],
    [`${'a'.repeat(256)}.md`, 'has a name longer than computers allow.'],
    [`${'d/'.repeat(21)}a.md`, 'is more than 20 folders deep.'],
  ])('with the path %s', async (name, why) => {
    expect(await refusalsOf([note(name)])).toEqual([`zip_unsafe “${name}” ${why}`])
  })

  test('with a character that can’t be shown, or that turns words around', async () => {
    expect(await refusalsOf([note('bell\u0007.md'), note('photo\u202egpj.md')])).toEqual([
      'zip_unsafe “bell\uFFFD.md” has a character in its name that can’t be shown.',
      'zip_unsafe “photo\uFFFDgpj.md” has a character in its name that can’t be shown.',
    ])
  })

  test('with a link, or anything else that isn’t a file or a folder', async () => {
    const link = { name: 'cover.jpg', data: Buffer.from('/etc/passwd'), method: 0, attributes: (0o120777 << 16) >>> 0 }
    const pipe = { name: 'pipe', method: 0, attributes: (0o010644 << 16) >>> 0 }
    expect(await refusalsOf([link, pipe])).toEqual([
      'zip_unsafe “cover.jpg” is a link to somewhere else, not a file.',
      'zip_unsafe “pipe” isn’t a file or a folder.',
    ])
    // Windows has no links in zips, and keeps something else in those bits.
    expect((await open(rawZip([{ ...link, madeOn: 0 }]))).files).toHaveLength(1)
  })

  test('when a file is locked, or packed in a way that isn’t read', async () => {
    expect(
      await refusalsOf([
        { ...note('a.md'), flags: 0x0801 },
        { ...note('b.md'), method: 12 },
      ]),
    ).toEqual([
      'zip_unreadable “a.md” is locked with a password. Zip it again without one.',
      'zip_unreadable “b.md” is packed in a way PocketOrganizer can’t read. Zip it again with your computer’s own zip.',
    ])
  })

  test('with a file larger than allowed', async () => {
    const most = { ...limits, markdown: 10, other: 20 }
    expect(
      await refusalsOf(
        [note('a.md', 'x'.repeat(11)), note('b.jpg', 'x'.repeat(21)), note('c.md', 'x'.repeat(10))],
        most,
      ),
    ).toEqual([
      'too_large “a.md” is larger than 0 MB, the most for a Markdown file.',
      'too_large “b.jpg” is larger than 0 MB, the most for a file.',
    ])
    expect(await refusalsOf([note('big.md', 'x'.repeat(1024 * 1024 + 1))])).toEqual([
      'too_large “big.md” is larger than 1 MB, the most for a Markdown file.',
    ])
  })

  test('when it says it unpacks to much more than it could, or than a folder would', async () => {
    const packed = deflateRawSync(Buffer.alloc(1000))
    expect(await refusalsOf([{ name: 'a.jpg', data: Buffer.alloc(1000), size: 10_000_000 }])).toEqual([
      'zip_damaged “a.jpg” is damaged in this zip.',
    ])
    expect(packed.length * 1100 < 10_000_000).toBe(true)
    // Each could be, but together they are more than 100 MB.
    const each = { data: randomBytes(60_000) }
    const two = [
      { ...each, name: 'a.bin', size: 60 * 1024 * 1024 },
      { ...each, name: 'b.bin', size: 60 * 1024 * 1024 },
    ]
    expect(await refusalsOf(two, { ...limits, other: 100 * 1024 * 1024 })).toEqual([
      'too_large This zip unpacks to more than 100 MB, much more than a folder of files would.',
    ])
  })

  test('when a file is packed much larger than it unpacks to', async () => {
    const padded = Buffer.concat([deflateRawSync(Buffer.from('x'), { finishFlush: 2 }), Buffer.alloc(5000)])
    expect(await refusalsOf([{ name: 'a.md', data: Buffer.from('x'), bytes: padded }])).toEqual([
      'zip_damaged “a.md” is damaged in this zip.',
    ])
  })

  test('when a file stored as it is has another size than its data', async () => {
    expect(await refusalsOf([{ name: 'a.md', data: Buffer.from('abc'), method: 0, size: 5 }])).toEqual([
      'zip_damaged “a.md” is damaged in this zip.',
    ])
  })

  test('when files overlap, as a zip bomb’s do', async () => {
    expect(await refusalsOf([note('a.md'), { ...note('b.md'), offset: 0 }])).toEqual([
      'zip_damaged “a.md” is damaged in this zip.',
    ])
    expect(await refusalsOf([{ ...note('a.md'), offset: 999_999 }])).toEqual([
      'zip_damaged “a.md” is damaged in this zip.',
    ])
  })

  test('with two names that are one on many computers', async () => {
    expect(
      await refusalsOf([
        note('Notes.md'),
        note('notes.md'),
        note('café.md'),
        { name: Buffer.from('cafe\u0301.md'), data: Buffer.from('x') },
        note('twice.md'),
        note('twice.md'),
      ]),
    ).toEqual([
      'zip_unsafe “notes.md” and “Notes.md” would be one file on many computers.',
      'zip_unsafe “café.md” and “café.md” would be one file on many computers.',
      'zip_unsafe “twice.md” is in this zip twice.',
    ])
    expect(await refusalsOf([note('Photos/a.jpg'), note('photos/b.jpg')])).toEqual([
      'zip_unsafe “photos” and “Photos” would be one folder on many computers.',
    ])
  })

  test('with a file and a folder of one name', async () => {
    expect(await refusalsOf([note('notes'), note('notes/a.md')])).toEqual([
      'zip_unsafe “notes” is both a file and a folder.',
    ])
    expect(await refusalsOf([{ name: 'Notes/', method: 0 }, note('notes')])).toEqual([
      'zip_unsafe “notes” is both a file and a folder.',
    ])
  })

  test('when a name doesn’t fit the encoding it says it has', async () => {
    expect(await refusalsOf([{ name: Buffer.from([0x61, 0xff, 0x2e, 0x6d, 0x64]), flags: 0x0800 }])).toEqual([
      'zip_damaged A name in this zip isn’t written as it says.',
    ])
  })

  test('with every reason at once', async () => {
    expect(await refusalsOf([note('../a.md'), note('b.md'), { ...note('c.md'), flags: 0x0801 }])).toHaveLength(2)
  })
})

describe('a file is refused when it is read', () => {
  const lying = (data: string, said: Partial<RawItem>) => rawZip([{ name: 'a.md', data: Buffer.from(data), ...said }])

  test.each([
    ['unpacks to more than it says', { size: 3 }],
    ['unpacks to less than it says', { size: 9 }],
    ['doesn’t match its check', { crc: 1 }],
  ])('when it %s', async (_, said) => {
    const zip = await open(lying('A note.', said))
    await expect(zip.read(zip.files[0]!)).rejects.toThrow('“a.md” is damaged in this zip.')
    await expect(streamed(zip, 'a.md')).rejects.toThrow('“a.md” is damaged in this zip.')
  })

  test('when what it holds isn’t packed as it says', async () => {
    const zip = await open(
      rawZip([{ name: 'a.md', data: Buffer.from('A note.'), bytes: Buffer.from([0xff, 0xff, 0xff]) }]),
    )
    await expect(zip.read(zip.files[0]!)).rejects.toThrow(Refused)
    await expect(streamed(zip, 'a.md')).rejects.toThrow(Refused)
  })
})

// The shape of every answer, for the reference. The compiler checks them against the types that the
// code uses, and the tests compare them with real answers.

import { z } from 'zod'
import { levels } from '../../shared/access.ts'
import type { ActivityItem } from '../../shared/activity.ts'
import { subjects, told } from '../../shared/activity.ts'
import type { FileCell, FileChange, FileItem, FilePreview, FileSaved, FileUnknown } from '../../shared/as-file.ts'
import type { Look, Settings } from '../../shared/brand.ts'
import type { CalendarItem, CalendarPage, ToSend } from '../../shared/calendar.ts'
import type {
  Entry,
  Last,
  LinkBack,
  Linked,
  ListedEntry,
  Opening,
  Outcome,
  SearchResult,
  SentOutcome,
  Trace,
} from '../../shared/entries.ts'
import { errorCodes } from '../../shared/errors.ts'
import type { FileDetails, FileInfo } from '../../shared/files.ts'
import type { History, Version, VersionItem } from '../../shared/history.ts'
import { changes, type Home, type RecentChange, type Widget } from '../../shared/home.ts'
import type {
  ImportCard,
  ImportCards,
  ImportDone,
  ImportPreview,
  ImportSuggested,
  ImportType,
} from '../../shared/imports.ts'
import type { Languages } from '../../shared/languages.ts'
import type { Log, LogItem } from '../../shared/log.ts'
import type { Invitation, LinkPurpose, Member, NewLink, Session } from '../../shared/people.ts'
import type { Channel, Copy, Grid, Post, Release, Send } from '../../shared/sending.ts'
import type { Story, StoryItem } from '../../shared/story.ts'
import type { Theme } from '../../shared/themes.ts'
import { type Conversion, type EntryType, type Field, languageLayouts } from '../../shared/types.ts'
import {
  type Board,
  displays,
  type EntryList,
  type ExtraPart,
  type MadeBoard,
  type Shape,
  type View,
} from '../../shared/views.ts'
import { access, kind, test } from './shapes.ts'

/** Gives a shape a name in the reference, and has the compiler compare it with the type of that name. */
const named =
  <T>() =>
  <S extends z.ZodType<T>>(id: string, shape: T extends z.output<S> ? S : never) =>
    shape.meta({ id }) as S

const id = z.string()
const text = z.string()
const count = z.number().int()
const time = z.string().describe('A moment, such as 2026-12-15T19:30:12.000Z')
const when = z.string().describe('A moment, or only a day such as 2026-12-15')
const marker = z.number().int().describe('Goes up with each change. Send it back when changing this')
const translations = z
  .record(text, z.record(text, text))
  .describe('What it says in other languages, by the code of each, then by part')
  .meta({ id: 'Translations' })
const by = z.strictObject({ id, name: text }).meta({ id: 'Person' })
const trace = named<Trace>()('Trace', z.strictObject({ at: time, by }))
const value = z.unknown().describe('Depends on the kind of field')
const values = z
  .record(z.string(), z.unknown())
  .describe(
    "Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words",
  )

/** A list, of which "next" says where it goes on. */
export const listOf = <S extends z.ZodType>(item: S) =>
  z.strictObject({
    items: z.array(item),
    next: text.nullable().describe('Ask again with this as "after" for the rest. Null at the end'),
  })

const problem = z
  .strictObject({
    code: z.enum(Object.keys(errorCodes) as [keyof typeof errorCodes]).meta({ id: 'ErrorCode' }),
    message: text.describe('A plain sentence for people'),
    field: text.optional().describe('Where the problem is, such as "fields.2.name"'),
    least: z.number().optional(),
    most: z.number().optional(),
    minutes: z.number().optional().describe('How long to wait'),
    line: z.number().int().optional().describe('The line of a file that it is about, counting from 1'),
  })
  .meta({ id: 'Problem' })
export const problems = z.strictObject({ errors: z.array(problem) }).meta({ id: 'Problems' })

export const outcome = named<Outcome>()(
  'Outcome',
  z.strictObject({
    done: z.array(id).describe('The entries that changed, or already were as asked'),
    failed: z
      .array(z.strictObject({ id, problems: z.array(problem) }))
      .describe('Those that stayed as they were, and why. Each is as it would have been for that entry alone'),
  }),
)

export const sentOutcome = named<SentOutcome>()(
  'SentOutcome',
  z.strictObject({
    done: z.array(id).describe('The entries that were marked sent'),
    failed: z
      .array(z.strictObject({ id, problems: z.array(problem) }))
      .describe('Those that stayed as they were, and why. Each is as it would have been for that entry alone'),
    sends: z
      .array(
        z.strictObject({
          id: id.describe('The send, to take it back'),
          entry: id,
          missing: z.array(z.strictObject({ id, name: text })).describe('The required fields that were empty'),
        }),
      )
      .describe('What was recorded for each entry that was marked sent'),
  }),
)

export const linked = named<Linked>()(
  'Linked',
  z.strictObject({ id, type: id.describe('The ID of its type'), title: text, trashed: z.boolean() }),
)
const last = named<Last>()(
  'Last',
  z.strictObject({
    at: when,
    by,
    writer: text.optional().describe('Who wrote it, as a file brought in from elsewhere names them'),
    count: count.describe('How many there are altogether'),
  }),
)

const file = {
  id,
  name: text,
  type: text.describe('What its content is, such as "image/jpeg"'),
  size: count.describe('In bytes'),
  width: count.optional(),
  height: count.optional(),
  description: text,
  translations,
  added: trace,
}
export const fileInfo = named<FileInfo>()('File', z.strictObject(file))
export const fileDetails = named<FileDetails>()(
  'FileDetails',
  z.strictObject({
    ...file,
    uses: z
      .array(
        z.strictObject({
          ...linked.shape,
          fields: z.array(text),
          inNotes: z.boolean(),
          isPast: z.boolean().describe('Only an earlier version still has the file'),
        }),
      )
      .describe('Up to 50 of the entries that use it'),
    entries: count.describe("How many of the entries you can see use it. Others aren't counted"),
    canChange: z.boolean(),
    canDelete: z.boolean(),
  }),
)

const field = named<Field>()(
  'Field',
  z.strictObject({
    id,
    key: text.describe('Its name in files and here'),
    name: text,
    kind,
    title: z.boolean().describe('The one field that names an entry'),
    help: text,
    required: z.boolean(),
    steps: z.boolean().optional().describe('Show a single choice as steps on each entry'),
    inList: z.boolean().describe('A starting column in lists'),
    hidden: z.boolean().describe('Removed from entries, with its values kept'),
    running: z.boolean().optional().describe('Each new value is added with its date'),
    perLanguage: z.boolean().describe('Whether each language has its own value'),
    shared: z.boolean().describe('Whether it goes out with what is sent'),
    default: z.unknown().optional().describe('What a new entry starts with'),
    options: z.array(z.strictObject({ id, name: text, hidden: z.boolean() })).optional(),
    unit: text.optional(),
    to: z.array(id).optional().describe('The types a link can point to. Empty means any'),
    many: z.boolean().optional(),
  }),
)
export const entryType = named<EntryType>()(
  'Type',
  z.strictObject({
    id,
    key: text,
    name: text,
    plural: text,
    icon: text,
    color: text,
    private: z.boolean(),
    fields: z.array(field),
    guidance: text,
    languages: z.boolean().describe('Whether its entries are written in several languages'),
    language: text.describe('The code of the language it is written in first'),
    sending: z.boolean().describe('Whether its entries are sent somewhere, with a grid of where each one goes'),
    channels: z
      .array(
        z.strictObject({
          id,
          since: text.nullable().describe("Entries added before this don't have it, unless they were given it"),
        }),
      )
      .describe('Where its entries usually go, in order'),
    calendar: z.boolean().describe('Whether its dates are on the calendar'),
    dates: z
      .array(
        z.strictObject({
          field: id.describe('A field with a date, or a date and time'),
          end: id.optional().describe('Another field of the same kind, where it ends'),
          place: id.optional().describe('A field of short text that says where it is'),
          yearly: z.boolean().describe('Whether it comes back on the same day every year'),
        }),
      )
      .describe('Which of its dates are on the calendar. They are kept while the calendar is off'),
    lanes: id
      .optional()
      .describe(
        'The single choice field whose options are the lanes of its boards, unless a board chose another. Without one, the field that shows as steps, or else the first',
      ),
    languageFiles: z
      .enum(languageLayouts)
      .optional()
      .describe(
        'How its entries are written as files in several languages, when it is every language in one file, the first language first. Without it, one file for each language',
      ),
    marker,
    level: z.enum(levels).describe('What you may do with its entries'),
    entries: count.describe('Apart from those in the trash'),
    trashed: count
      .optional()
      .describe('How many are in the trash. Only for someone who may change types and edit entries of this one'),
  }),
)
export const conversion = z.strictObject({
  conversion: named<Conversion>()(
    'Conversion',
    z.strictObject({
      fits: count,
      loses: count,
      fails: count,
      examples: z.array(z.strictObject({ entry: text, value: text, loses: z.boolean() })),
    }),
  ),
  type: entryType,
})
export const adopted = z.strictObject({ type: entryType, moved: count, kept: count })

const extraField = z
  .strictObject({
    id,
    name: text,
    kind,
    unit: text.optional(),
    running: z.boolean().optional(),
    value: value.optional(),
    last: last.optional(),
    translations: translations.optional(),
  })
  .meta({ id: 'ExtraField' })
const entryParts = {
  id,
  type: id.describe('The ID of its type'),
  key: text.describe('Its short name'),
  title: text,
  values,
  linked: z.array(linked).describe('Everything its links point at'),
  files: z.array(fileInfo).describe('Every file in it'),
  marker: text.describe('Send it back when changing this entry'),
  added: trace,
  changed: trace,
  trashed: time.optional().describe('When it was put in the trash'),
  extra: z.array(extraField).describe('Fields that only this one has'),
  last: z.record(z.string(), last).describe('When each running field last got a value'),
  lastNote: last.optional(),
  language: text.optional().describe('The code of the language it is shown in. Only for types with languages'),
  translated: z
    .array(text)
    .optional()
    .describe('The other languages it has text of its own in, by code. Only for types with languages'),
  written: z
    .record(text, z.number().int())
    .optional()
    .describe(
      'For each language after the first, by code: how many of the fields that differ by language are written in it. Only for one entry of a type with languages',
    ),
  titleIn: text.optional().describe('The language its title is in, when it has none yet in the one it is shown in'),
}
export const entry = named<Entry>()('Entry', z.strictObject(entryParts))

/** The parts every change that a file brings has, around what it was and what it becomes. */
const changing = <S extends z.ZodType>(shape: S) => ({
  part: text.describe('Stands for this change when choosing which side of a clash to keep'),
  line: count.optional().describe('The line of the file it is on'),
  was: shape.optional().describe('What it is here now. Missing for something the file adds'),
  becomes: shape.optional().describe('What the file makes it. Missing for something the file takes away'),
  clash: z
    .boolean()
    .optional()
    .describe('Changed here too since the file was given out. Nothing is saved until someone chooses'),
  language: text
    .optional()
    .describe("In a file with every language, the code of the language it changes, when it doesn't change every one"),
  file: text
    .optional()
    .describe('In an import, for an entry with more than one file: the path of the file it is in, which choices go by'),
})
const fileItem = named<FileItem>()(
  'FileItem',
  z.strictObject({
    at: when,
    field: text.optional().describe('The key of its field, or the ID of a field of its own'),
    value: value.optional(),
    text,
    links: z.array(id).describe('What its note links to'),
  }),
)
const fileCell = named<FileCell>()(
  'FileCell',
  z.strictObject({
    going: z.boolean(),
    planned: when.nullable(),
    hold: z.boolean(),
    text: text.nullable().describe('The words for this channel, when they differ'),
  }),
)
const fileChange = named<FileChange>()(
  'FileChange',
  z.discriminatedUnion('about', [
    z.strictObject({
      about: z.literal('value'),
      field: text.describe('The key of the field'),
      everyLanguage: z.boolean().optional().describe("It doesn't vary by language, so it changes every language"),
      running: z.boolean().optional().describe('It keeps every value, so the new one is added to the log, for today'),
      ...changing(value),
    }),
    z.strictObject({
      about: z.literal('extra'),
      name: text,
      ...changing(extraField.omit({ id: true, last: true })),
    }),
    z.strictObject({ about: z.literal('log'), ...changing(fileItem) }),
    z.strictObject({ about: z.literal('release'), channel: id, ...changing(fileCell) }),
    z.strictObject({
      about: z.literal('sent'),
      channel: id,
      ...changing(z.strictObject({ at: time, link: text.nullable(), note: text })),
    }),
  ]),
)
const fileUnknown = named<FileUnknown>()(
  'FileUnknown',
  z.strictObject({
    name: text,
    line: count,
    kind: kind.describe('Guessed from the value'),
    value,
    file: text
      .optional()
      .describe('In an import, for an entry with more than one file: the path of the first file that has it'),
  }),
)
export const filePreview = named<FilePreview>()(
  'FilePreview',
  z.strictObject({
    marker: text.describe('Send it back to save it. Refused if the entry changed in between'),
    language: text
      .optional()
      .describe(
        'The code of the language the file is in. Only for types with languages, unless it holds every language',
      ),
    otherLayout: z
      .enum(languageLayouts)
      .optional()
      .describe(
        'How the file holds its languages, when the type writes its files the other way. It is read all the same',
      ),
    known: z
      .boolean()
      .describe('Whether it was compared with the copy that was given out, so that changes made here since stay'),
    downloaded: time.optional().describe('When that copy was given out'),
    mistakes: z.array(problem).describe('Each keeps the whole file out'),
    changes: z.array(fileChange),
    unknown: z
      .array(fileUnknown)
      .describe("Names the type doesn't know. Say for each whether to keep it on this entry"),
    notices: z.array(text).describe('What is worth saying once, such as a time that was written with an offset'),
    linked: z.array(linked).describe('Everything the changes link to'),
    files: z.array(fileInfo).describe('Every file in the changes'),
  }),
)
export const fileSaved = named<FileSaved>()(
  'FileSaved',
  z.strictObject({
    entry,
    count: count.describe('How many changes were saved'),
    undo: text
      .optional()
      .describe('Takes it all back for 10 minutes, if nothing changed since. Missing when nothing changed'),
  }),
)
/** What the card of an entry shows. */
const carded = z.strictObject({
  values,
  linked: z.array(linked).describe('Everything its links point at'),
  files: z.array(fileInfo).describe('The files in its fields'),
  extra: z.array(extraField).describe('Fields that only this one has'),
})
const importCard = named<ImportCard>()(
  'ImportCard',
  z.strictObject({
    path: text.describe('The path of its file in the zip, which stands for it in choices'),
    is: z.enum(['added', 'changed', 'same', 'missing', 'unreadable']),
    type: text.describe('The key in the zip of the type it is in'),
    entry: id
      .optional()
      .describe(
        "The entry here, for one that is changed, the same or missing. One you can't see any more is a card that can't be read, since it changed",
      ),
    title: text.describe('For one that is here, its name as it is now'),
    values: z.record(z.string(), value).optional().describe('Its values that lists show, for one that is added'),
    card: carded
      .optional()
      .describe('For one that is here, its card as it is now, with only summary fields and the first picture'),
    changes: z.array(fileChange).optional().describe('What it changes. Those with clash wait for a choice'),
    linked: z
      .array(linked)
      .optional()
      .describe(
        'Every entry that its changes and values link to, as far as you may see them. For one that comes in with it, the type can be its key in the zip',
      ),
    unknown: z.array(fileUnknown).optional().describe("Names its files have that its type doesn't"),
    mistakes: z.array(problem).optional().describe("Why it can't be read. It stays out, and the rest come in"),
    notices: z.array(text).optional(),
    also: z.array(text).optional().describe('For a type with a file for each language, the other files of it'),
  }),
)
const importSuggested = named<ImportSuggested>()(
  'ImportSuggested',
  z.strictObject({
    fields: z.array(
      z.strictObject({
        key: text.describe('What choices name it by'),
        name: text,
        kind,
        from: z
          .union([
            z.strictObject({ top: text }),
            z.strictObject({ heading: z.literal(true) }),
            z.strictObject({ file: z.literal(true) }),
            z.strictObject({ day: z.literal(true) }),
            z.strictObject({ folder: z.literal(true) }),
            z.strictObject({ text: z.literal(true) }),
          ])
          .describe(
            'Where each value comes from: a name at the top, the first heading, the file name, the day the name starts with, the folder, or the text',
          ),
        perLanguage: z.boolean(),
        options: z.array(text).optional(),
        files: count.describe('How many files have it'),
        title: z.literal(true).optional().describe('It names each entry, so it is always text and stays'),
        left: z.literal(true).optional().describe('It was left out, and can be brought back'),
      }),
    ),
    folders: z.array(text).describe('The folders inside it, each of which can be left out'),
    title: z.enum(['top', 'heading', 'file']).describe('Where the name of each entry comes from first'),
    languages: z
      .strictObject({ by: z.enum(['folder', 'name']), codes: z.array(text) })
      .optional()
      .describe('The languages of its files, the first first, and whether a folder or the end of a name says each'),
    stays: z.array(text).describe('Names at the top that hold names of their own, which stay in the files as they are'),
    private: z.boolean().describe('Whether it looks like it holds personal details, so it is private at first'),
  }),
)
const importCards_ = {
  cards: z.array(importCard),
  next: text.nullable().describe('Gives the cards after these, as "after"'),
}
export const importPreview = named<ImportPreview>()(
  'ImportPreview',
  z.strictObject({
    id: text.describe('What to ask for it by, for an hour, only for whoever sent it'),
    marker: text.describe('Send it back to bring it in. Refused if anything changed in between'),
    place: z.strictObject({
      timeZone: text.optional().describe('The time zone it takes, for a place with nothing in it yet'),
      languages: z.array(text).describe('The languages it adds'),
      lacking: z
        .array(text)
        .describe(
          'The languages of the files that the place lacks and that may be added or left out, whether or not they are being added',
        ),
      channels: z.array(text).describe('The channels it adds'),
      refused: z.array(problem).optional().describe('What of these you may not do'),
    }),
    types: z.array(
      named<ImportType>()(
        'ImportType',
        z.strictObject({
          key: text.describe('Its key in the zip, which stands for it in choices'),
          name: text,
          plural: text,
          id: id.optional().describe('The type here. Missing for one that would be made'),
          icon: text.optional().describe('How one that would be made looks'),
          color: text.optional(),
          fields: z
            .array(
              field.pick({
                key: true,
                name: true,
                kind: true,
                title: true,
                inList: true,
                options: true,
                unit: true,
              }),
            )
            .optional()
            .describe('The fields of one that would be made, as far as its cards need them'),
          dates: z
            .array(z.strictObject({ field: text, end: text.optional(), place: text.optional(), yearly: z.boolean() }))
            .optional()
            .describe('Which of those are on the calendar, by their keys'),
          language: text.optional().describe('The code of the language it would be written in first'),
          refused: z.array(problem).optional().describe("Why its entries can't come in"),
          unknown: z
            .array(z.strictObject({ name: text, kind, count }))
            .describe("Names its entries have that it doesn't, with how many have each"),
          canAdd: z.boolean().describe('Whether those names can be added to it as fields'),
          suggested: importSuggested
            .optional()
            .describe('For a type suggested from a folder brought as it is: where each field comes from'),
          past: z
            .array(z.strictObject({ id, name: text }))
            .optional()
            .describe(
              'For a folder brought into a type that sends, to someone who may send: its channels, to say where its new entries were sent before',
            ),
        }),
      ),
    ),
    counts: z.strictObject({
      added: count,
      changed: count,
      clashes: count,
      same: count,
      missing: count,
      unreadable: count,
    }),
    ...importCards_,
    files: count.describe('How many files that entries use come with it'),
    brings: z.array(text).describe('The path of each of those files that is not here yet'),
    stays: z.array(text).describe('What is neither an entry nor the place’s, which stays where it is'),
    notices: z.array(text),
  }),
)
export const importCards = named<ImportCards>()('ImportCards', z.strictObject(importCards_))
export const importDone = named<ImportDone>()(
  'ImportDone',
  z.strictObject({
    added: count,
    changed: count,
    trashed: count,
    types: count.describe('The types it made'),
    notices: z.array(text),
    undo: text.optional().describe('Takes it all back for 10 minutes, if nothing changed since'),
  }),
)
const groupValue = z.union([z.string(), z.number(), z.boolean(), z.null()])
export const searchResult = named<SearchResult>()(
  'Found',
  z.strictObject({
    ...linked.shape,
    found: z
      .strictObject({
        field: text.optional(),
        text,
        language: text.optional().describe('The code of the language, when the words are only in another one'),
      })
      .optional()
      .describe('Where the words are, unless its title has them all'),
    card: carded
      .optional()
      .describe(
        'List values without formatted text. With compact=true, only summary fields and the first picture, with long text cut after 200 characters. Omitted for titles alone',
      ),
  }),
)
export const linkBack = named<LinkBack>()(
  'LinkBack',
  z.strictObject({ ...linked.shape, fields: z.array(text).describe('The names of the fields that link') }),
)
export const opening = named<Opening>()(
  'Opening',
  z.strictObject({ others: z.array(by), marker: text.describe('Of the entry now') }),
)
export const extraPart = named<ExtraPart>()(
  'ExtraPart',
  z.strictObject({
    ref: text.describe('What to call it in a shape'),
    name: text,
    kind,
    unit: text.optional(),
    running: z.boolean().optional(),
    entries: count,
  }),
)
export const usedValue = z.strictObject({ value: text, name: text, entries: count })

const said = {
  at: when,
  value: value.optional(),
  text: text.describe("A note as Markdown, or a remark beside a value. A link to what you can't see is only its words"),
  translations: translations.optional(),
  links: z.array(id).describe("What a note links to, without what you can't see"),
}
export const logItem = named<LogItem>()(
  'LogItem',
  z.strictObject({
    id,
    field: text.optional().describe('Missing for a note'),
    ...said,
    added: trace,
    writer: text.optional().describe('Who wrote it, as a file brought in from elsewhere names them'),
    earlier: z.array(z.strictObject({ ...said, corrected: trace })),
    marker,
    removed: trace.optional(),
    from: linked.optional().describe('The entry it was written in, for a note that links here'),
  }),
)
export const log = named<Log>()(
  'Log',
  z.strictObject({
    items: z.array(logItem),
    next: text.nullable(),
    linked: z.array(linked),
    files: z.array(fileInfo),
  }),
)

const storyItem = named<StoryItem>()(
  'StoryItem',
  z.union([
    z.strictObject({ kind: z.enum(['note', 'reading']), item: logItem }),
    z.strictObject({
      kind: z.literal('edit'),
      id,
      ...trace.shape,
      fields: z.array(text),
      added: z.literal(true).optional().describe('When it was added, rather than changed'),
    }),
    z.strictObject({
      kind: z.literal('stage'),
      id,
      ...trace.shape,
      field: id,
      was: id.nullable(),
      now: id.nullable(),
    }),
    z.strictObject({
      kind: z.literal('plan'),
      id,
      at: when,
      by,
      channel: text.describe('The name of the channel'),
      language: text,
    }),
    z.strictObject({
      kind: z.literal('send'),
      id,
      at: when.describe('When it went out'),
      by,
      channel: text.describe('The name of the channel'),
      language: text,
      recorded: time.describe('When "by" wrote it down, which can be long after it went out'),
      writer: text.optional().describe('Who sent it, as a file brought in from elsewhere names them'),
    }),
  ]),
)
export const story = named<Story>()(
  'Story',
  z.strictObject({ ...listOf(storyItem).shape, linked: z.array(linked), files: z.array(fileInfo) }),
)

const change = z
  .strictObject({
    id,
    name: text,
    kind,
    unit: text.optional(),
    extra: z.literal(true).optional(),
    how: z.enum(['added', 'removed', 'changed', 'renamed']),
    was: value.optional(),
    now: value.optional(),
  })
  .meta({ id: 'Change' })
const versionParts = {
  id,
  ...trace.shape,
  kind: z.enum(['added', 'changed', 'restored', 'aside', 'earliest']),
  since: time.describe('When this person started, and "at" is when they stopped'),
  from: time.optional().describe('When the version ended that this one brought back'),
  changes: z.array(change),
}
export const history = named<History>()(
  'History',
  z.strictObject({
    title: text,
    type: id,
    items: z.array(named<VersionItem>()('VersionItem', z.strictObject(versionParts))),
    next: z.null(),
    most: count.describe('How many are kept'),
    isCut: z.boolean().describe('Whether there were more once'),
    linked: z.array(linked),
  }),
)
const written = { values, extra: z.array(extraField) }
export const version = named<Version>()(
  'Version',
  z.strictObject({
    ...versionParts,
    ...written,
    title: text,
    linked: z.array(linked),
    files: z.array(fileInfo),
    was: z.strictObject(written).optional().describe('What it said before'),
    type: id,
    isNow: z.boolean(),
    mayRestore: z.boolean(),
    marker: text,
  }),
)

const order = z.strictObject({ field: text, down: z.boolean().optional() })
const viewShape = named<Shape>()(
  'Shape',
  z.strictObject({
    match: z.enum(['all', 'any']),
    conditions: z.array(z.strictObject({ field: text, is: test, value: z.unknown().optional() })),
    sort: z.array(order),
    group: order.nullable(),
    columns: z.array(text).nullable(),
    display: z.enum(displays).optional().describe('A table when left out'),
    lanes: id.optional().describe('The single choice field whose options are the lanes of a board'),
  }),
)
export const view = named<View>()(
  'View',
  z.strictObject({
    id,
    type: id,
    name: text,
    shared: z.boolean(),
    shape: viewShape,
    marker,
    by,
    canChange: z.boolean(),
  }),
)

const user = { id, name: text, email: text }
export const member = named<Member>()(
  'Member',
  z.strictObject({
    ...user,
    access,
    marker,
    passwordLink: time.optional().describe('When their link for a new password runs out'),
    canChange: z.boolean(),
  }),
)
export const invitation = named<Invitation>()(
  'Invitation',
  z.strictObject({ id, email: text, access, expires: time, madeBy: by, canChange: z.boolean() }),
)
export const newLink = named<NewLink>()(
  'NewLink',
  z.strictObject({
    id: id.optional().describe('Of the invitation, when it is for one'),
    link: text.describe("It can't be shown again"),
    expires: time,
  }),
)
const purposes = [
  z.strictObject({
    kind: z.literal('invitation'),
    place: text,
    email: text,
    madeBy: text,
    hasAccount: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('password'), place: text, name: text, email: text }),
] as const
export const linkPurpose = named<LinkPurpose>()('LinkPurpose', z.discriminatedUnion('kind', purposes))

const looks = {
  color: text.nullable().describe('Such as #1f7c95'),
  logo: text.nullable().describe('Its address'),
}
export const look = named<Look>()('Look', z.strictObject(looks))
export const settings = named<Settings>()(
  'Settings',
  z.strictObject({ ...looks, name: text, timeZone: text, versions: count, marker }),
)
const theme = named<Theme>()(
  'Theme',
  z.strictObject({
    key: text,
    name: text,
    look: z.enum(['light', 'dark', 'both']),
    stylesheet: text,
    sounds: z.record(z.string(), text),
  }),
)
export const languages = named<Languages>()(
  'Languages',
  z.strictObject({
    languages: z.array(text).describe('Their codes, such as "en" or "pt-BR", in order'),
    language: text.describe('The default: shown first, and new types start in it'),
  }),
)
export const channel = named<Channel>()(
  'Channel',
  z.strictObject({
    id,
    name: text,
    languages: z.array(text).describe('The codes of the languages it takes. Empty for all of them'),
    formatted: z.boolean().describe('Whether it takes formatted text, or only plain text'),
    removed: z.boolean().describe('Hidden, with everything kept'),
    marker,
  }),
)
const plan = z
  .strictObject({
    day: text.describe("The day, in the place's time zone"),
    at: text.optional().describe('The moment, when it has a time'),
  })
  .meta({ id: 'Plan' })
export const release = named<Release>()(
  'Release',
  z.strictObject({
    language: text.describe('The code of a language'),
    channel: id,
    going: z.boolean().describe("False once someone said it isn't going there"),
    planned: plan.nullable(),
    hold: z.boolean().describe('Stops it from our side, whatever its plan says'),
    text: text.nullable().describe("Text of its own for this channel. Without it, the channel takes the entry's"),
    marker: count.describe('0 for a cell that nobody has changed yet'),
    changed: z.strictObject({ at: text, by }).optional(),
    sent: z
      .strictObject({
        times: count,
        last: time.describe('When the last one went out'),
        changed: z.boolean().describe('Whether what would go out now differs from what the last one copied'),
      })
      .optional()
      .describe('Once it was sent'),
  }),
)
const copiedField = z
  .strictObject({
    id,
    key: text,
    name: text.describe('As it was called then, in that language'),
    kind,
    unit: text.optional(),
    many: z.boolean().optional(),
    options: z
      .array(z.strictObject({ id, name: text, hidden: z.boolean() }))
      .optional()
      .describe('Those it used, as they were called'),
    value: z.unknown().describe('As it was stored: the IDs of options, entries and files'),
  })
  .meta({ id: 'CopiedField' })
const copy = named<Copy>()(
  'Copy',
  z.strictObject({
    fields: z.array(copiedField).describe('The shared fields that had something'),
    text: text.optional().describe("The channel's own text, when it had one"),
    linked: z
      .array(
        z.strictObject({
          id,
          type: id.optional().describe("Left out for those who can't see its type"),
          title: text.optional(),
          fields: z.array(copiedField),
        }),
      )
      .describe('What the entries it linked to said. One whose type shares nothing has only its ID'),
    files: z
      .array(
        z.strictObject({
          id,
          name: text,
          type: text,
          size: count,
          width: count.optional(),
          height: count.optional(),
          description: text,
        }),
      )
      .describe('As they were described then'),
  }),
)
export const send = named<Send>()(
  'Send',
  z.strictObject({
    id,
    language: text.describe('The code of a language'),
    channel: id,
    at: time.describe('When it went out'),
    link: text.nullable().describe('Where it can be seen'),
    note: text,
    missing: z.array(z.strictObject({ id, name: text })).describe('The required fields that were empty'),
    copy,
    kept: z.array(id).describe('The files of the copy that are still kept. Any other was removed for good'),
    marker,
    added: trace,
    changed: trace,
    writer: text.optional().describe('Who sent it, as a file brought in from elsewhere names them'),
  }),
)
export const post = named<Post>()(
  'Post',
  z.strictObject({
    version: text.describe('Give this as "copied" when recording what went out'),
    formatted: z.boolean().describe('Whether the channel takes formatted text'),
    parts: z
      .array(z.strictObject({ markdown: z.boolean().describe('Formatted text, as Markdown'), text }))
      .describe('The title first, then each text'),
  }),
)
export const grid = named<Grid>()(
  'Grid',
  z.strictObject({
    channels: z.array(id).describe('The channels this entry shows, in order'),
    releases: z.array(release).describe('The cells that someone changed. Any other is going, with nothing planned'),
  }),
)
const listedEntry = named<ListedEntry>()(
  'ListedEntry',
  z.strictObject({
    ...entryParts,
    group: groupValue.optional(),
    grid: grid.optional().describe('Where it goes. Only for types with Sending'),
  }),
)
export const entryList = named<EntryList>()(
  'EntryList',
  z.strictObject({
    items: z.array(listedEntry),
    next: text.nullable(),
    groups: z.array(z.strictObject({ value: groupValue, entries: count })),
    total: count.optional().describe('Only with the first page'),
    linked: z.array(linked).describe('What the conditions link to'),
  }),
)
export const board = named<Board>()(
  'Board',
  z.strictObject({
    field: id.describe('The single choice field whose options are the lanes'),
    lanes: z
      .array(
        z.strictObject({
          value: id.nullable().describe('The ID of an option, or null for the entries without one'),
          entries: count.describe('How many it holds altogether that fit the shape and the words'),
          items: z.array(listedEntry),
          next: text.nullable().describe('Ask again with this lane and this as "after" for more. Null at the end'),
        }),
      )
      .describe('The entries without one first, then one for each option in its order'),
    linked: z.array(linked).describe('What the conditions link to'),
  }),
)
export const madeBoard = named<MadeBoard>()('MadeBoard', z.strictObject({ type: entryType, view }))
const states = [
  z.strictObject({ state: z.literal('setup') }),
  z.strictObject({ state: z.literal('signed_out'), place: text, look, themes: z.array(theme) }),
  z.strictObject({
    state: z.literal('signed_in'),
    place: text,
    look,
    themes: z.array(theme),
    timeZone: text,
    person: z.strictObject(user),
    access,
    mostUpload: count.describe('The most that one file can have, in bytes'),
    ...languages.shape,
  }),
] as const
export const session = named<Session>()('Session', z.discriminatedUnion('state', states))

const widgetParts = { id, wide: z.boolean().optional() }
const widget = named<Widget>()(
  'Widget',
  z.discriminatedUnion('kind', [
    z.strictObject({ ...widgetParts, kind: z.literal('list'), type: id, view: id.optional() }),
    z.strictObject({ ...widgetParts, kind: z.literal('board'), type: id, view: id }),
    z.strictObject({ ...widgetParts, kind: z.literal('recent') }),
    z.strictObject({ ...widgetParts, kind: z.literal('calendar') }),
    z.strictObject({ ...widgetParts, kind: z.literal('to_send') }),
  ]),
)
export const home = named<Home>()(
  'Home',
  z.strictObject({ widgets: z.array(widget).nullable().describe('Null until you arrange your own') }),
)
export const recentChange = named<RecentChange>()(
  'RecentChange',
  z.strictObject({ id, title: text, type: id, action: z.enum(changes), ...trace.shape }),
)
export const activityItem = named<ActivityItem>()(
  'ActivityItem',
  z.strictObject({
    id,
    at: time,
    action: z.enum(subjects.flatMap((each): ActivityItem['action'][] => [...told[each]])),
    by: by.nullable(),
    entry: linked.optional(),
    type: id.optional(),
    person: by.optional(),
    email: text.optional(),
    changed: z.array(text).optional(),
  }),
)
const about = {
  entry: id,
  type: id,
  title: text.describe("The entry's name, in the language its type was written in first"),
}
const planItem = z.strictObject({
  kind: z.literal('planned'),
  ...about,
  channel: id,
  language: text.describe('The code of a language'),
  day: text.describe("The day, in the place's time zone"),
  at: time.optional().describe('When it has a time'),
  due: z.literal(true).optional().describe('Its time has come, and it is not on hold'),
  hold: z.literal(true).optional().describe('On hold'),
})
const calendarItem = named<CalendarItem>()(
  'CalendarItem',
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('date'),
      ...about,
      field: id.describe('Where the date is'),
      start: when.describe('A day, or a moment when it has a time, which is then in its own zone'),
      end: when.optional(),
      zone: text.optional().describe('The time zone of a moment'),
      place: text.optional(),
      yearly: z.literal(true).optional().describe('Every year on the same day'),
    }),
    planItem,
    z.strictObject({
      kind: z.literal('sent'),
      ...about,
      channel: id,
      language: text.describe('The code of a language'),
      at: time.describe('When it went out'),
      send: id,
    }),
  ]),
)
export const toSend = named<ToSend>()(
  'ToSend',
  z.strictObject({
    items: z.array(planItem).describe('What is due first, then the rest by when it is planned'),
    more: z.number().int().describe('How many more there are'),
  }),
)
export const calendarPage = named<CalendarPage>()(
  'Calendar',
  z.strictObject({
    items: z.array(calendarItem).describe('In order of when they start'),
    until: text.optional().describe('When there was too much: the last day that is complete'),
  }),
)

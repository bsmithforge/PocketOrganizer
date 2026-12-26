// The shape of every table, as the code sees it.

import type { ColumnType, Generated } from 'kysely'
import type { Access, Role } from '../../shared/access.ts'
import type { CalendarDate } from '../../shared/calendar.ts'
import type { Widget } from '../../shared/home.ts'
import type { Copy, Missing, TypeChannel } from '../../shared/sending.ts'
import type { Translations } from '../../shared/translations.ts'
import type { Shape } from '../../shared/views.ts'
import type { StoredExtra } from './entries.ts'
import type { Content, RevisionKind } from './history.ts'
import type { StoredEarlier } from './log.ts'
import type { StoredField } from './types.ts'

/** Stored as text in SQLite and jsonb in PostgreSQL. Read it with readJson. */
export type Json<T> = ColumnType<string | T, string, string>
/** What its name or text says in other languages. Empty until something is translated. */
type Translated = ColumnType<string | Translations, string | undefined, string>

/** The sign-in library's own columns. PostgreSQL has real types for these, and SQLite doesn't. */
type LibraryTime = ColumnType<string | Date, string, string>
type LibraryFlag = ColumnType<number | boolean, number | boolean, number | boolean>

export interface Tables {
  install_settings: { name: string; value: Json<unknown> }
  jobs: {
    id: string
    kind: string
    /** Stops the same job being added twice. */
    key: string | null
    details: Json<unknown>
    /** Empty once it has failed too often. */
    run_at: string | null
    claimed_until: string | null
    attempts: Generated<number>
    error: string | null
  }

  users: {
    id: string
    name: string
    email: string
    email_verified: LibraryFlag
    image: string | null
    created_at: LibraryTime
    updated_at: LibraryTime
  }
  sessions: { id: string; user_id: string; token: string; expires_at: LibraryTime }
  accounts: {
    id: string
    user_id: string
    account_id: string
    provider_id: string
    password: string | null
    created_at: LibraryTime
    updated_at: LibraryTime
  }
  password_links: {
    user_id: string
    hash: string
    /** Empty when it was made from the command line. */
    made_by: string | null
    expires_at: string
  }
  rate_limits: { key: string; count: number; until: string }

  brands: {
    id: string
    name: string
    time_zone: string
    default_language: string
    created_at: string
    color: string | null
    /** The ID of a file. */
    logo: string | null
    /** How many versions are kept of each entry. */
    versions: Generated<number>
    /** Goes up with each change of the settings, apart from the logo. */
    marker: Generated<number>
  }
  members: {
    brand_id: string
    user_id: string
    /** A copy of the role in the access, so that Owners can be counted. */
    role: Role
    access: Json<Access>
    /** Goes up with each change. */
    marker: number
    created_at: string
  }
  invitations: {
    id: string
    brand_id: string
    email: string
    access: Json<Access>
    hash: string
    made_by: string
    created_at: string
    expires_at: string
    ended: 'used' | 'canceled' | null
    ended_at: string | null
  }
  types: {
    id: string
    brand_id: string
    key: string
    name: string
    plural: string
    icon: string
    color: string
    private: number
    fields: Json<StoredField[]>
    guidance: string
    /** The ID of the field that names each entry. A copy from the fields. */
    title_field: string
    /** Whether its entries show their other languages. */
    languages: Generated<number>
    /** The language it was first written in. Its text is kept as "main", with what every language shares. */
    language: string
    /** Not read: what it, its fields and their choices were called in other languages before they had one name. */
    translations: Translated
    /** Whether its entries are sent somewhere. */
    sending: Generated<number>
    /** Its usual channels, in order. */
    channels: ColumnType<string | TypeChannel[], string | undefined, string>
    /** Whether its dates are on the calendar, and which. */
    calendar: Generated<number>
    dates: ColumnType<string | CalendarDate[], string | undefined, string>
    /** The single choice field whose options are the lanes of its boards, unless a board chose another. */
    lanes: ColumnType<string | null, string | null | undefined, string | null>
    /** How its entries are written as files, when it isn't one file for each language. */
    language_files: ColumnType<string | null, string | null | undefined, string | null>
    marker: number
    created_by: string
    created_at: string
  }
  /** The languages a place writes in. One that is removed keeps its text, hidden. */
  languages: { brand_id: string; code: string; place: number; removed_at: string | null }
  /** The places things are sent. One that is removed keeps everything, hidden. */
  channels: {
    id: string
    brand_id: string
    name: string
    /** Not read: what it was called in other languages before it had one name. */
    translations: Translated
    /** The codes of the languages it takes. Empty for all of them. */
    languages: Json<string[]>
    formatted: number
    marker: number
    created_at: string
    removed_at: string | null
  }
  /** One entry, in one language, headed for one channel. Only there once someone changed something. */
  releases: {
    brand_id: string
    entry_id: string
    language: string
    channel_id: string
    going: number
    /** The day in the place's time zone. */
    planned_on: string | null
    /** The moment, when it has a time. */
    planned_at: string | null
    hold: number
    text: string | null
    marker: number
    changed_by: string
    changed_at: string
    /** How many times it went out, when it last did, and the fingerprint of that last send. */
    sent_times: Generated<number>
    sent_last: string | null
    sent_print: string | null
    /** The fingerprint of what it would send now. Only kept up to date once it was sent. */
    print: string | null
  }
  /** Each time a release went out. */
  sends: {
    id: string
    brand_id: string
    entry_id: string
    language: string
    channel_id: string
    at: string
    link: string | null
    note: Generated<string>
    copy: Json<Copy>
    fingerprint: string
    missing: ColumnType<string | Missing[], string | undefined, string>
    /** The plan that recording it cleared. */
    planned_on: string | null
    planned_at: string | null
    marker: number
    added_by: string
    added_at: string
    changed_by: string
    changed_at: string
    /** Who sent it, as a file brought in from elsewhere names them. */
    writer: ColumnType<string | null, string | null | undefined, string | null>
  }
  send_files: { brand_id: string; send_id: string; file_id: string }
  /** Folders someone brought as they are, and each of their files as it last matched its entry. See collections.ts. */
  collections: {
    id: string
    brand_id: string
    type_id: string
    name: string
    shape: Json<unknown>
    made_by: string
    made_at: string
    marker: number
  }
  collection_files: {
    collection_id: string
    brand_id: string
    entry_id: string
    language: string
    entry_key: string
    path: string
    file: string
    state: Json<unknown>
    fingerprint: string
    marker: number
  }
  /** Files of entries given out by themselves, kept for whoever downloaded them. See data/as-file.ts. */
  downloads: {
    id: string
    brand_id: string
    entry_id: string
    language: string
    user_id: string
    version: string
    file: string
    state: Json<unknown>
    made_at: string
  }
  entries: {
    id: string
    brand_id: string
    type_id: string
    key: string
    /** By field ID. An empty value isn't stored at all. */
    values: Json<Record<string, unknown>>
    sort: Json<Record<string, string>>
    extra: ColumnType<string | StoredExtra[], string | undefined, string>
    /** The same by kind and name, for shaping lists. Links and files have the ID of their field here. */
    extra_values: ColumnType<string | Record<string, unknown>, string | undefined, string>
    key_follows: Generated<number>
    once: string | null
    marker: number
    created_by: string
    created_at: string
    changed_by: string
    changed_at: string
    trashed_at: string | null
    /** Where it was put on the boards of its type, as text that sorts between its neighbors. See actions/order.ts. */
    place: ColumnType<string | null, string | null | undefined, string | null>
  }
  versions: {
    brand_id: string
    entry_id: string
    language: string
    values: Json<Record<string, unknown>>
    sort: Json<Record<string, string>>
    marker: number
  }
  links: { brand_id: string; from_id: string; field_id: string; language: string; to_id: string; place: number }
  texts: { entry_id: string; language: string; field_id: string; text: string }
  /** For searching. Made from the values, like everything else that is stored twice. See copies.ts. */
  words: { entry_id: string; language: string; field_id: string; text: string }
  /** Notes, and every value that running fields have had. The newest one is also with the entry's other values. */
  log: {
    id: string
    brand_id: string
    entry_id: string
    field_id: string | null
    at: string
    day: string | null
    value: Json<unknown> | null
    text: string
    words: string
    earlier: ColumnType<string | StoredEarlier[], string | undefined, string>
    translations: Translated
    once: string | null
    marker: number
    added_by: string
    added_at: string
    removed_by: string | null
    removed_at: string | null
    /** Who wrote it, as a file brought in from elsewhere names them. */
    writer: ColumnType<string | null, string | null | undefined, string | null>
  }
  log_links: { brand_id: string; log_id: string; to_id: string; place: number }
  files: {
    id: string
    brand_id: string
    name: string
    type: string
    size: number
    hash: string
    width: number | null
    height: number | null
    description: string
    translations: Translated
    added_by: string
    added_at: string
    /** When it will be deleted, because nothing uses it. Empty while something does. */
    remove_at: string | null
    /** Who took it out of the last place it was used. */
    let_go_by: string | null
  }
  file_uses: {
    brand_id: string
    entry_id: string
    field_id: string
    language: string
    file_id: string
    place: number
  }
  /** "earlier" is 1 when only what an item said before a correction has the file. */
  log_files: { brand_id: string; log_id: string; file_id: string; place: number; earlier: number }
  /** Earlier versions of entries. See history.ts. */
  revisions: {
    id: string
    brand_id: string
    entry_id: string
    language: string
    number: number
    kind: RevisionKind
    before: ColumnType<string | Content | null, string | null, string>
    made_by: string
    started_at: string
    ended_at: string
    restored_from: string | null
  }
  revision_files: { brand_id: string; revision_id: string; field_id: string; file_id: string }
  conversions: { id: string; type_id: string; at: string; was: Json<StoredField>; became: Json<StoredField> }
  views: {
    id: string
    brand_id: string
    type_id: string
    /** Who made it. */
    user_id: string
    name: string
    shared: number
    shape: Json<Shape>
    /** Not read: what it was called in other languages before it had one name. */
    translations: Translated
    marker: number
    created_at: string
  }
  homes: {
    brand_id: string
    user_id: string
    widgets: Json<Widget[]>
  }

  activity: {
    id: string
    brand_id: string | null
    user_id: string | null
    action: string
    subject: string | null
    details: Json<Record<string, unknown>>
    at: string
  }
}

export const readJson = <T>(value: string | T): T => (typeof value === 'string' ? JSON.parse(value) : value)

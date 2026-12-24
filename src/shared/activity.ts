// What the API says about who did what.

import type { Linked } from './entries.ts'
import { changes } from './home.ts'

/** What can be told, by what it is about. Views are left out, because most of them are nobody else's business. */
export const told = {
  entries: [
    ...changes,
    'entry_trashed',
    'log_removed',
    'log_restored',
    'log_deleted',
    'entry_deleted',
    'release_changed',
    'sent',
    'send_changed',
    'send_removed',
  ],
  types: ['type_added', 'type_changed', 'field_converted', 'field_deleted', 'type_removed'],
  people: [
    'setup',
    'signed_in',
    'invited',
    'invitation_canceled',
    'joined',
    'access_changed',
    'person_removed',
    'password_link_made',
    'password_link_canceled',
    'password_changed',
    'account_changed',
  ],
  settings: ['settings_changed'],
} as const
export type Subject = keyof typeof told
export const subjects = Object.keys(told) as Subject[]
export type Told = (typeof told)[Subject][number]

/** How long it is kept that someone signed in. Everything else is kept for good. */
export const signInDays = 90

export interface ActivityItem {
  id: string
  at: string
  action: Told
  /** Empty for what the app did by itself, or what was done on the server. */
  by: { id: string; name: string } | null
  /** What it was about. Missing once that is gone. */
  entry?: Linked
  /** The ID of a type. */
  type?: string
  person?: { id: string; name: string }
  email?: string
  /** Which settings. */
  changed?: string[]
}

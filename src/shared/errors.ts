// What went wrong, in one form for the server, the interface and anything else using the API.

/** Every code the API can answer with, and its HTTP status. Codes never change meaning. */
export const errorCodes = {
  invalid_json: 400,
  invalid_value: 400,
  required: 400,
  too_short: 400,
  too_many_options: 400,
  file_empty: 400,
  file_unsafe: 400,
  file_disguised: 400,
  zip_damaged: 400,
  zip_unsafe: 400,
  zip_unreadable: 400,
  unknown_name: 400,
  wrong_code: 400,
  wrong_password: 400,
  before_start: 400,
  not_signed_in: 401,
  wrong_sign_in: 401,
  not_allowed: 403,
  not_same_site: 403,
  unseen: 403,
  more_than_you_have: 403,
  not_found: 404,
  already_set_up: 409,
  already_exists: 409,
  already_member: 409,
  already_invited: 409,
  changed: 409,
  not_empty: 409,
  not_hidden: 409,
  file_in_use: 409,
  is_running: 409,
  in_trash: 409,
  not_in_trash: 409,
  link_ended: 410,
  too_large: 413,
  too_many_tries: 429,
  unexpected: 500,
  not_ready: 503,
} as const

export type ErrorCode = keyof typeof errorCodes

export interface Problem {
  code: ErrorCode
  /** A plain sentence for people. */
  message: string
  /** Where the problem is, such as "title" or "fields.2.name". */
  field?: string
  /** Numbers the message mentions, for anyone who writes their own message from the code. */
  least?: number
  most?: number
  minutes?: number
  /** The line of a file that it is about. */
  line?: number
}

/** Stops an action and tells the caller why. Carries every problem found, not only the first. */
export class Refused extends Error {
  readonly problems: Problem[]

  constructor(...problems: [Problem, ...Problem[]]) {
    super(problems.map(each => each.message).join(' '))
    this.problems = problems
  }
}

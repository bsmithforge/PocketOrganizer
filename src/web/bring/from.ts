// Where files are brought in from, when it isn't a list: a folder or everything from Add a type, or everything from
// Settings or someone's own account.

export const froms = ['new', 'place', 'settings', 'account'] as const
export type From = (typeof froms)[number]

/** Whether it takes everything of a place, rather than what goes into one type. */
export const isAll = (from: From | undefined) => from !== undefined && from !== 'new'

/** The page it was chosen on, which Cancel goes back to. */
export const pageOf = (from: From) =>
  from === 'settings' ? '/settings' : from === 'account' ? '/account' : '/types/new'

// How a list is filtered, sorted and grouped. Apart from views.ts, because reading an address needs
// only this, and shouldn't wait for what every kind of field brings along.

/** What a condition looks for. Those that need no value stand on their own. */
export const tests = [
  'contains',
  'is',
  'starts_with',
  'equals',
  'above',
  'below',
  'between',
  'on',
  'before',
  'after',
  'next_days',
  'last_days',
  'not_last_days',
  'any_of',
  'none_of',
  'yes',
  'no',
  'empty',
  'not_empty',
] as const
export type Test = (typeof tests)[number]

export interface Condition {
  /** What it looks at. See Part. */
  field: string
  is: Test
  value?: unknown
}

export interface Order {
  field: string
  /** From the highest to the lowest. */
  down?: boolean
}

export interface Shape {
  match: 'all' | 'any'
  conditions: Condition[]
  sort: Order[]
  group: Order | null
  /** Empty means the ones that the type starts with. */
  columns: string[] | null
  /** Views saved before cards were added are tables. */
  display?: Display
  /**
   * The single choice field whose options are the lanes of a board, by its ID. Kept also while the list is
   * shown another way. A board without one takes the field that shows as steps, or else the first.
   */
  lanes?: string
}

export const displays = ['table', 'cards', 'board'] as const
export type Display = (typeof displays)[number]

export const emptyShape: Shape = { match: 'all', conditions: [], sort: [], group: null, columns: null }

/** Whether something has the form of a shape. What it says is checked against a type later. */
export function isShape(value: unknown): value is Shape {
  const is = (each: unknown): each is Record<string, unknown> => typeof each === 'object' && each !== null
  const isOrder = (each: unknown) =>
    is(each) && typeof each.field === 'string' && ['undefined', 'boolean'].includes(typeof each.down)
  return (
    is(value) &&
    (value.display === undefined || (displays as readonly unknown[]).includes(value.display)) &&
    (value.lanes === undefined || typeof value.lanes === 'string') &&
    (value.match === 'all' || value.match === 'any') &&
    Array.isArray(value.conditions) &&
    value.conditions.every(
      each => is(each) && typeof each.field === 'string' && (tests as readonly unknown[]).includes(each.is),
    ) &&
    Array.isArray(value.sort) &&
    value.sort.every(isOrder) &&
    (value.group === null || isOrder(value.group)) &&
    (value.columns === null || (Array.isArray(value.columns) && value.columns.every(each => typeof each === 'string')))
  )
}

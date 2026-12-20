// The names of the starting points for common types. What each starts with is in from-template.ts, which loads
// only when someone adds a type.

export const templates = ['blank', 'person', 'event', 'post'] as const
export type Template = (typeof templates)[number]
export const isTemplate = (name: unknown): name is Template => templates.includes(name as Template)

// Addresses for types and their fields.

import { Hono } from 'hono'
import { z } from 'zod'
import { mostDates } from '../../shared/calendar.ts'
import { colors, isIcon } from '../../shared/looks.ts'
import { mostChannels } from '../../shared/sending.ts'
import { languageLayouts, most } from '../../shared/types.ts'
import { adoptField } from '../actions/adopt.ts'
import { convertField, deleteField } from '../actions/fields.ts'
import { deleteType, editType, makeType, oneType, visibleTypes } from '../actions/types.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { adopted, conversion, entryType, listOf } from './answers.ts'
import { readBody, readQuery } from './input.ts'
import type { SignedIn } from './people.ts'
import { kind, marker, name, translationsOf } from './shapes.ts'

const line = (length: number) => z.string().trim().max(length, `can have up to ${length} characters`)

const field = z
  .strictObject({
    id: z.string().optional().describe('Of a field that is there already'),
    key: z.string().optional().describe('Its name in files and here. Made from its name if left out'),
    name,
    kind,
    title: z.boolean().default(false).describe('The one field that names an entry. Always short text'),
    help: line(most.help).default(''),
    required: z.boolean().default(false),
    steps: z.boolean().optional().describe('Show a single choice as steps on each entry'),
    inList: z.boolean().default(false).describe('A starting column in lists'),
    hidden: z.boolean().default(false).describe('Takes it off entries, with its values kept'),
    running: z.boolean().default(false).describe('Each new value is added with its date'),
    translations: translationsOf({ name: 100, help: most.help }),
    perLanguage: z
      .boolean()
      .optional()
      .describe(
        'Whether each language has its own value. Long text does unless you say otherwise. Always for the title, and never for a field that keeps every value',
      ),
    shared: z
      .boolean()
      .optional()
      .describe(
        'Whether it goes out with what is sent. A new field of a type that sends does, apart from email and phone',
      ),
    default: z.unknown().optional().describe('What a new entry starts with. "now" for the day or moment it is added'),
    options: z
      .array(
        z.strictObject({
          id: z.string().optional(),
          name,
          hidden: z.boolean().default(false),
          translations: translationsOf({ name: 100 }),
        }),
      )
      .max(most.options)
      .optional(),
    unit: line(most.unit).optional(),
    to: z.array(z.string()).max(most.types).optional().describe('The types a link can point to, by ID. Empty for any'),
    many: z.boolean().optional().describe('Whether a link or a file field can hold several'),
  })
  .meta({ id: 'FieldInput' })

const typeShape = z.strictObject({
  key: z.string().optional(),
  name,
  plural: name,
  icon: z.string().refine(isIcon, 'must be one of our icons, or an emoji').describe('The name of an icon, or an emoji'),
  color: z.enum(colors),
  private: z.boolean().describe('Only for Owners and the people who were picked'),
  guidance: line(most.guidance).default('').describe('Advice for whoever writes the entries'),
  languages: z.boolean().optional().describe('Whether its entries are written in several languages'),
  language: z
    .string()
    .optional()
    .describe('The code of the language it is written in first. The default language if left out'),
  translations: translationsOf({ name: 100, plural: 100, guidance: most.guidance }),
  sending: z
    .boolean()
    .optional()
    .describe('Whether its entries are sent somewhere, with a grid of where each one goes'),
  channels: z
    .array(
      z.strictObject({
        id: z.string().describe('The ID of a channel'),
        since: z
          .null()
          .optional()
          .describe(
            'Null gives a new channel to the entries that are there already too. Left out, it is for entries added from now on',
          ),
      }),
    )
    .max(mostChannels)
    .optional()
    .describe('Where its entries usually go, in order'),
  calendar: z.boolean().optional().describe('Whether its dates are on the calendar'),
  dates: z
    .array(
      z.strictObject({
        field: z
          .string()
          .describe('A field with a date, or a date and time, by its ID or key, or its name if it is new'),
        end: z.string().nullable().optional().describe('Another field of the same kind, where it ends'),
        place: z.string().nullable().optional().describe('A field of short text that says where it is'),
        yearly: z.boolean().optional().describe('Whether it comes back on the same day every year, such as a birthday'),
      }),
    )
    .max(mostDates)
    .optional()
    .describe('Which of its dates are on the calendar. They are kept while the calendar is off'),
  lanes: z
    .string()
    .max(200)
    .nullable()
    .optional()
    .describe(
      'The single choice field whose options are the lanes of its boards, by its ID or key, or its name if it is new. Null goes back to the field that shows as steps, or else the first',
    ),
  languageFiles: z
    .enum(languageLayouts)
    .optional()
    .describe(
      'How its entries are written as files in several languages: one file for each language, the default, or every language in one file, the first language first. Kept while it has no languages',
    ),
  fields: z.array(field).min(1).max(most.fields),
})
const changeShape = typeShape
  .extend({ guidance: line(most.guidance) })
  .partial()
  .extend({ marker })
const convertShape = z.strictObject({
  kind,
  unit: line(most.unit).optional(),
  marker,
  apply: z.boolean().describe('False only shows what would happen'),
})
const adoptShape = z.strictObject({ ref: z.string().max(200).describe('From /types/{id}/extra-fields'), marker })
const deleteQuery = z.strictObject({ marker: z.coerce.number().int().describe('From your copy of the type') })

export function typeRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get('/types', about('own', 'Every type you can see, with its fields.', { gives: listOf(entryType) }), async c =>
      c.json({ items: await visibleTypes(tools, c.get('person')), next: null }),
    )
    .post('/types', about('types', 'Adds a type.', { body: typeShape, gives: entryType, isNew: true }), async c =>
      c.json(await makeType(tools, c.get('person'), await readBody(c, typeShape)), 201),
    )
    .get('/types/:id', about('own', 'One type.', { gives: entryType }), async c =>
      c.json(await oneType(tools, c.get('person'), c.req.param('id'))),
    )
    .patch(
      '/types/:id',
      about(
        'types',
        'Changes a type. Send every field it should have, because one that is left out is refused unless it was deleted for good.',
        { body: changeShape, gives: entryType },
      ),
      async c => c.json(await editType(tools, c.get('person'), c.req.param('id'), await readBody(c, changeShape))),
    )
    .delete('/types/:id', about('types', 'Deletes a type that has no entries, not even in the trash.'), async c => {
      await deleteType(tools, c.get('person'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post(
      '/types/:id/extra-fields/adopt',
      about('types', 'Gives a field that several entries have for themselves to the whole type.', {
        body: adoptShape,
        gives: adopted,
      }),
      async c => c.json(await adoptField(tools, c.get('person'), c.req.param('id'), await readBody(c, adoptShape))),
    )
    .post(
      '/types/:id/fields/:field/convert',
      about('types', 'Turns a field into another kind, or only shows what that would do to its values.', {
        body: convertShape,
        gives: conversion,
      }),
      async c => {
        const { id, field } = c.req.param()
        return c.json(await convertField(tools, c.get('person'), id, field, await readBody(c, convertShape)))
      },
    )
    .delete(
      '/types/:id/fields/:field',
      about('types', 'Deletes a hidden field and its values for good.', { query: deleteQuery }),
      async c => {
        const { id, field } = c.req.param()
        await deleteField(tools, c.get('person'), id, field, readQuery(c, deleteQuery).marker)
        return c.body(null, 204)
      },
    )
}

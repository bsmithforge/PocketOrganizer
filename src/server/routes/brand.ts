// Addresses for the settings of the whole place.

import { Hono } from 'hono'
import { z } from 'zod'
import { versionsKept } from '../../shared/brand.ts'
import { mostLanguages } from '../../shared/languages.ts'
import { changeSettings, removeLogo, setLogo, settingsOf } from '../actions/brand.ts'
import { languagesOf, setLanguages } from '../actions/languages.ts'
import type { Tools } from '../tools.ts'
import { about } from './about.ts'
import { languages, look, settings } from './answers.ts'
import { readBody } from './input.ts'
import type { SignedIn } from './people.ts'
import { marker, name, timeZone } from './shapes.ts'

const changeShape = z.strictObject({
  marker,
  name: name.optional(),
  timeZone: timeZone.optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, 'must be a color, such as #1f7c95')
    .toLowerCase()
    .nullable()
    .optional()
    .describe('Null for the default color'),
  versions: z
    .number()
    .int()
    .min(versionsKept.least)
    .max(versionsKept.most)
    .optional()
    .describe('How many to keep of each entry'),
})

const code = z.string().max(40)
const languagesShape = z.strictObject({
  languages: z
    .array(code)
    .min(1)
    .max(mostLanguages)
    .describe('Their codes, such as "fr" or "pt-BR", in order. One that is left out keeps its text, hidden'),
  language: code.describe('The default: shown first, and new types start in it'),
})

export function brandRoutes(tools: Tools) {
  return new Hono<SignedIn>()
    .get('/brand', about('settings', 'The settings of the whole place.', { gives: settings }), c =>
      c.json(settingsOf(c.get('person'))),
    )
    .patch(
      '/brand',
      about('settings', 'Changes them. Anything left out stays as it is.', { body: changeShape, gives: settings }),
      async c => c.json(await changeSettings(tools, c.get('person'), await readBody(c, changeShape))),
    )
    .put(
      '/brand/logo',
      about('settings', 'Replaces the logo.', { takesFile: 'a picture of up to 1 MB', gives: look }),
      async c => c.json(await setLogo(tools, c.get('person'), c.req.raw.body)),
    )
    .delete('/brand/logo', about('settings', 'Goes back to the default logo.'), async c => {
      await removeLogo(tools, c.get('person'))
      return c.body(null, 204)
    })
    .get('/languages', about('own', 'The languages entries can be written in.', { gives: languages }), c =>
      c.json(languagesOf(c.get('person'))),
    )
    .put(
      '/languages',
      about('types', 'Sets the languages in order.', { body: languagesShape, gives: languages }),
      async c => c.json(await setLanguages(tools, c.get('person'), await readBody(c, languagesShape))),
    )
}

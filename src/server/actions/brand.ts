// The settings of the whole place: its name, logo and color, and how much is kept.

import { type Look, logoAt, type Settings } from '../../shared/brand.ts'
import { Refused } from '../../shared/errors.ts'
import { shownAs } from '../../shared/files.ts'
import { needs, notFound, type Person } from '../access.ts'
import { record } from '../data/activity.ts'
import { type BrandChange, changeBrand, changeLogo, holdLogo, isLogo } from '../data/brand.ts'
import { save } from '../data/database.ts'
import { settle } from '../data/files.ts'
import type { Brand } from '../data/people.ts'
import type { Tools } from '../tools.ts'
import { type Opened, openStored, takeIn } from './files.ts'

export const lookOf = ({ color, logo }: Pick<Brand, 'color' | 'logo'>): Look => ({
  color,
  logo: logo && logoAt(logo),
})

export function settingsOf(person: Person): Settings {
  needs(person, 'settings')
  const { name, timeZone, versions, marker } = person.brand
  return { name, timeZone, versions, marker, ...lookOf(person.brand) }
}

type Change = { [Name in keyof BrandChange]?: BrandChange[Name] | undefined }

export async function changeSettings(
  { db }: Tools,
  person: Person,
  { marker, ...change }: Change & { marker: number },
): Promise<Settings> {
  const before = settingsOf(person)
  const { name = before.name, timeZone = before.timeZone, color = before.color, versions = before.versions } = change
  const after = { name, timeZone, color, versions }
  return save(db, async db => {
    if (!(await changeBrand(db, person.brand.id, marker, after)))
      throw new Refused({ code: 'changed', message: 'Someone else has just changed the settings. Look again first.' })
    const changed = Object.keys(after).filter(
      each => after[each as keyof BrandChange] !== before[each as keyof BrandChange],
    )
    await record(db, about(person, changed))
    return { ...before, ...after, marker: marker + 1 }
  })
}

const about = (person: Person, changed: string[]) => ({
  action: 'settings_changed' as const,
  brand: person.brand.id,
  user: person.id,
  details: { changed },
})

/** Replaces the logo. Nothing else shows it, so the one before isn't kept. */
export async function setLogo(
  { db, files }: Tools,
  person: Person,
  content: ReadableStream<Uint8Array> | null,
): Promise<Look> {
  needs(person, 'settings')
  // Requests as a whole can't be any larger than this either.
  const { id } = await takeIn(
    { db, files },
    person,
    { name: 'logo', content, most: 1024 * 1024 },
    async (db, { id, type }) => {
      if (shownAs(type) !== 'picture')
        throw new Refused({
          code: 'invalid_value',
          field: 'logo',
          message: 'A logo has to be a picture: PNG, JPEG, WebP, AVIF or GIF.',
        })
      await replaceLogo(db, person, id)
    },
  )
  return lookOf({ ...person.brand, logo: id })
}

export async function removeLogo({ db }: Tools, person: Person) {
  needs(person, 'settings')
  await save(db, db => replaceLogo(db, person, null))
}

async function replaceLogo(db: Tools['db'], person: Person, logo: string | null) {
  const before = await holdLogo(db, person.brand.id)
  if (before === logo) return
  await changeLogo(db, person.brand.id, logo)
  await settle(
    db,
    [before, logo].filter(each => each !== null),
    'for good',
  )
  await record(db, about(person, ['logo']))
}

/** Anyone may see a logo, because the sign-in page shows it. Any other file is "not found". */
export async function openLogo({ db, files }: Tools, id: string): Promise<Opened> {
  if (!(await isLogo(db, id))) throw notFound()
  return openStored({ db, files }, id)
}

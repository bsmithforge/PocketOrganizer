// Setup names are part of the interface, so they have one language. Entry content keeps translations.

import { expect, test } from 'vitest'
import type { EntryType } from '../../src/shared/types.ts'
import { onBothEngines } from './engines.ts'
import { makeType } from './history-tools.ts'
import { setUp } from './translating-tools.ts'

const title = { name: 'Name', kind: 'text', title: true }

onBothEngines('setup names', db => {
  test('are returned only in their canonical form and retired inputs are refused', async () => {
    const { owner, type } = await setUp(db())
    const read = (await owner.ask('GET', `/types/${type.id}`)).json as EntryType
    expect(read).not.toHaveProperty('translations')
    expect(read.fields[0]).not.toHaveProperty('translations')

    const badType = await owner.ask('PATCH', `/types/${type.id}`, {
      marker: read.marker,
      translations: { fr: { name: 'Document' } },
    })
    expect(badType.status).toBe(400)
    expect(badType.codes).toEqual(['unknown_name translations'])

    const badField = await owner.ask('PATCH', `/types/${type.id}`, {
      marker: read.marker,
      fields: [read.fields[0], { name: 'Body', kind: 'long_text', translations: { fr: { name: 'Corps' } } }],
    })
    expect(badField.status).toBe(400)
    expect(badField.codes).toEqual(['unknown_name fields.1.translations'])
  })

  test('does not accept retired option translations, view translations, or channel translations', async () => {
    const { owner, type } = await setUp(db())
    const choice = await makeType(owner, {
      name: 'Pick',
      plural: 'Picks',
      fields: [title, { name: 'Mood', kind: 'choice', options: [{ name: 'Glad' }] }],
    })
    const optionType = (await owner.ask('GET', `/types/${choice.id}`)).json as EntryType
    const mood = optionType.fields[1]!
    const option = await owner.ask('PATCH', `/types/${choice.id}`, {
      marker: optionType.marker,
      fields: [
        optionType.fields[0],
        { ...mood, options: [{ ...mood.options![0], translations: { fr: { name: 'Joyeux' } } }] },
      ],
    })
    expect(option.status).toBe(400)
    expect(option.codes).toEqual(['unknown_name fields.1.options.0.translations'])

    const view = await owner.ask('POST', '/views', {
      type: type.id,
      name: 'Board',
      translations: { fr: { name: 'Tableau' } },
    })
    expect(view.status).toBe(400)
    expect(view.codes).toEqual(['unknown_name translations'])

    const channel = await owner.ask('POST', '/channels', {
      name: 'Social',
      translations: { fr: { name: 'Social' } },
    })
    expect(channel.status).toBe(400)
    expect(channel.codes).toEqual(['unknown_name translations'])
  })
})

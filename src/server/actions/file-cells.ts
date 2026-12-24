import { Refused } from '../../shared/errors.ts'
import { isDay, localTime } from '../../shared/fields/date.ts'
import { rules } from '../../shared/fields/index.ts'
import { plain } from '../../shared/keys.ts'
import { same } from '../../shared/same.ts'
import { canPlan, takes } from '../../shared/sending.ts'
import type { Field } from '../../shared/types.ts'
import { levelFor } from '../access.ts'
import { type CellState, itemsIn, named, wordIn } from '../markdown/form.ts'
import { whenIn } from '../markdown/values.ts'
import { type Node, rawOf } from '../markdown/yaml.ts'
import type { Collect, Sides, Step } from './file-compare.ts'
import { mayNotPlan, planOf } from './sending.ts'
import { momentOf } from './sends.ts'

const untouched = (channel: string): CellState => ({
  channel,
  going: true,
  planned: null,
  hold: false,
  text: null,
  marker: 0,
  sent: [],
})

export function compareCells(sides: Sides, { notices, planned, wrong }: Collect) {
  const { person, type, now, file, base, channels, context } = sides
  const zone = person.brand.timeZone
  // Without a "releases" of its own, or in the copy given out, a file says nothing about where it goes.
  if (!file.releases && !base?.parts.releases) return
  const releases: Node = file.releases ?? { is: 'names', line: 1, pairs: [] }
  if (!type.sending) return wrong(releases.line, `"${type.plural}" aren't sent anywhere.`, 'releases')
  if (releases.is !== 'names')
    return wrong(releases.line, '"releases" holds each channel by its name, with where it goes there.', 'releases')
  const level = levelFor(person, type.id)
  const findChannel = (name: string) =>
    channels.find(
      each =>
        !each.removed &&
        (plain(each.name).trim() === plain(name).trim() ||
          Object.values(each.translations).some(one => plain(one.name ?? '').trim() === plain(name).trim())),
    )
  const pairsOf = (node: Node | undefined) => (node?.is === 'names' ? node.pairs : [])
  const baseCells = new Map(
    pairsOf(base?.parts.releases).flatMap(each => {
      const channel = findChannel(each.name)
      return channel ? [[channel.id, each.node] as const] : []
    }),
  )
  const seenChannels = new Set<string>()
  for (const { name, line, node: given } of releases.pairs) {
    // A channel with nothing after it is going there, with nothing planned yet.
    const node: Node = given.is === 'value' && given.value === null ? { is: 'names', line, pairs: [] } : given
    const channel = findChannel(name)
    if (!channel) {
      wrong(line, `There is no channel called "${name}".`, `releases.${name}`)
      continue
    }
    if (!takes(channel, context.code)) {
      wrong(line, `${channel.name} doesn't take this language.`, `releases.${name}`)
      continue
    }
    seenChannels.add(channel.id)
    if (node.is !== 'names') {
      wrong(line, `Say what is planned for ${channel.name}, such as "planned" or "hold".`, `releases.${name}`)
      continue
    }
    for (const pair of node.pairs)
      if (!['going', 'planned', 'hold', 'text', 'sent'].includes(pair.name))
        wrong(pair.line, `A channel has no "${pair.name}" here.`, `releases.${name}.${pair.name}`)
    const there = now.cells.find(each => each.channel === channel.id) ?? untouched(channel.id)
    const was = base ? (base.state.cells.find(each => each.channel === channel.id) ?? untouched(channel.id)) : undefined
    const rawBase = baseCells.get(channel.id)
    const input: Extract<Step, { cell: string }>['input'] = {}
    const after = { going: there.going, planned: there.planned, hold: there.hold, text: there.text }
    let clash = false
    for (const prop of ['going', 'planned', 'hold', 'text'] as const) {
      const given = named(node, prop)
      if (base && rawOf(given) === rawOf(rawBase && named(rawBase, prop))) continue
      let value: boolean | string | null
      if (prop === 'going' || prop === 'hold') {
        if (given && (given.is !== 'value' || typeof given.value !== 'boolean')) {
          wrong(given.line, `"${prop}" is true or false.`, `releases.${name}.${prop}`)
          continue
        }
        value = given ? (given.value as boolean) : prop === 'going'
      } else if (prop === 'planned') {
        const words = wordIn(given)
        const when = words === undefined ? null : whenIn(words, zone, notices)
        if (when === undefined) {
          wrong(
            given?.line,
            'Say when: a day, such as 2027-01-08, or a day and time, such as 2027-01-08 09:00.',
            `releases.${name}.planned`,
          )
          continue
        }
        const plan = planOf(when, zone)
        value = plan ? (plan.at ? localTime(plan.at, zone) : plan.day) : null
      } else value = (rules.long_text.check(wordIn(given) ?? '', {} as Field, zone) as string | undefined) || null
      if (same(value, there[prop])) continue
      if (was && !same(was[prop], there[prop])) clash = true
      ;(input as Record<string, unknown>)[prop] =
        prop === 'planned' && value !== null ? whenIn(value as string, zone) : value
      ;(after as Record<string, unknown>)[prop] = value
    }
    if (Object.keys(input).length) {
      if (!canPlan(person.access, level) && Object.keys(input).some(each => each !== 'text'))
        wrong(line, mayNotPlan().message, `releases.${name}`)
      planned.push({
        change: {
          about: 'release',
          part: `release:${channel.id}`,
          channel: channel.id,
          line,
          was: { going: there.going, planned: there.planned, hold: there.hold, text: there.text },
          becomes: after,
          ...(clash ? { clash: true } : {}),
        },
        steps: [{ cell: channel.id, input }],
      })
    }
    // What was sent is a record of what went out. A file can add to it, but not change it.
    const sentNode = named(node, 'sent')
    const sent = sentNode ? itemsIn(sentNode) : []
    if (!sent) {
      wrong(sentNode?.line, '"sent" is a list of when it went out.', `releases.${name}.sent`)
      continue
    }
    const inFile = new Set<string>()
    for (const item of sent) {
      const atNode = item.is === 'names' ? named(item, 'at') : undefined
      const when = whenIn(wordIn(atNode) ?? '', zone, notices)
      if (!when || isDay(when) || item.is !== 'names') {
        wrong(item.line, 'Say when it went out, as a day and time, such as 2026-12-15 09:00.', `releases.${name}.sent`)
        continue
      }
      const at = localTime(when, zone)
      inFile.add(at)
      const link = wordIn(named(item, 'link')) ?? null
      const note = wordIn(named(item, 'note')) ?? ''
      const had = there.sent.find(each => each.at === at)
      if (had) {
        if (had.link !== link || had.note !== note)
          wrong(
            item.line,
            "What was sent can't be changed from a file. Change it where it goes, on the entry's page.",
            `releases.${name}.sent`,
          )
        continue
      }
      if (was?.sent.some(each => each.at === at)) continue
      try {
        momentOf(when, person)
      } catch (error) {
        if (error instanceof Refused) wrong(item.line, error.message, `releases.${name}.sent`)
        continue
      }
      if (!canPlan(person.access, level)) wrong(item.line, mayNotPlan().message, `releases.${name}.sent`)
      const by = wordIn(named(item, 'by'))
      if (by && plain(by).trim() !== plain(person.name).trim())
        notices.add(
          `What the file records as sent is recorded by you, since you bring the file, also where it says ${by} sent it.`,
        )
      planned.push({
        change: {
          about: 'sent',
          part: `sent:${channel.id}:${at}`,
          channel: channel.id,
          line: item.line,
          becomes: { at: when, link, note },
        },
        steps: [{ sent: channel.id, at: when, link, note }],
      })
    }
    for (const each of was?.sent ?? [])
      if (!inFile.has(each.at) && there.sent.some(one => one.id === each.id))
        wrong(
          line,
          `What was sent can't be taken out from a file. ${channel.name} keeps its send of ${each.at}.`,
          `releases.${name}.sent`,
        )
  }
  // A channel that the file leaves out has nothing planned there.
  for (const there of now.cells) {
    if (seenChannels.has(there.channel)) continue
    const was = base?.state.cells.find(each => each.channel === there.channel)
    if (base && !was) continue
    const input: Extract<Step, { cell: string }>['input'] = {}
    if (!there.going) input.going = true
    if (there.planned !== null) input.planned = null
    if (there.hold) input.hold = false
    if (there.text !== null) input.text = null
    const name = channels.find(each => each.id === there.channel)?.name ?? ''
    if (was?.sent.some(each => there.sent.some(one => one.id === each.id))) {
      wrong(releases.line, `What was sent can't be taken out from a file. ${name} keeps what went out.`, 'releases')
      continue
    }
    if (!Object.keys(input).length) continue
    if (!canPlan(person.access, levelFor(person, type.id)) && Object.keys(input).some(each => each !== 'text'))
      wrong(releases.line, mayNotPlan().message, 'releases')
    planned.push({
      change: {
        about: 'release',
        part: `release:${there.channel}`,
        channel: there.channel,
        was: { going: there.going, planned: there.planned, hold: there.hold, text: there.text },
        becomes: { going: true, planned: null, hold: false, text: null },
        ...(was && !same(was, there) ? { clash: true } : {}),
      },
      steps: [{ cell: there.channel, input }],
    })
  }
}

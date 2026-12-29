import { expect, test } from 'vitest'
import { oneAtATime } from '../../src/web/bring/one-at-a-time.ts'

/** Work that ends when it is told to, with what it saw when it began. */
function setUp() {
  let newest = 0
  let going = 0
  const seen: number[] = []
  const busy: boolean[] = []
  const ends: (() => void)[] = []
  let most = 0
  const ask = oneAtATime(
    async () => {
      seen.push(newest)
      most = Math.max(most, ++going)
      await new Promise<void>(done => ends.push(done))
      going--
    },
    isBusy => busy.push(isBusy),
  )
  const end = async () => {
    ends.shift()!()
    await new Promise(done => setTimeout(done))
  }
  const change = (next: number) => {
    newest = next
    return ask()
  }
  return { change, end, seen, busy, most: () => most }
}

test('what is asked for meanwhile is done once afterwards, with the newest', async () => {
  const { change, end, seen, busy, most } = setUp()
  const first = change(1)
  change(2)
  change(3)
  expect(seen).toEqual([1])
  await end()
  expect(seen).toEqual([1, 3])
  expect(busy).toEqual([true])
  await end()
  await first
  expect(busy).toEqual([true, false])
  expect(most()).toBe(1)
  change(4)
  expect(seen).toEqual([1, 3, 4])
})

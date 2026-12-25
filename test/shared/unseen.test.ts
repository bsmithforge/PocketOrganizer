import { describe, expect, test } from 'vitest'
import { sameParts } from '../../src/shared/text/diff.ts'
import { onlyWords, withUnseen } from '../../src/shared/text/unseen.ts'

const [seen, hidden, other] = [1, 2, 3].map(n => `019b2f00-0000-7000-8000-00000000000${n}`) as [string, string, string]
const isSeen = (id: string) => id === seen
const [a, h, o] = [`entry:${seen}`, `entry:${hidden}`, `entry:${other}`]

describe('a link to an entry someone cannot see', () => {
  test('is only its words, wherever it is and however it is written', () => {
    expect(onlyWords(`See [Juniper](${h}) and [Pip](${a}).`, isSeen)).toBe(`See Juniper and [Pip](${a}).`)
    expect(onlyWords(`[**Ju**niper](${h} "Her page")`, isSeen)).toBe('**Ju**niper')
    expect(onlyWords(`- [x](${o})\n\n| a |\n| - |\n| [y](${h}) |`, isSeen)).toBe('- x\n\n| a |\n| - |\n| y |')
    expect(onlyWords(`[her][j] and [j][]\n\n[j]: ${h} "Juniper"\n`, isSeen)).toBe('her and j\n\n\n')
    expect(onlyWords(`See <${h}> and ![a picture](${h}) [![p](${h})](${h}) [](${h})`, isSeen)).toBe('See  and   ')
    // Nothing else is touched, also what only looks like a link.
    const odd = `\`[x](${h})\` \\[x](${h}) [x](entry:juniper) [x](https://example.com)`
    expect(onlyWords(odd, isSeen)).toBe(odd)
    expect(onlyWords('', isSeen)).toBe('')
  })

  test('goes back where its words still are, and goes with them', () => {
    const before = `See [Juniper](${h} "Her page") today, and [Pip](${a}).\n\nAlso [the farm][f].\n\n[f]: ${h}\n`
    const shown = onlyWords(before, isSeen)
    expect(shown).toBe(`See Juniper today, and [Pip](${a}).\n\nAlso the farm.\n\n\n`)
    expect(withUnseen(before, shown, isSeen)).toBe(before)

    // Changed around it, the link stays. A link by reference comes back with its address in it.
    const changed = shown.replace('today', 'tomorrow').replace('Also', 'And').replace(/\n+$/, '')
    expect(withUnseen(before, changed, isSeen)).toBe(
      `See [Juniper](${h} "Her page") tomorrow, and [Pip](${a}).\n\nAnd [the farm](${h}).`,
    )
    // Its words changed inside, or in part, the link goes around what is left of them.
    expect(withUnseen(before, shown.replace('the farm', 'the old farm'), isSeen)).toContain(`[the old farm](${h})`)
    expect(withUnseen(before, shown.replace('the farm', 'the big farm'), isSeen)).toContain(`[the big farm](${h})`)
    expect(withUnseen(before, shown.replace('the farm', 'the farmer'), isSeen)).toContain(`Also the farmer.`)
    // Without its words, or with others in their place, it is gone.
    const gone = withUnseen(before, shown.replace('Juniper ', '').replace('the farm', 'a barn'), isSeen)
    expect(gone).toBe(`See today, and [Pip](${a}).\n\nAlso a barn.\n\n\n`)
    expect(withUnseen(before, shown.replace('Juniper', 'Juniperr'), isSeen)).toContain('See Juniperr today')
    expect(withUnseen(`[Juniper's farm](${h})`, "Pip's barn", isSeen)).toBe("Pip's barn")
  })

  test('comes back only where it reads the same as what was saved', () => {
    const before = `One [two three](${h}) four`
    // Bold that now starts inside its words would end up inside the link, so the link stays out.
    const bold = 'One two **three four**'
    expect(withUnseen(before, bold, isSeen)).toBe(bold)
    // A link someone wrote over its words stays theirs.
    const over = `One [two three](${a}) four five`
    expect(withUnseen(before, over, isSeen)).toBe(over)
    // Words split over two paragraphs can't be one link. Another link that can come back still does.
    const both = `One [two](${h}) [three](${h}) four`
    expect(withUnseen(both, 'One two\n\nthree five', isSeen)).toBe(`One [two](${h})\n\n[three](${h}) five`)
    expect(withUnseen(before, 'One two\n\nthree four', isSeen)).toBe('One two\n\nthree four')
    // What would read differently beside it, such as a mark that makes a picture, or text that a web address is in.
    expect(withUnseen(before, 'One !two three four', isSeen)).toBe('One !two three four')
    expect(withUnseen(before, 'One *two three* four', isSeen)).toBe(`One *[two three](${h})* four`)
    const address = `See!www.example.com [two three](${h}) four`
    expect(withUnseen(address, 'See!www.example.com two three five', isSeen)).toBe(
      `See!www.example.com [two three](${h}) five`,
    )
  })

  test('with no words goes where the text beside it still is', () => {
    const before = `See <${h}> soon.\n\n[f]: ${h}\n\nThe end.`
    const shown = onlyWords(before, isSeen)
    // An address kept apart is only needed by the links that use it, which go back with the address in them.
    expect(withUnseen(before, shown.replace('soon', 'later'), isSeen)).toBe(`See <${h}> later.\n\n\n\nThe end.`)
    expect(withUnseen(before, 'All new.', isSeen)).toBe('All new.')
  })

  test('can be left out on purpose', () => {
    const before = `[One](${h}) and [two](${o})`
    const after = 'One and two!'
    expect(withUnseen(before, after, isSeen)).toBe(`[One](${h}) and [two](${o})!`)
    expect(withUnseen(before, after, isSeen, id => id === other)).toBe(`One and [two](${o})!`)
  })

  test('is quick to put back in a long text', () => {
    const paragraphs = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i} has [a link](${h}) in it.`)
    const before = paragraphs.join('\n\n')
    const after = onlyWords(before, isSeen).replace('Paragraph 1500 ', 'Changed ').replaceAll('in it', 'here')
    const started = performance.now()
    const back = withUnseen(before, after, isSeen)
    expect(performance.now() - started).toBeLessThan(2000)
    expect(back.match(/entry:/g)).toHaveLength(3000)
    expect(back).toContain(`Changed has [a link](${h}) here.`)
  })
})

describe('what two texts have the same', () => {
  test('is found by lines, and by words in the lines that changed', () => {
    const [x, y] = ['one two\nthree four\nfive\n', 'one two\nthree and four\nfive\n']
    const runs = sameParts(x, y)
    const kept = runs.map(([from, , n]) => x.slice(from, from + n))
    expect(kept.join('')).toBe('one two\nthree four\nfive\n')
    for (const [from, to, n] of runs) expect(y.slice(to, to + n)).toBe(x.slice(from, from + n))
    expect(sameParts('', 'a')).toEqual([])
    expect(sameParts('Juniper', 'Pepper')).toEqual([])
  })
})

// One color decides all the others, so the hardest ones must still leave text readable.

import { expect, test } from '@playwright/test'

// Cyan and its neighbours, the palest and darkest, and the ones in the middle.
const hardest = ['#00ffff', '#00dcc1', '#5bfff2', '#00d7f3', '#ffff00', '#ffc2ea', '#ffffff', '#000000', '#808080']

const text = [
  ['--primary-foreground', '--primary'],
  ['--link', '--background'],
  ['--link', '--card'],
  ['--foreground', '--background'],
  ['--foreground', '--card'],
  ['--muted-foreground', '--background'],
  ['--muted-foreground', '--card'],
  ['--muted-foreground', '--muted'],
]
const ring = [
  ['--ring', '--background'],
  ['--ring', '--card'],
]

for (const scheme of ['light', 'dark'] as const)
  test(`the hardest colors stay readable, in ${scheme}`, async ({ browser }) => {
    const page = await (await browser.newContext({ colorScheme: scheme })).newPage()
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    const found = await page.evaluate(
      ([colors, text, ring]) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 1
        const draw = canvas.getContext('2d', { willReadFrequently: true })!
        const rgb = (css: string) => {
          draw.clearRect(0, 0, 1, 1)
          draw.fillStyle = '#000'
          draw.fillStyle = css
          draw.fillRect(0, 0, 1, 1)
          return [...draw.getImageData(0, 0, 1, 1).data.slice(0, 3)]
        }
        const light = (c: number[]) => {
          const [r, g, b] = c.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
        }
        const ratio = (a: string, b: string) => {
          const [x, y] = [light(rgb(a)), light(rgb(b))].sort((m, n) => n - m)
          return (x! + 0.05) / (y! + 0.05)
        }
        const root = document.documentElement
        const bad: string[] = []
        for (const color of colors) {
          root.style.setProperty('--chosen-brand', color)
          const style = getComputedStyle(root)
          const value = (name: string) => style.getPropertyValue(name)
          for (const [least, pairs] of [
            [4.5, text],
            [3, ring],
          ] as const)
            for (const [on, under] of pairs as string[][]) {
              const got = ratio(value(on!), value(under!))
              if (got < least) bad.push(`${color}: ${on} on ${under} is ${got.toFixed(2)} to 1, needs ${least}`)
            }
        }
        root.style.removeProperty('--chosen-brand')
        return bad
      },
      [hardest, text, ring] as const,
    )
    expect(found).toEqual([])
  })

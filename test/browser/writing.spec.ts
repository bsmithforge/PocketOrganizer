import { expect, type Page, test } from '@playwright/test'
import { addEntry, addType, openAsOwner, removeTypes } from './people.ts'

test.beforeEach(({ page }) => openAsOwner(page))
test.afterEach(({ page }) => removeTypes(page))

const name = { name: 'Name', kind: 'text', title: true }
const post = { name: 'Post', plural: 'Posts', fields: [name, { name: 'Body', kind: 'rich_text' }] }
const body = (page: Page) => page.getByRole('textbox', { name: 'Body' })
/** Only those of the text. The note below it has the same ones. */
const tool = (page: Page, name: string | RegExp) =>
  page.getByRole('toolbar', { name: 'Formatting' }).first().getByRole('button', { name, exact: true })
const linkBox = (page: Page) => page.getByRole('combobox', { name: 'An address, or a name to find here' })

/** Opens a new entry with this text in it, and puts the cursor there. */
async function write(page: Page, text?: string) {
  const { id } = await addEntry(page, await addType(page, post), { name: 'Winter', ...(text ? { body: text } : {}) })
  await page.goto(`/entries/${id}`)
  await body(page).click()
  return id as string
}

/** Waits for what is saved, because that happens a little after the last change. */
const expectSaved = (page: Page, id: string, text: string) =>
  expect
    .poll(async () => (await (await page.request.get(`/api/v1/entries/${id}`)).json()).values.body, { timeout: 8000 })
    .toBe(text)

/** As if this was copied in another program. */
const paste = (page: Page, { html = '', text = '' }) =>
  body(page).evaluate(
    (element, [html, text]) => {
      const clipboardData = new DataTransfer()
      if (html) clipboardData.setData('text/html', html)
      if (text) clipboardData.setData('text/plain', text)
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    },
    [html, text] as const,
  )

test('text is formatted with the buttons and the "/" menu, and opens again as it was', async ({ page }) => {
  const id = await write(page)
  await page.keyboard.type('Goats')
  await tool(page, 'Style: Text').click()
  await page.getByRole('menuitemradio', { name: 'Heading 2' }).click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Feed ')
  await tool(page, 'Bold').click()
  await page.keyboard.type('twice')
  await tool(page, 'Bold').click()
  await page.keyboard.type(' a day')
  await page.keyboard.press('Enter')

  // By another word for it, and without the mouse.
  await page.keyboard.type('/todo')
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['Checklist'])
  await page.keyboard.press('Enter')
  await page.keyboard.type('Hay')
  await body(page).getByRole('checkbox', { name: 'Hay' }).check()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')

  await page.keyboard.type('/')
  await page.getByRole('option', { name: 'Table' }).click()
  for (const word of ['Name', 'Age', 'Horns']) {
    await page.keyboard.type(word)
    await page.keyboard.press('Tab')
  }
  await page.keyboard.type('Juniper')
  // Enter goes down, because a cell holds one line.
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fern')
  const table =
    '| Name    | Age | Horns |\n| ------- | --- | ----- |\n| Juniper |     |       |\n| Fern    |     |       |'
  const text = `## Goats\n\nFeed **twice** a day\n\n- [x] Hay\n\n${table}`
  await expectSaved(page, id, text)

  await page.reload()
  await expect(body(page).getByRole('heading', { name: 'Goats', level: 2 })).toBeVisible()
  await expect(body(page).getByRole('checkbox', { name: 'Hay' })).toBeChecked()
  await expect(body(page).getByRole('row')).toHaveCount(3)
})

test('a checklist that ends with an empty line is still a checklist later', async ({ page }) => {
  await write(page)
  await page.keyboard.type('[ ] Hay\n')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(body(page).getByRole('checkbox', { name: 'Hay' })).toBeVisible()
})

test('a link leads to an address or to another entry', async ({ page }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  const mara = await addEntry(page, person, { name: 'Mara Quill' })
  const id = await write(page, 'Mara')
  await page.keyboard.press('ControlOrMeta+a')
  await tool(page, 'Link').click()
  await expect(linkBox(page)).toBeFocused()
  await page.keyboard.type('javascript:alert(1)')
  await expect(page.getByText('Nothing you can see has these words in its name.')).toBeVisible()
  await linkBox(page).fill('mara')
  await page.getByRole('option', { name: 'Mara Quill' }).click()
  await expectSaved(page, id, `[Mara](entry:${mara.id})`)

  // It can be followed from where it is, and back.
  await body(page).getByRole('link', { name: 'Mara' }).click()
  await page.getByRole('dialog', { name: 'Link' }).getByRole('link', { name: 'Mara Quill' }).click()
  await expect(page.locator('[data-part=linked-from]').getByText('Linked from')).toBeVisible()
  await page.getByRole('link', { name: 'Winter' }).click()

  await body(page).getByRole('link', { name: 'Mara' }).click()
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await linkBox(page).fill('mailto:mara@example.com')
  await page.getByRole('option', { name: 'mara@example.com' }).click()
  await expectSaved(page, id, '[Mara](mailto:mara@example.com)')
})

test('pressing Enter for a link to nothing leaves the text alone', async ({ page }) => {
  await write(page, 'Meet Mara at noon')
  await body(page)
    .getByText('Meet')
    .dblclick({ position: { x: 50, y: 10 } })
  expect(await page.evaluate(() => String(getSelection()))).toBe('Mara')
  await tool(page, 'Link').click()
  await expect(linkBox(page)).toBeFocused()
  await page.keyboard.type('nobody')
  await expect(page.getByText('Nothing you can see has these words in its name.')).toBeVisible()
  await page.keyboard.press('Enter')
  // Anything that Enter did to the text has happened once this arrives.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  await expect(body(page).getByRole('paragraph')).toHaveText(['Meet Mara at noon'])
})

test('what cannot be edited is kept, and everything around it can', async ({ page }) => {
  const rest = '*  star\n\n<div class="x">\n  <p>Kept</p>\n</div>\n\n[^1]: Small *one*.'
  const id = await write(page, `Press <kbd>C</kbd> twice.[^1]\n\n${rest}`)
  await expect(body(page).getByText('Part of a web page')).toBeVisible()
  await body(page)
    .getByText('Press')
    .click({ position: { x: 1, y: 10 } })
  await page.keyboard.type('Now ')
  await expectSaved(page, id, `Now Press <kbd>C</kbd> twice.[^1]\n\n${rest}`)
})

test('parts of a text are moved by keyboard, with the menu and by dragging', async ({ page }) => {
  const id = await write(page, 'One\n\nTwo\n\nThree')
  const grip = page.getByRole('button', { name: 'Move or delete this part' })
  // A text at rest reads as text: the grip only shows while it is pointed at or being written.
  await body(page).blur()
  await page.mouse.move(0, 0)
  await expect(grip).toBeHidden()
  await body(page).getByText('One').hover()
  await expect(grip).toBeVisible()
  /** The grip follows the mouse, which a test moves faster than anyone can. */
  const point = async (word: string) => {
    const part = body(page).getByText(word)
    await part.hover()
    const top = (await part.boundingBox())!.y
    await expect.poll(async () => Math.abs((await grip.boundingBox())!.y - top)).toBeLessThan(10)
  }
  await body(page).getByText('Two').click()
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expectSaved(page, id, 'Two\n\nOne\n\nThree')
  await point('One')
  await grip.click()
  await page.getByRole('menuitem', { name: 'Move down' }).click()
  await expectSaved(page, id, 'Two\n\nThree\n\nOne')
  await point('One')
  await grip.dragTo(body(page).getByText('Two'), { targetPosition: { x: 2, y: 3 } })
  await expectSaved(page, id, 'One\n\nTwo\n\nThree')
})

test('the keyboard can leave the text', async ({ page }) => {
  await write(page, '- One')
  await page.keyboard.type(' /')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(body(page)).toBeFocused()
  // In a list, Tab moves the line in or out. After Escape it goes to what is next to the text.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+Tab')
  await expect(tool(page, /^Style: /)).toBeFocused()
})

// These are written by hand, after what each program puts on the clipboard.
const sample = {
  word: `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {font-size:11.0pt} --></style></head><body>
<!--[if gte mso 9]><xml><o:OfficeDocumentSettings></o:OfficeDocumentSettings></xml><![endif]-->
<h1 style='color:#2F5496'><span lang=EN-US>Goats in
winter<o:p></o:p></span></h1>
<p class=MsoNormal><span style='color:red'>Feed <b style='mso-bidi-font-weight:normal'>twice</b> a <i>day</i>, or ask <a href="mailto:vet@example.com">the vet</a>.<o:p></o:p></span></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
${[
  [1, '·', 'Hay'],
  [1, '·', 'Water'],
  [2, 'o', 'In a bucket'],
]
  .map(
    ([level, mark, text]) =>
      `<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>`,
  )
  .join('\n')}
<table class=MsoTableGrid><tr><td style='background:yellow'><p class=MsoNormal>Name<o:p></o:p></p></td><td><p class=MsoNormal>Age</p></td></tr><tr><td><p class=MsoNormal>Juniper</p></td><td><p class=MsoNormal>4</p><p class=MsoNormal>years</p></td></tr></table></body></html>`,
  online: `<div class="OutlineElement"><p class="Paragraph"><span class="TextRun" style="font-weight:normal">Feed </span><span class="TextRun" style="font-weight:bold">twice</span><span class="TextRun" style="font-weight:normal"> a </span><span class="TextRun" style="font-style:italic">day</span><span class="EOP">&nbsp;</span></p></div>
${[
  [1, 'Hay'],
  [1, 'Water'],
  [2, 'In a bucket'],
]
  .map(
    ([level, text]) =>
      `<div class="ListContainerWrapper"><ul role="list"><li data-listid="1" data-aria-level="${level}" role="listitem"><p class="Paragraph"><span class="TextRun" style="font-weight:normal">${text}</span><span class="EOP">&nbsp;</span></p></li></ul></div>`,
  )
  .join('')}`,
  google: `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-size:20pt;font-weight:400">Goats in winter</span></h1><p dir="ltr"><span style="color:#000;font-weight:400">Feed </span><span style="font-weight:700">twice</span><span style="font-weight:400"> a </span><span style="font-weight:400;font-style:italic">day</span><span style="font-weight:400">, see </span><a href="https://www.google.com/url?q=https://example.com/hay&amp;sa=D"><span style="color:#1155cc;text-decoration:underline">the hay page</span></a></p><br><ul><li dir="ltr" aria-level="1"><p role="presentation"><span style="font-weight:400">Hay</span></p></li><li dir="ltr" aria-level="1"><p role="presentation"><span style="font-weight:400">Water</span></p></li><ul><li dir="ltr" aria-level="2"><p role="presentation"><span style="font-weight:400">In a bucket</span></p></li></ul></ul><p><img src="https://example.com/goat.png"></p></b>`,
}
const list = '- Hay\n- Water\n  - In a bucket'

test('text from Word comes out clean', async ({ page }) => {
  const id = await write(page)
  await paste(page, { html: sample.word })
  const words = 'Feed **twice** a *day*, or ask [the vet](mailto:vet@example.com).'
  const table = '| Name    | Age     |\n| ------- | ------- |\n| Juniper | 4 years |'
  await expectSaved(page, id, `# Goats in winter\n\n${words}\n\n${list}\n\n${table}`)
})

test('text from Word on the web comes out clean', async ({ page }) => {
  const id = await write(page)
  await paste(page, { html: sample.online })
  await expectSaved(page, id, `Feed **twice** a *day*\n\n${list}`)
})

test('text from Google Docs comes out clean', async ({ page }) => {
  const id = await write(page)
  await paste(page, { html: sample.google })
  await expect(page.getByText('1 picture was left out, because it is on another website')).toBeVisible()
  const words = 'Feed **twice** a *day*, see [the hay page](https://example.com/hay)'
  await expectSaved(page, id, `# Goats in winter\n\n${words}\n\n${list}`)
})

test('pasted Markdown becomes formatted, and other plain text stays as it is', async ({ page }) => {
  const id = await write(page)
  await paste(page, { text: '## Goats\n\n- **Hay**\n- Water' })
  await expectSaved(page, id, '## Goats\n\n- **Hay**\n- Water')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await paste(page, { text: 'A pen of 2 * 3 * 4 metres' })
  await expect(body(page)).toHaveText('A pen of 2 * 3 * 4 metres')
})

test('the menu of a part acts on that part, not on the one with the cursor', async ({ page }) => {
  const id = await write(page, 'One\n\nTwo\n\nThree\n\nFour')
  const grip = page.getByRole('button', { name: 'Move or delete this part' })
  const three = body(page).getByText('Three')
  await body(page).getByText('One').click()
  await three.hover()
  const top = (await three.boundingBox())!.y
  await expect.poll(async () => Math.abs((await grip.boundingBox())!.y - top)).toBeLessThan(10)
  await grip.click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()
  await expectSaved(page, id, 'One\n\nThree\n\nTwo\n\nFour')
  await body(page).getByText('Four').hover()
  await grip.click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expectSaved(page, id, 'One\n\nThree\n\nTwo')
})

test('a link is changed between an address, a mail address and an entry', async ({ page }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  const mara = await addEntry(page, person, { name: 'Mara Quill' })
  const id = await write(page, 'Meet [Mara](https://one.example.com) now')
  const change = async (to: string, option: string) => {
    await body(page).getByRole('link', { name: 'Mara' }).click()
    await page.getByRole('button', { name: 'Change', exact: true }).click()
    await expect(linkBox(page)).toBeFocused()
    await linkBox(page).fill(to)
    await page.getByRole('option', { name: option }).click()
  }
  // Enter before anything was changed leaves the link as it was.
  await body(page).getByRole('link', { name: 'Mara' }).click()
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(linkBox(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await expect(body(page).getByRole('paragraph')).toHaveText(['Meet Mara now'])
  await expectSaved(page, id, 'Meet [Mara](https://one.example.com) now')
  await change('mara', 'Mara Quill')
  await expectSaved(page, id, `Meet [Mara](entry:${mara.id}) now`)
  await change('mailto:x@y.org', 'x@y.org')
  await expectSaved(page, id, 'Meet [Mara](mailto:x@y.org) now')
  await change('z@y.org', 'z@y.org')
  await expectSaved(page, id, 'Meet [Mara](mailto:z@y.org) now')
  await change('https://two.example.com', 'https://two.example.com')
  await expectSaved(page, id, 'Meet [Mara](https://two.example.com) now')
  // A link can also be taken away from where it is.
  await body(page).getByRole('link', { name: 'Mara' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expectSaved(page, id, 'Meet Mara now')
})

test('the small window of a link follows the cursor, and leaves with Escape', async ({ page }) => {
  await write(page, 'A [first](https://one.example.com) and [second](https://two.example.com) one')
  const window = page.getByRole('dialog', { name: 'Link' })
  await body(page).getByRole('link', { name: 'first' }).click()
  await expect(window).toContainText('one.example.com')
  await body(page).getByRole('link', { name: 'second' }).click()
  await expect(window).toContainText('two.example.com')
  await body(page).getByRole('link', { name: 'second' }).click()
  await expect(window).toContainText('two.example.com')
  await page.keyboard.press('Escape')
  await expect(window).toHaveCount(0)
  await expect(body(page)).toBeFocused()
  await body(page).getByRole('link', { name: 'first' }).click()
  await page.getByRole('textbox', { name: 'Name' }).click()
  await expect(window).toHaveCount(0)
})

test('a checklist with only an empty line is still a checklist later', async ({ page }) => {
  await write(page)
  await page.keyboard.type('[ ] ')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(body(page).getByRole('checkbox')).toHaveCount(1)
})

test('stars and underscores stay as they are, unless they make something formatted', async ({ page }) => {
  const id = await write(page)
  await page.keyboard.type('2 * 3 * 4 and *a* _b_ **c d** __e__ ~~f~~ ')
  await expect(body(page).locator('em')).toHaveText(['a', 'b'])
  await expect(body(page).locator('strong')).toHaveText(['c d', 'e'])
  await expect(body(page).locator('s')).toHaveText('f')
  await expect(body(page)).toContainText('2 * 3 * 4 and')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  // A paste made with Shift is not turned into anything.
  await page.keyboard.down('Shift')
  await paste(page, { text: '**bold** here' })
  await page.keyboard.up('Shift')
  await expect(body(page)).toHaveText('**bold** here')
  await expect(body(page).locator('strong')).toHaveCount(0)
  await expectSaved(page, id, '\\*\\*bold\\*\\* here')
})

test('the bold of Word and the wrapper of Google Docs are told apart', async ({ page }) => {
  const id = await write(page)
  await paste(page, { html: "<p class=MsoNormal>Feed <b style='mso-bidi-font-weight:normal'>twice</b> a day</p>" })
  await expectSaved(page, id, 'Feed **twice** a day')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  const wrapper = '<b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span>Plain</span></p></b>'
  await paste(page, { html: wrapper })
  await expect(body(page)).toHaveText('Plain')
  await expect(body(page).locator('strong')).toHaveCount(0)
})

test('a table from Google Docs has no width of its own, and a paragraph can be a heading', async ({ page }) => {
  const id = await write(page)
  const cell = (text: string) => `<td><p dir="ltr"><span>${text}</span></p></td>`
  const table = `<table style="table-layout:fixed;width:602px"><colgroup><col width="301"/><col width="301"/></colgroup><tbody><tr>${cell('A')}${cell('B')}</tr><tr>${cell('1')}${cell('2')}</tr></tbody></table>`
  await paste(page, { html: `<b style="font-weight:normal" id="docs-internal-guid-1">${table}</b>` })
  await expect(body(page).getByRole('row')).toHaveCount(2)
  expect(
    await body(page)
      .locator('table, col')
      .evaluateAll(all => all.map(each => each.outerHTML).join('')),
  ).not.toMatch(/602|301|(?<!min-)width/)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await paste(page, { html: '<p role="heading" aria-level="2">Goats</p><p>Feed</p>' })
  await expectSaved(page, id, '## Goats\n\nFeed')
})

test('on a phone the tools stay below the header while a long text is read', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await write(page, Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n\n'))
  await body(page).getByText('Line 20').click()
  await page.mouse.wheel(0, 900)
  const bar = page.getByRole('toolbar', { name: 'Formatting' }).first()
  const header = page.locator('header').first()
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeCloseTo((await header.boundingBox())!.height, 0)
  await expect(bar.getByRole('button', { name: 'Bold', exact: true })).toBeInViewport()
  // Its second row has no divider left over from the first.
  expect(
    await bar.locator('[role="separator"]').evaluateAll(all => all.map(each => each.getBoundingClientRect().width)),
  ).toEqual([0, 0, 0])
})

test('a note that links in its text shows up on that entry, and does not list it twice', async ({ page }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  const mara = await addEntry(page, person, { name: 'Mara Quill' })
  const { id } = await addEntry(page, await addType(page, post), { name: 'Winter' })
  await page.goto(`/entries/${id}`)
  const note = page.getByRole('textbox', { name: 'Note', exact: true })
  await note.click()
  await page.keyboard.type('Met Mara today')
  await note.getByText('Met Mara today').dblclick({ position: { x: 45, y: 8 } })
  await page.getByRole('toolbar', { name: 'Formatting' }).last().getByRole('button', { name: 'Link' }).click()
  await linkBox(page).fill('mara')
  await page.getByRole('option', { name: 'Mara Quill' }).click()
  await page.getByRole('button', { name: 'Add note' }).click()
  const added = page.getByRole('listitem').filter({ hasText: 'Met Mara today' })
  await expect(added).toBeVisible()
  // The link in its text is the only place where it is.
  await expect(added.getByRole('link')).toHaveText(['Mara'])
  await page.goto(`/entries/${mara.id}`)
  await expect(page.getByRole('listitem').filter({ hasText: 'Met Mara today' })).toContainText('Written in')
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Met Mara today' }).getByRole('link', { name: 'Mara Quill' }),
  ).toHaveCount(0)
})

test('a note is not offered what its text already links to', async ({ page }) => {
  const person = await addType(page, { name: 'Person', plural: 'People', fields: [name] })
  await addEntry(page, person, { name: 'Mara Quill' })
  await addEntry(page, person, { name: 'Mara Quinn' })
  const { id } = await addEntry(page, await addType(page, post), { name: 'Winter' })
  await page.goto(`/entries/${id}`)
  const note = page.getByRole('textbox', { name: 'Note', exact: true })
  await note.click()
  await page.keyboard.type('Met Mara today')
  await note.getByText('Met Mara today').dblclick({ position: { x: 45, y: 8 } })
  await page.getByRole('toolbar', { name: 'Formatting' }).last().getByRole('button', { name: 'Link' }).click()
  await linkBox(page).fill('mara quill')
  await page.getByRole('option', { name: 'Mara Quill' }).click()
  const more = page.getByRole('combobox', { name: 'What the note links to' })
  await more.click()
  await expect(page.getByLabel('Find something to link to').last()).toBeFocused()
  await page.keyboard.type('mara')
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([/Mara Quinn/])
  await page.keyboard.press('Escape')
  // Once the link is gone from the text, it can be chosen here.
  await note.getByRole('link', { name: 'Mara' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await more.click()
  await expect(page.getByLabel('Find something to link to').last()).toBeFocused()
  await page.keyboard.type('mara')
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText([/Mara Quinn/, /Mara Quill/])
})

test('the small window of a link is reached with Tab, and works from the keyboard', async ({ page }) => {
  const id = await write(page, 'A [first](https://one.example.com) and more')
  const window = page.getByRole('dialog', { name: 'Link' })
  const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent)
  await body(page).getByRole('link', { name: 'first' }).click()
  await expect(window).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(window.getByRole('link')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(body(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(window.getByRole('button', { name: 'Change' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(window.getByRole('button', { name: 'Remove' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(body(page)).toBeFocused()
  expect(await focused(page)).toContain('first')
  // Change and Remove, and Escape from inside.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(linkBox(page)).toBeFocused()
  await linkBox(page).fill('https://two.example.com')
  await page.getByRole('option', { name: 'https://two.example.com' }).click()
  await expectSaved(page, id, 'A [first](https://two.example.com) and more')
  await body(page).getByRole('link', { name: 'first' }).click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(window).toHaveCount(0)
  await expect(body(page)).toBeFocused()
  // It opens again once the cursor has been somewhere else.
  await body(page).getByText('and more').click()
  await body(page).getByRole('link', { name: 'first' }).click()
  await expect(window).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expectSaved(page, id, 'A first and more')
})

test('Tab goes into the small window of a link in the first item of a list, and indents the second', async ({
  page,
}) => {
  const id = await write(page, '- [one](https://one.example.com)\n- [two](https://two.example.com)')
  await body(page).getByRole('link', { name: 'one' }).click()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('dialog', { name: 'Link' }).getByRole('link')).toBeFocused()
  await page.keyboard.press('Escape')
  await body(page).getByRole('link', { name: 'two' }).click()
  await page.keyboard.press('Tab')
  await expect(body(page)).toBeFocused()
  await expectSaved(page, id, '- [one](https://one.example.com)\n  - [two](https://two.example.com)')
})

test('a space typed in a note just before its editor has loaded stays', async ({ page }) => {
  const { id } = await addEntry(page, await addType(page, post), { name: 'Winter' })
  let arrive = () => {}
  const wait = new Promise<void>(done => {
    arrive = done
  })
  await page.route('**/assets/editor-*.js', async route => {
    await wait
    await route.continue()
  })
  await page.goto(`/entries/${id}`)
  const note = page.getByRole('textbox', { name: 'Note', exact: true })
  await note.click()
  await page.keyboard.type('Met ')
  const loaded = page.waitForResponse(/\/assets\/editor-/)
  arrive()
  await (await loaded).finished()
  await page.waitForTimeout(300)
  await page.keyboard.type('Mara')
  await expect(note).toHaveAttribute('contenteditable', 'true')
  await expect(note).toHaveText('Met Mara')
  // And then it stays, also after a space or a new line at the end.
  await page.keyboard.type(' ')
  await expect(note).toHaveAttribute('contenteditable', 'true')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('listitem').filter({ hasText: 'Met Mara' })).toBeVisible()
})

test('everything else works when the editor cannot be loaded', async ({ page }) => {
  const { id } = await addEntry(page, await addType(page, post), { name: 'Winter', body: 'Kept' })
  await page.route('**/assets/editor-*.js', route => route.abort())
  await page.goto(`/entries/${id}`)
  await expect(page.getByText("The editor couldn't be loaded.").first()).toBeVisible()
  await page.getByRole('textbox', { name: 'Name' }).fill('Spring')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const { title, values } = await (await page.request.get(`/api/v1/entries/${id}`)).json()
  expect([title, values.body]).toEqual(['Spring', 'Kept'])
})

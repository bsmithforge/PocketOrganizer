# Admin interface

What people see, and the habits that keep it consistent.

## Layout

A sidebar lists the content types, then the calendar, files, people and settings. A top bar shows where you are and how to go up a level. The dashboard shows counts, recent changes and what is scheduled. [Calendar and dashboard](calendar-and-dashboard.md) has the details.

Two changes came from watching it being used:

- **One way to go up.** Every screen had its own back link, and no two matched. They replaced them all with the same trail at the top.
- **Personal layout.** People can reorder and hide sidebar items. The choice is saved to their account, after an earlier version kept it in one browser only.

A command palette opens with Cmd+K or Ctrl+K, finds entries and jumps to any screen.

## Lists

Each type has a table with its chosen columns, sorting, filters, search and paging. Rows have a menu for edit, duplicate, view and trash. Several can be selected to publish, trash or tag together. A separate tab shows the trash.

Changes to a list wait for the server before the confirmation closes, so errors appear where the person is looking.

## The entry screen

The text is in the middle, with a settings panel at the side for state, schedule, language versions, author, categories and history. The panel can be resized and its sections reordered. On a phone it becomes a sheet that slides up. Save and publish always stay visible.

## Habits worth copying

- **Standard parts.** Buttons, inputs and dialogs always come from one component set, never built per screen. Colours are named by purpose, so dark mode works by itself.
- **Every confirmation works the same way**, and shows the server's actual reason when something fails.
- **No empty result when access is missing.** A "not allowed" answer must never look like an empty list.
- **Languages.** All text goes through translation, with plurals handled properly and no sentences glued together from pieces. Over 40 languages are included. A test language with altered letters makes missed text stand out.
- **Right to left.** Spacing is written as "start" and "end", never "left" and "right", so Arabic and Hebrew work without separate styles.
- **Keyboard and screen readers.** Dragging always has a keyboard alternative, results are announced, and focus returns to a sensible place after a dialog closes.
- **Waiting.** Layouts keep their size while loading, so nothing jumps.

## First visit

A welcome message appears once, then stays away. Empty lists explain what the thing is for and offer a button to make the first one.

## Branding

The admin can have its own name, logo and favicon. Colours can't be changed there, and this is set in the site's code.

## Making forms lighter

Later versions reworked several screens, each after counting what got in the way. Read again on 18 December 2026, when our own entry had become a long form.

What they found:

- **Everything open at once.** A page made of nine blocks showed nine open forms, one after another. Reaching the eighth meant scrolling past every field of the seven above it.
- **Everything the same weight.** The headline looked like every other field, and a one-line subheading took the height of a paragraph.
- **Danger always in view.** Each of the nine blocks showed a red delete button before anyone asked to delete anything.
- **A trip through a dialog for each item.** Building a menu took one dialog per link, and one more to put a link under another.

What they changed:

- **Closed, with one line that sums it up.** Blocks start closed. A closed one shows its icon, its name and its first words, and opens where it is.
- **What it says first, settings after.** In an open block, its text runs the full width and the headline is larger. Settings follow as quiet rows, the label at the start and the value at the end. A few rarely used ones sit in a closed "Advanced" row that shows its value.
- **Chosen by the kind of field,** never by the names in a particular site, so the same layout works for any block.
- **No box until it is reached for:** a light fill on hover, an edge while editing. Text boxes start one line tall and grow.
- **Short things share a line,** such as a button's text and where it goes.
- **One menu for the rest.** Duplicate, move and delete went into a "⋯" menu on each row. Deleting shows a notice with Undo, and only what can't be brought back asks first.
- **Lists you type into.** A list with one value per item became lines, with Enter for the next one.
- **The same way up everywhere,** after every screen had built its own.

How they make sure:

- **Each change of the interface starts as a short plan** from a counted case, such as "nine blocks, each an open form", saying what someone will see before any code.
- **A clickable mock-up comes with it,** with numbered notes, and shows the layouts that were turned down.
- **Journeys tried by someone who knows nothing of the code.** A journey gives a person, a goal, what they know and the text they have, and never where to click. The tester gets only that, a browser and an address. After each step they note what they tried, what they expected and what happened. A separate check confirms the result through the API, because the tester's word isn't proof. The result is one of: passed, passed with friction, failed in the product, failed to run, or unclear. Friction is reported apart from the result.
- **Pictures of each screen are compared** on every pull request, and someone accepts a change before it goes in.

## For PocketOrganizer

**Same idea**

- A component set with named colours, which is also what makes our white labelling possible.
- All text goes through a translation layer from the start.
- Works on a phone, by keyboard and with a screen reader.
- What someone writes first, settings after as quiet rows, no box until reached for, and the layout chosen by the kind of field. Phase 2, step 8.
- A "⋯" menu for what is rarely used, and Undo rather than asking.
- Journeys tried by someone who hasn't seen the code, and a rough version before a screen is built.

**Different on purpose**

- Our home screen is made of widgets that each person arranges, such as lists of their things, not totals.
- An entry is one thing rather than a document with settings beside it: the same card wherever it shows, and a page with its face, what is on it and its story. The grid of languages and channels appears only for types that are sent.
- Empty fields are names to add, not closed rows, because an entry is built up over time.
- Views can be saved, with their own filters, grouping and columns.
- Branding is in settings and includes colours and the sign-in page.
- French is the only second language planned.

**Worth adding**

- **Command palette**, after version 1 works. It is a small amount of work, and people with many entries will use it often.
- **Actions on several entries**: plan, mark as sent, hold and trash. "Mark these 12 as sent on LinkedIn" is a natural need for a tracker. Phase 2, step 9.
- **Duplicate an entry**, without its sends. Phase 2, step 8.
- **Pictures of each screen compared on every pull request.** Until then, pull requests show the screens that changed.
- **"Start" and "end" spacing from the first screen.** It costs nothing now and a lot later.
- **A test language** to find untranslated text.

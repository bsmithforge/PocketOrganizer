# Phase 2: how an entry and its card look and work

What the rough version settled, written down for building steps 9 to 12 of [phase 2](phase-2.md). The maintainer approved the rough version on 19 December 2026. Its page and pictures are kept outside the repository, and this page is what counts. Where something isn't said here, "Each thing is one thing" and "Ease of use" in section 9 of [SPEC.md](../SPEC.md) decide.

The steps in [phase 2](phase-2.md) say in what order this is built and how we know it is done. This page says what it looks like and how it behaves. Neither repeats the other.

## The point

An entry should feel like a thing someone builds up, not a form they fill in. That a post or a goat can go out as a Markdown file and come back is something the page must keep working, not the way the page looks. Each entry has one card wherever it shows, and one page that grows as someone adds to it.

So these always hold:

- Someone can tell which entry it is before reading its fields.
- The page says what the entry is, what it needs next, and what happened to it.
- Empty fields stay out of the way until someone asks to add one.
- A value has no box until someone reaches for it, and it saves as it goes.
- Parts a type doesn't use stay out of sight.
- No type gets a screen or a card of its own.

## The card

The card is one part in three sizes: a row, a tile and the face at the top of the page. Search, links, home widgets, the calendar, tables, cards, boards and the entry page all use it, with the same content in the same order:

1. The first picture of a file field, or the type's icon on the type's soft color.
2. The title.
3. A summary of the fields marked **Show in list**, with " · " between them.
4. What comes **Next**, in the tile and the face.

A stage shown as steps on the face isn't repeated in the summary. A card without a picture keeps the same space for its icon, so cards don't jump in size. Pictures load as they come into view. Smaller copies of pictures are not part of this phase.

In the summary, where a date starts and where it ends read as one span, saying once what they share, such as "Dec 23 – 25" or "Dec 26, 7:00 – 11:30 PM". Any other date says what it is, such as "Deadline Dec 24". The year shows only when it isn't this year, and a time zone only when it isn't the place's.

### Lists

Every list has a switch between **Table** and **Cards** above it, and a line to add an entry in one go. A saved view keeps its layout, and views saved before this phase are tables.

A list that isn't a saved view starts as **Cards** when one of its type's fields shown in lists holds pictures or files, and as a **Table** otherwise. Each device then remembers the last choice for that type. The maintainer decided this on 22 December 2026.

A table keeps the layout for comparing values. Its name column can start with a small picture, then come the fields shown in lists and, for types that send, a column for each channel. Links show as chips.

Cards are a tight grid:

- At least 156 px wide, about 10 px apart, with corners of 11 px.
- A picture 3 by 2, or the type's icon of 30 px on its color.
- The name at about 14.5 px, the summary at 13 px and Next at 12.5 px.
- Up to two lines for the name, and one each for the summary and Next, cut short with "…". The name took one line until 23 December 2026.
- Two to a row on a phone, about 8 px apart.

The font and colors still come from the theme. These sizes are aims for the one card, not room for a second design.

## The entry page

Adding, reading and changing an entry happen on the same page. Choosing a row grows it into the page, and going back returns to the same card. A new entry opens on the same page with the cursor in its name.

**Leaving a new entry without a name:** if nothing was written, it is gone without asking. If something was written, PocketOrganizer asks first, so nothing written is lost. The maintainer decided this on 22 December 2026.

At the top come a link back to the list, then the language switch, whether it is saving, and the "⋯" menu. There is no second form for writing and no second page for reading.

### The face

The face is the card, larger:

- A picture of 104 px on a wide screen and 72 px on a phone.
- A large name, changed in place, with no box until it is clicked.
- The summary under the name.
- The steps of the type's stage, when it has one.
- A tinted **Next** band, only when there is something to do.

Each item in Next does what it says. An empty required field opens that field. A language that isn't written yet switches to it. A planned channel opens its menu. A date coming soon, such as a birthday, opens the date. When nothing needs doing, there is no band. A card in a list may show the first item as one short line.

**Steps:** a type can mark one single choice field **Show as steps**, which is off at first. Its options, in their order, are the steps. The step it is at is filled in the type's color, earlier ones are darker and later ones quiet. Choosing a step saves the choice, and the change shows in the story. A board can use any single choice field for its lanes, whether or not it shows as steps.

### What is on it

Fields are lines under the face, never in a column beside the main text. On a wide screen they take up to three columns, and one on a phone. Each short field is a line with its name at the start, its value at the end and a thin rule under it.

- Clicking a value turns that line into its editor. A one-line value opens with all of it selected, so that typing replaces it. Enter, or leaving the line, saves it, and Escape puts it back. A choice or a date saves as soon as it is picked. A date's day, time and zone are wider than a column, so where there are columns, its line lies over the lines beside it while it is changed, with all of them on one row, and nothing moves.
- A required field that is empty stays a line, marked **Needed**.
- Empty fields that aren't required are dashed "+ Name" buttons, followed by "+ Add…". "+ Photo", or any field of pictures or files, opens the file picker at once, and its line arrives with the file.
- **Add…** offers the type's empty fields. It can also add a field for this entry only: it guesses the kind from the first value, and the kind can be changed. Its line says **only here**. **Keep every value** is still offered where it applies.
- A running field shows its last value with its date. Adding today's value also adds it to the story.
- A link shows as a chip with the type's icon, and the hover card shows its picture. Typing in a link offers matches, and also "New person: Ada", because the Ada who is there may be someone else. It isn't offered when one of them has exactly that name. Choosing it adds Ada at once, as everything on the page is kept at once, and the notice "Added Ada to people." has Undo, which moves the new entry to the trash and takes it out of the link. A link to an entry someone can't see shows nothing to them, as an empty value does, here and on every card, and saving keeps it.
- Long text has a small name above a box that grows and has no edge. The main formatted text has no name above it, and its buttons show only while it is being written in.

### Where it goes

Only types that send show **Where it goes**. A switch for the language plans every channel of that language at once, and **All languages** shows the whole grid. Each channel is a line with one button that says how it stands: Not planned, No text yet, Planned with its day, Due, On hold, Sent with its day, or Not going.

That button opens a short menu to plan it, mark it sent, hold it or let it go again, and to say it isn't going or is going after all. The old dialog is kept only for a channel's own text, the text to copy and the exact copy of what went out. The menu's last item, "Text and what went out…", opens it. Mark sent happens at once. If fields are empty, the notice names them beside Undo, instead of asking first.

### Another language

On a wide screen, the language being written sits beside the first one. The first is muted and only to read. The other is written in, and its heading has **Start from English**, or whichever language comes first. A language not written yet has a small ring on the language switch, filled as far as it is written, and it says so in words when pointed at, such as "French: 2 of 4 written". The switch stays in the same place in every language.

The translated name says **Title in French**, with **In English: …** under it. Fields that every language shares become one sentence, such as "Stage, Category, Author and Tags are the same in every language. Change them in English". On a phone, each pair stacks, with the language being written first.

### The story

The story is one timeline, newest first: notes, running values, sends, plans, holds, changes of stage and other changes, each with who did it. It can be narrowed to **All**, **Notes**, each running field, **Where it went** or **Changes**.

Writing a note starts as one line that grows. Enter adds the note, and Shift and Enter start a new line. Each item has its date, a colored mark for its kind, its text and who did it. Changes made on the same day can be one item, such as "Changed Enclosure and Vet". The "Added by" and "Changed by" lines at the foot of the page go, because the story has them.

### The menu, Delete, and looking only

The "⋯" menu has the earlier versions, the short name and Duplicate, then "Download as a file" and "Update from a file…", which came in phase 3, and last Delete. Someone who may only look gets the earlier versions, the short name and Download as a file. Delete moves the entry to the trash at once and goes back to the list. The notice names the entry, says if anything links to it, and offers Undo.

Undo is one notice for the whole app, reached by keyboard as easily as the button that did the work. It is a dark pill near the bottom of the page. It stays eight seconds, and longer while it has the focus or the pointer. Ctrl or Cmd and Z undo, unless the focus is in something being written, and the notice shows those keys, also on a phone when a keyboard did the work. A new notice takes the place of the one shown, so that Undo is always about the last thing done.

Someone who may only look sees the same page and card, with no editors, no "+ Name", no Add…, no note box and steps they can't press. Next is plain text. How each channel stands still shows, but not as buttons, except a channel that was sent, which still opens what went out. An entry in the trash has the same page, with Restore at the top.

## Fewer steps, and boards

Step 10 keeps the one card and the one page:

- A list and a home widget add an entry from one line, and keep the cursor there for the next name.
- A row grows into the page and back into the row, unless the device asks for less movement.
- A value can be changed where it shows. At rest it is text, and it becomes an editor only when someone reaches for it, with the same version marker and the same warnings as on the page.
- A dropped or pasted picture, file or web address goes where it fits, and asks only when there is more than one place.
- Pointing at a link, or reaching it with Tab, shows the same card without leaving the page.

Step 11 adds the board, as a layout of a saved view. It uses the one card, the one page and the one Undo notice. Its lanes are the options of one single choice field in their order, chosen on the type, with **Unassigned** for entries without one. Moving a card to another lane changes that field, with its history and activity, by pointer or by keyboard. Moving it within its lane only arranges the cards, for everyone, unless the board has a sort of its own. A board has no statuses, summaries, limits per lane or cards of its own.

### Boards

The maintainer approved the rough version of boards on 24 December 2026. It is kept outside the repository, in `rough-version-board`, and this is what it settled.

- **Lanes** stand side by side and share the width, each a little apart from the page. They narrow to 11rem before the board scrolls, so five fit on a wide screen, and a long line is cut short rather than widening its lane. A lane's name is its heading, with how many it holds beside it as a plain number. An empty lane shows only its name. **Unassigned** comes first, once it holds something, and stays until someone leaves the board, so that the lanes don't jump while cards are sorted out of it.
- **A card** is the card as a row: its picture or its type's icon, its name on up to two lines, its line without the lane's own field, and what comes next. A card with nothing to say has no empty line. A lane shows 20 cards, and **Show more** brings 20 more.
- **Picking a card up by keyboard:** Space picks it up, and it leans a little, with a ring. The arrows show it where it would go, among the cards and the lanes, and Space drops it there. Escape or Tab puts it back. Shift and an arrow move it at once.
- **By pointer,** a card moves once it is dragged a few pixels, and on a phone once it is held a moment, because moving at once is how a phone scrolls. A copy follows the pointer, the card stays faded where it was, the lane under it is marked, and a line shows which cards it would go between.
- **The keys show beside the board** only while a card has the keyboard's focus: "Space picks it up", and once it is up, "← → chooses the lane · ↑ ↓ chooses the spot · Space drops it".
- **On a phone,** one lane shows at a time, most of the screen wide, with the next one in sight at the edge. The names of the lanes stand above the board, stay at the top while it scrolls, and go to each lane. A card dragged onto one gets small, so that the name shows, and goes first in that lane, while the board stays on the lane it came from, where the next card to sort is.
- **What a screen reader hears:** the board is named after what it shows, such as "Animals by Health", each lane is a list named after its lane, and a card's link says which keys move it. Each step is said, such as "Picked up Fern, 1 of 5 in Vet booked", "2 of 5 in Vet booked" and "Moved Fern to Healthy".
- **When someone else moved the card meanwhile,** it asks below itself which to keep, such as "Kim changed Health to Healthy meanwhile", with **Leave it in Vet booked** and **Move it to Healthy**.
- **A board with a sort of its own** puts a card where the sort says. The arrows within a lane say so, and dragging shows no line within a lane.
- **Someone who may only look** sees the same board with nothing to pick up, and Space shows a card, as in a list. A card links to what they can see, and no count includes what they can't.
- **A type with Languages** shows its board in the language of the list, as a table does. A type that is sent somewhere shows on each card where it is due, in its Next line, as everywhere.
- **Make a board,** for a type without a single choice field, asks for the field's name, "Stage" at first, and its lanes, one at a time, then makes the field and the board as a view in one step, with Undo.
- **The Boards page** shows one board at a time at its full size, with a tab for each. **On the home screen,** a board is as wide as the screen and shows 3 cards a lane and how many more there are. Its cards move as on the full board, and **Open** in its corner goes to the full board, as on the calendar, while its name is only a name. The keys show beside Open. A card dropped below the last card a lane shows comes right after it, and stays in sight. On a phone, the lanes keep their names, and the names of all the lanes show over the board's name only while a card is dragged, to take it. The keys of a card picked up show there too. This changed on 25 December 2026: until then, trying to move a card there opened the full board with it picked up.
- **With less movement,** a card that is picked up stays straight, and the board jumps to a lane rather than gliding.

## When it is done

Steps 9 to 12 aren't done until:

- The post, the goat, the contact and the board use the same card everywhere.
- One page adds, reads, changes and shows an entry in the trash.
- A new entry can be named, built up, translated, sent and undone without the old form.
- Every list has Table and Cards, and starts as this page says.
- The page and the cards work wide, on a phone, in dark mode, by keyboard, with less movement and with a screen reader.
- Steps, values, channels and moves to another lane all save with the version marker, the permissions, the history, the activity and the warning when someone else changed it.
- Every word is in `en.json`, unused parts stay out of sight, and the names of parts are in `docs/themes.md`.
- Cards and their Next lines are read for a whole list at once, never one entry at a time.
- The table in "Ease of use" in [phase 2](phase-2.md) is measured again, and a number that got worse says why.
- The journeys were tried in a browser by someone who hasn't seen the code, and each result checked through the API.

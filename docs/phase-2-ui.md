# Phase 2 interface contract

This is the approved interface contract for steps 9 to 12 of phase 2. It
turns the clickable rough version reviewed on 19 December 2026 into rules that
can be built and checked. It is a product and interaction document, not an
implementation plan and not a description of the current screens.

The rough version and its screenshots are evidence for these decisions. This
document is the durable source for the decisions; the prototype is not a
runtime dependency. When an implementation detail is missing here, follow
`SPEC.md`, especially "Each thing is one thing" and "Ease of use".

## The point

An entry should feel like a thing someone is building up, not an application
they are filling in. The Markdown representation is a constraint on what can
be stored and exported, not the visual model for the page. The same entry has
one card wherever it appears and one page that grows as someone adds to it.

The interface must therefore keep these promises:

- A person can recognise an entry before reading every field.
- The page says what the entry is, what it needs next and what happened to it.
- Empty optional fields stay out of the way until someone asks to add one.
- A value has no box until someone reaches for it, and saves as it goes.
- Optional features remain invisible for types that do not use them.
- No type gets a special screen or a special card.

## The common card

The card is one component with three renderings: row, tile and face. Search,
links, home widgets, calendar items, tables, cards, boards and the entry page
use the same content and ordering.

Every rendering contains, when available:

1. The first picture that has a picture, or the type icon on the type's soft
   colour.
2. The title.
3. A summary made from the fields marked **Show in list**, joined with ` · `.
4. The entry's **Next** result, in the tile and face renderings.

The stage is not repeated in the summary when it is shown as steps on the
face. A missing picture uses the same media area as a picture, so cards do not
jump in size. Images load lazily; thumbnail generation is not part of this
phase.

### Lists

Every list has a **Table | Cards** switch above it and a one-line add control.
The list's layout is part of its saved view shape. Existing saved views remain
tables. A list that is not a saved view starts as a table and remembers the
last choice for its type on that device. This choice is not inferred from the
type or from whether it has pictures.

Tables keep the existing comparison layout. The title cell may include a
small picture, followed by the Show in list columns and, for sending types,
the channel columns. Links remain chips.

Cards are a tight grid:

- at least 156 px wide, about 10 px apart, with 11 px corners;
- 3:2 picture area, or a 30 px type icon on the type colour;
- title at about 14.5 px, summary at about 13 px and Next at about 12.5 px;
- one line each for title, summary and Next, cut short with `…`;
- two cards per row on a phone, with about 8 px between them.

The exact typeface and colour still come from the theme. These measurements
are targets, not permission to add a second card design.

## The entry page

Adding, reading and changing an entry use the same page. Opening a row grows
that row into the page, and going back returns to the same card. A new entry
opens on the same page with the title ready to write. If it still has no name
when the person leaves, it is discarded.

At the top are, in reading order, a link back to the type list; then the
language switch, saving state and the `⋯` menu. The page does not expose a
second writing form or a second read-only layout.

### Face

The face is the large version of the card:

- picture 104 px on a wide screen and 72 px on a phone;
- a large title edited in place, with no input border until it is focused;
- the Show in list summary beneath the title;
- ordered steps for the type's chosen stage field;
- a tinted **Next** band only when there is something useful to do.

The Next band is made of actions, not advice that someone has to interpret. An
empty required field opens that field; a missing language changes to that
language; a planned channel opens its channel menu; and an imminent yearly
date can open the date. It is absent when nothing needs attention. A list card
may show the same result as a short, non-wrapped line.

The stage is an explicit type setting called **Show as steps** on one
single-value choice field, off by default. A type can have at most one such
field. Its option order is the step order. The current step uses the type
colour, earlier steps are stronger and later steps are quiet. Choosing a step
saves the choice and adds the stage change to the story. A board may use any
suitable single-value choice field as its lane field; it does not require the
field to be shown as steps.

### What is on it

Fields sit below the face, never in a second column beside the main text. On a
wide screen they use up to three columns; on a phone they use one. Each short
field is a line with its label at the start, its value at the end and a thin
rule below it.

- Clicking a value turns that line into its editor. Enter or leaving the line
  saves; Escape cancels. A choice or date saves when it is chosen.
- A required empty field remains a line marked **Needed**.
- Empty optional type fields appear as dashed `+ Name` pills, followed by a
  solid `+ Add…` control.
- Add… offers empty fields from the type. It can also create a field for this
  entry only, guesses its kind from the first value and lets the person change
  that kind. The line says **only here**. The existing running-value choice,
  **Keep every value**, remains available when it applies.
- A running field shows its latest value and date. Adding today's value also
  adds it to the story.
- Link fields use picture chips where possible, with inline matching and a
  **New [type]: [name]** choice when there is no match.
- Long text has a small label and a borderless growing editor. Main formatted
  text has no extra label, and its toolbar appears only while it has focus.

### Sending

Only types with Sending show **Where it goes**. It contains a language switch
that can plan all channels for that language at once, plus an **All languages**
view for the whole grid. Each channel is a line with one state pill:

`To do`, `No text yet`, `Planned [date]`, `Due`, `On hold`, `Sent [date]` or
`Not going`.

The pill opens the short menu for planning, marking sent, holding or restoring,
and opting out or opting back in. The old channel dialog remains only for a
channel's own text and the exact copy that went out. Mark sent happens at once;
if fields are missing, the notice names them and offers Undo rather than
asking first.

### Another language

When a type uses Languages, the page shows the language being written beside
the first language on a wide screen. The first column is muted and for
reference; the second is the editable column and contains **Start from
English** (or the current source language). A language that has not been
written has a small ring on the language switch.

The translated title says **Title in [language]**, with **In [source]: …**
under it. Fields shared by every language become one sentence, such as
**Stage, Category, Author and Tags are the same in every language. Change them
in English.** On a phone, each pair stacks with the editable language first and
the source text below it.

### Story

The story is one timeline, newest first. It includes notes, running values,
sends, plans, holds, stage changes and other changes, with who made each
change. Filters are **All**, **Notes**, one for each running field, **Where it
went** and **Changes**.

The note control starts as one growing line. Enter adds the note; Shift+Enter
adds a new line. A story item has a date, a coloured kind marker, its text and
`· who`. Changes made on the same day may be grouped, for example
**Changed Enclosure and Vet**. The old page-footer added/changed summary is
not shown separately.

### Menu, delete and read-only mode

The `⋯` menu contains earlier versions, the short name, Duplicate, Download
as a file (visible but unavailable until phase 3) and Delete. Delete moves the
entry to the trash immediately and returns to the list. The notice names the
entry and any known links, then offers Undo.

Undo is a shared, keyboard-reachable notice. It is a dark pill near the bottom
of the page, stays for eight seconds and remains longer while focused or
pointed at. Ctrl/Cmd+Z invokes it only when focus is not in a text editor.

Someone with read-only access sees the same page and card, but no editors,
`+ Name` pills, Add…, note box or active stage controls. State pills and steps
remain visible as information, not buttons. A trashed entry uses the same page
with Restore at the top.

## Fewer steps and boards

Step 10 extends this contract without creating another entry design:

- list and home widgets add by one line and keep focus ready for the next name;
- a row grows into the page and returns to the same row, with reduced motion
  honoured;
- values can be changed where they show, using the same version and conflict
  rules as the page;
- dropped or pasted pictures, files and web addresses go to the first fitting
  place, asking only when there is more than one;
- hovering or focusing a link shows the same card without leaving the page.

Step 11 adds Board as a layout of a saved view. A board uses the common card,
the common entry page and the common Undo notice. Its lanes are the ordered
values of one single-value choice field, with an **Unassigned** lane for an
empty value. Moving a card changes that field, writes the normal history and
activity, and works by pointer and keyboard. It has no board-only status,
summary, WIP rule or card.

## Checks for the implementation

Steps 9 to 12 are not complete until the following are true:

- the post, goat, contact and board journeys use the same card in every place;
- the approved entry page is one page for add, read, edit and trash;
- a new entry can be named, built up, translated, sent and undone without
  opening the old full form for ordinary values;
- Table | Cards is available above every list and defaults to Table;
- the page and cards meet the wide, phone, dark-mode, keyboard, reduced-motion
  and screen-reader rules in this contract;
- stage changes, field changes, channel actions and board moves use the normal
  version marker, permissions, history, activity and conflict handling;
- all visible words are in `en.json`, optional parts stay hidden when unused,
  and the theme slot names are recorded in `docs/themes.md`;
- the Next result and card content are loaded in batches, never with one query
  per entry;
- the ease-of-use table in `docs/phase-2.md` is measured again and any worse
  number has a written reason;
- the journeys are tried in a browser by someone who has not seen the code,
  with a separate API check for each result.

The exact acceptance journeys and final phase gate remain in
[`docs/phase-2.md`](phase-2.md). This contract supplies the visual and
interaction detail that those journeys must observe.

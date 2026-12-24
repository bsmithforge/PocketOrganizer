# Phase 1 plan: keep track of anything

This turns [SPEC.md](../SPEC.md) into steps we can build, using what we learned in the [reference notes](reference/README.md). The spec says what PocketOrganizer does. This page says what gets built first, in what order, and how we know each part is finished.

## The goal

One person starts PocketOrganizer in a container, defines a few unrelated kinds of things from scratch, fills them in, and shares them safely with someone who should only see some of them.

**Included**

- Setup, sign-in, invitations, and permissions for each person
- Types and fields, with running notes, running fields and extra fields
- Links between entries, shown on both sides
- Formatted text, files, history and trash
- Lists with filtering, sorting, grouping and search, saved as views
- Name, logo and color

**Not yet**

| Left out | Arrives in |
|---|---|
| The Languages, Sending and Calendar switches, and the calendar | Phase 2 |
| Markdown import and export, and collections of Markdown files | Phase 3 |
| Running on your own computer, API tokens, webhooks, calendar links | Phase 4 |
| A second brand, full white labeling, restoring backups in one command | Phase 5 |

The database is ready for languages and several brands from the first day, because adding either later is expensive. The interface shows no sign of them.

## Already measured

These checks ran on 15 December 2026 with Node 26, SQLite and PostgreSQL, on an M2 Pro laptop. Each list held 10,000 entries of one type, among 30,000 in total. A small server will be slower.

| Question | Result | What we do |
|---|---|---|
| Does a failed save undo everything? | Yes on both engines, also when one save runs inside another, and without harming a save happening at the same time | Use Kysely with our own small transaction helper |
| Is filtering by any field fast enough? | About 10 ms, straight from the stored values. The side table we had in reserve was slower | Drop the side table |
| Does formatted text slow lists down? | Yes. Sorting by title took 45 to 52 ms with it stored beside the title, and 7 to 17 ms with it apart | Keep formatted text in its own table |
| Is search fast enough without a special index? | 0.2 to 0.4 seconds | Good enough for version 1 |
| Can the same query run on both engines? | Yes, except that blanks and plain text sort differently | Always sort blanks last, and compare text by character order |
| Can an invited account be created all at once? | Yes, if we add it directly. Calling the sign-in library during one of our own saves freezes the app | Never call the sign-in library inside a save |
| Can Markdown be split into exact blocks? | Yes. The pieces rejoin into the identical file | Use this for protecting content in the editor |
| Does real content survive the editor? | Yes. 856 Markdown files, about 40,000 blocks, all came back identical, in 10 to 20 ms each | Keep each block's original text beside it, and lock what can't be edited safely |
| Is Tiptap's own Markdown converter good enough? | No. A third of our awkward examples changed after saving, such as "1986. A year" turning into a list | Use the mdast libraries, with our own small layer between them and the editor |

## What the comparison changed

Most suggestions in the notes are already in the spec. These were missing, and belong in phase 1:

| Addition | Why now | Step |
|---|---|---|
| Check every setting at start, and report all problems together | Saves guessing when an install won't start | 2 |
| Refuse to start if the database is missing but its helper files exist, or if it came from a newer PocketOrganizer | Otherwise it could quietly start empty, or damage data | 2 |
| A health address, and a clean shutdown within 10 seconds | Docker needs both | 2 |
| A simple backup command | People will put real data in phase 1, and the copy made before updates needs the same code | 2 |
| Claim background jobs for a limited time | A crash can't leave a job stuck | 2 |
| A "trusted proxy" setting | Without it, sign-in limits would treat everyone behind a proxy as one person | 3 |
| List invitations that are waiting, with cancel and replace | Otherwise people send several | 3 |
| Keep choice values separate from their labels | Rewording an option must not touch old entries | 4 |
| Keep a failed save on screen, and warn before leaving | Never lose writing | 5 |
| Never show "no results" when the real answer is "not allowed" | An empty list is misleading | 5 |
| Refuse SVG files, warn before deleting a file in use, and ask for a description with each image | Safety and accessibility | 9 |
| Describe history in plain words | Comparing stored data helps nobody | 10 |
| Keep sign-in records for 90 days, and other activity for good | Records should have a stated limit | 11 |
| Spacing by "start" and "end", and a test language that exposes untranslated text | Almost free now, expensive later | 2 |

**Waiting on purpose:** duplicating entries, changing several entries at once, and a warning about hosts that sleep (phase 2). Token prefixes, checks on outgoing requests, and old keys in webhook messages (phase 4). Encrypted backups and an update notice (phase 5). A command palette, team comments and draft previews (later).

**Gaps we found in our own spec**

- **Language.** The spec left it empty for types without Languages. Both engines then allow the same version twice, so we store `main`, as the API already does.
- **Running fields and automatic saving.** Saving while someone types "13.1" would record 1, then 13, then 13.1. Running notes and fields therefore save only when you press **Add**.
- **Keys.** An entry saved after one letter would get a one-letter key. The key follows the title during the first editing session, then stays put unless changed by hand.
- **Shared fields.** Nothing reaches a website yet, so the "Shared with websites" setting appears in phase 2. Until then, a link to something hidden always reads "Private entry".

## How the code is arranged

One package, not many. It can be split later if there is a reason.

```
src/
  server/
    main.ts         the command line: start, back up, restore
    start.ts        starts and stops the app
    settings.ts     reads and checks the environment
    routes/         addresses, input checks, error format
    actions/        all the rules, one file per area
    data/           the only code that runs queries
      migrations/
    access.ts       works out what a person may see and do
    jobs.ts         background work
  shared/           used by server and interface
    fields/         one file per kind of field
    views.ts        what each kind can be filtered, sorted and grouped by
    errors.ts       the list of error codes
    text/           splitting, converting and protecting Markdown
  web/
    screens/        one file per screen
    parts/          buttons, fields, menus and so on
    builder/        where people define types
    entry/          filling in an entry
    home/           the widgets of the home screen
    settings/       name, logo and colour
    theme/          choosing a theme, and its sounds
    list/           the table, its filters and its views
    editor/         formatted text
    text/           every word in the interface, for translation
    look.css        every colour, all from one brand colour
test/
  server/  shared/  web/  browser/  container/  content/
Dockerfile
```

Four rules, checked automatically where possible:

1. **Routes are thin.** They check the input, call one action and return the result. They can't reach `data/` at all.
2. **Actions hold every rule.** Tokens, imports and AI tools will call the same ones later.
3. **Only `data/` runs queries.** Each function there needs the brand and the person's access, so neither can be forgotten.
4. **Every save happens in one transaction,** including links, history and the activity log.

A kind of field is one file that says how to check a value, sort it, filter it, edit it and show it. Adding a kind touches nothing else.

### Tools added to the spec's list

| For | Choice |
|---|---|
| Screens, loading data | TanStack Router and Query |
| Translation | i18next |
| Tests | Vitest, and Playwright for the browser |
| PostgreSQL in tests | PGlite, which runs inside Node. A real PostgreSQL server also runs in CI, since PGlite allows only one connection |
| Formatting and code checks | Biome |

## Database

Every table except the shared ones carries its brand. Links between tables include the brand too, so the database itself refuses to connect two brands.

**Shared**

| Table | Holds |
|---|---|
| `users`, `sessions`, `accounts`, `verifications` | Sign-in, in the library's own format |
| `password_links` | Person, hash of the link, who made it, expires |
| `rate_limits` | Recent tries at passwords and codes, as hashes |
| `install_settings` | The setup code until it is used, and similar |
| `jobs` | Kind, when to run, details, claimed until, attempts |

**For each brand**

| Table | Holds |
|---|---|
| `brands` | Name, logo, color, time zone, default language, how many versions to keep, marker. The key comes with the step that uses it |
| `members` | Person, starting role, usual access to types, levels for single types, permissions, marker |
| `invitations` | Permissions to give, hash of the link, who made it, expires, used, canceled |
| `types` | Key, names, icon, color, private, fields (JSON), switches, guidance, marker |
| `entries` | Type, key, values (JSON), sort copy (JSON), extra fields (JSON) and a copy of their values by name, marker, who and when, trashed |
| `versions` | Entry, language, values (JSON), sort copy (JSON), marker |
| `texts` | Entry, language, field, the formatted text |
| `words` | Entry, language, field, its text without capitals, accents or formatting |
| `log` | Entry, date, who, note or value, field, value, text |
| `links` | From entry, where in it, to entry, order |
| `files` | Name, type, size, hash, dimensions, description, who and when, when it will be deleted if nothing uses it. The file itself is in the data folder, under its ID |
| `file_uses` | File, entry, where in it, order |
| `log_files` | The same for items in the log, and whether only an earlier version of one has it |
| `revisions` | Entry, language, number, kind, everything the entry said before, who, when the session began and ended |
| `revision_files` | Version, field, file |
| `conversions` | Type, when, what a field was and what it became |
| `views` | Type, owner, shared, name, its shape (JSON: filters, sorting, grouping, columns), marker |
| `activity` | When, who, what they did, to what, details |
| `homes` | Person, the widgets on their home screen (JSON) |

- **IDs** are random but sort by time. Fields and choice options have IDs too, so renaming never touches an entry.
- **The sort copy** holds short text without capitals or accents. "Élan" then sorts beside "Elan" on both engines.
- **All copies can be made again.** When a new version makes them differently, it does that for every entry at its first start.
- **The marker** goes up by one with each change. Values that vary by language have their own, so two people editing different languages never conflict.
- **Dates with times** are stored in UTC. Plain dates are stored as written.

## How the important parts work

### Saving

Changes save two seconds after typing stops. In one transaction, the server:

1. Loads the entry, if the person may edit it
2. Refuses if the marker has changed
3. Checks every value, and returns all the problems together
4. Writes the values, sort copy, formatted text and search text
5. Updates links and file uses
6. Starts a version, or goes on with the last one
7. Records the activity

On a conflict, the person sees both values of that field and chooses. The other is kept in the history. If saving fails, the text stays on screen and is tried again.

An editing session ends after 30 minutes without a change, or when someone else edits. The history keeps what the entry said before each session.

### Filtering

A filter is a list of conditions joined by "all" or "any". Views, the list screen and the API share one format and one piece of code. It reads stored values directly.

| Kind | Conditions |
|---|---|
| Text, email, phone, web address | Contains, is, starts with |
| Long and formatted text | Contains |
| Number | Equals, above, below, between |
| Date | On, before, after, in the next or last number of days |
| Choice, tags | Any of, none of |
| Toggle | Yes, no |
| Link | Any of, none of |
| Image or file | Only whether there is one |
| Added by, changed by | Any of, none of |
| Log | No note, or no value for a field, in a number of days |

Every kind also has "is empty" and "is filled in", except toggles: one that nobody touched counts as no. When an entry was added or changed works like a date. Blanks always sort last. An unknown field or condition is an error.

### Permissions

Each request begins by working out the person's access: their permissions, and their level for each type. Every query for entries is limited to the types they can see.

Something hidden answers "not found", not "not allowed", so nobody learns that it exists. This covers lists, counts, search, links, files, history and the activity log.

### Formatted text

Content is split into blocks. Each block is loaded into the editor and written back out as a check. If the result means the same, it can be edited. If not, it is locked and shown as it is. Each block remembers its original text, and that exact text is saved again unless someone edits the block.

## Build order

Each step ends with something that works, and with its tests passing on both engines.

### 1. Prove the editor (done)

Collect about 30 Markdown files: blog posts with embeds, footnotes, tables, linked images, HTML, comments and French text. Build only the splitting, checking and locking.

**Done when** opening and saving every file without edits gives back the identical file, and editing one paragraph changes only that paragraph.

**Result:** both hold. [test/content](../test/content) has one real blog post and 35 files written to be awkward. The tests also make thousands of random edits and use the real editor without a browser. Another 820 files from other projects were checked on one computer, but aren't kept here.

**Limited until step 8:** a paragraph with HTML or a footnote marker inside it was locked as a whole, so its words couldn't be edited. Step 8 improved this.

### 2. Foundations (done)

Project, settings, database, migrations, transaction helper, error format, jobs, health address, shutdown, backup command, container, automatic checks, and the basic look: components, light and dark, translation.

**Done when** a container starts in under 2 seconds, survives being stopped halfway through a save, refuses a damaged database, and can be restored from a backup by following written steps.

**Result:** all four hold. Measured on 15 December 2026 on the same laptop:

| | Result | Limit |
|---|---|---|
| Ready after starting | 0.25 seconds | 2 seconds |
| Memory when idle | 28 MB | 150 MB |
| Image | 162 MB | 250 MB |

The steps are in [running.md](running.md), and a test follows them with the real image. Three decisions were made along the way:

- **A backup is a folder laid out like the data folder.** A `restore` command puts it back, after checking it and setting aside what was there. The single-file archive still comes in phase 5.
- **Only one copy can use a data folder.** A second one refuses to start.
- **The container starts as root, then gives that up.** It needs root only to use whatever folder it was given. The app itself runs as an ordinary user.

### 3. Setup and people (done)

Setup code, owner account, sign-in, sign-out, password reset links, invitations, the people screen and permissions.

**Done when** a new install can't be claimed without the code, an invited person lands with exactly the access chosen, opening a link doesn't use it up, and nobody can give access they don't have.

**Result:** all four hold, on both engines. Each rule was also broken on purpose, to confirm that a test notices. With the sign-in library included, PocketOrganizer uses 37 MB of memory and is ready in 0.4 seconds.

Decisions made along the way:

- **Nobody can change their own access,** and only an Owner can change an Owner. So there is always at least one Owner, without a separate rule.
- **Links follow access.** When someone is removed or loses a permission, invitations that go beyond their new access are canceled, and so are the password links they made. A password link made for someone also stops working when their access changes.
- **Guessing is limited for each visitor, never for an account.** Otherwise a stranger could lock someone out by typing wrong passwords.
- **The secret part of a link comes after a `#`.** Browsers never send that part to a server, so it stays out of logs.
- **Someone who was removed keeps their account, without access.** Inviting them again reconnects them to their earlier work.
- **A change also has to come from PocketOrganizer's own pages.** Requests that another website starts are refused.

Left for later steps:

- **Step 11:** clearing out sessions and links that have run out.
- **Later phases:** permissions for sending, import and tokens arrive with those features. The install administrator arrives with the second brand in phase 5. Other Owners must not be able to reset that person's password.

### 4. Types and fields (done)

The type builder, every kind of field, open and private types, hiding and removing fields, changing a field's kind with a preview, and the templates.

**Done when** someone can build a type from Blank without help, and renaming a field or an option changes no entries.

**Result:** renaming changes nothing that is stored, which a test checks on both engines. The builder works with a mouse, by keyboard and on a phone, and the new rules were broken on purpose to confirm that tests notice. Whether someone can use it without help still needs a person who hasn't seen it before.

Decisions made along the way:

- **Changing a kind never loses anything.** The preview counts what fits, what loses something and what doesn't fit, with examples. The originals of the last two stay in a removed field, such as "Year (before)".
- **Removing and deleting are two steps.** A field is removed first, which keeps its values. Deleting them for good then needs its own permission.
- **Removing an option keeps it on entries that use it.** It disappears completely only if none do.
- **A level for one type is stored with the rest of a person's access,** not in a table of its own. Both are read and checked together.
- **Hidden types aren't shown anywhere.** Where a link can point to one, it says only "Types you can't see", and saving keeps it. One thing can still be noticed: short names are unique, so someone adding a type can find that a name is taken.
- **Whoever makes a private type can always edit it,** along with the Owners.
- **The screen for who can sign in is called Members.** The Person template makes a type called People, and two of them in one menu was confusing.
- **Dragging is our own small piece of code.** The library we had planned has had no release since 2024, and its replacement hasn't reached version 1.
- **The tables for entries came early,** because changing a kind has to convert what is in them.

Left for later steps:

- **Step 7:** the setting that turns a field into a running one.
- **Phase 2:** "varies by language" and "shared with websites".

### 5. Entries (done)

Creating, editing, automatic saving, conflicts, extra fields, links in both directions, trash, and deleting for good. Also trying out the form while building a type, which step 4 left for now.

**Done when** two people editing the same entry can't lose each other's work, a person sees nothing of a type hidden from them, and deleting for good leaves nothing in the database except the activity record.

**Result:** all three hold, on both engines. Two browsers edited the same entry at once, the connection was cut while writing, and after deleting for good the database file itself was searched for the text. 38 rules were broken on purpose, and the tests noticed each one.

Decisions made along the way:

- **Conflicts are settled field by field.** When two people change different fields, both changes are kept without asking. Only when they change the same one does the second person choose.
- **One bad value doesn't hold up the rest.** It stays marked on screen, and everything else is saved.
- **Only the name is required to save.** Other required fields say "Still empty". Otherwise nobody could save half-finished work.
- **Writing stays on screen when something goes wrong,** whether the connection drops, the session ends, or the entry is deleted or hidden by someone else in the meantime.
- **A link to something hidden says only that it is there.** It is kept when someone who can't see it saves the entry.
- **Deleting for good is only possible from the trash,** so it always takes two steps. The database also overwrites the space the text was in.
- **The form is tried out with a button in the type builder,** instead of always being beside the fields. That works on a phone too.

Left for later steps:

- **Step 7:** offering to add a repeated extra field to the whole type.
- **Step 8:** formatted text is a plain box until the editor arrives, and shows Markdown as it is. The entry screen should then load separately, since the interface has grown to 295 KB compressed.
- **Step 9:** file fields can be defined, but not filled in.
- **Step 10:** the text that wasn't chosen in a conflict isn't kept anywhere yet. It will go into the history. Done.
- **Step 11:** showing who else has an entry open.
- **Phase 4:** letting a script overwrite on purpose.

### 6. Lists and views (done)

Table, filters, sorting, grouping, columns, search, saved and shared views.

**Done when** every kind of field can be filtered, sorted and grouped, with the same answers on both engines, and 10,000 entries stay within the limits below.

**Result:** all of it holds, except that file fields wait for step 9. Each kind has its own tests for every condition, which run on both engines and expect the same answers. 49 rules were broken on purpose, and the tests now notice each one. Opening an install made by the version before gives complete lists and search results straight away.

Measured on 16 December 2026 with 10,000 entries of one type, among 30,000 in total, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Quickest list | 14 ms | 7 ms | 150 ms |
| Slowest list | 64 ms | 66 ms | 150 ms |
| Slowest search | 108 ms | 107 ms | 600 ms |

Decisions made along the way:

- **A list is kept in its address.** Filters, order, groups and columns survive loading the page again, and the address can be sent to someone else.
- **An entry can be in several groups,** when it has several tags, choices or links. The total still counts it once.
- **Long and formatted text can't be grouped by,** and formatted text can't be a column.
- **Extra fields count as the same field when their name and kind match,** whatever the capitals. "Shirt size" on ten entries is one thing to filter, sort or group by.
- **Sharing a view takes the Edit level for its type,** because it changes what everyone sees. Changing a shared one takes that too, and is for whoever made it or someone who can change types.
- **A filter for something deleted and one for something hidden give the same answer,** so nobody learns which it was. Links to hidden entries are grouped together, and never affect the order.
- **Columns follow the order of the fields.** Rearranging them can come later, if people miss it.
- **The table is our own.** The database does the sorting and grouping, so a library would have had nothing left to do.
- **The speed test runs by itself, after all the others.** Anything running beside it made the results meaningless.

Left for later steps:

- **Step 7:** conditions about the log, and searching through it.
- **Step 9:** filtering by files.
- **Phase 2:** filtering by missing languages and releases.
- **Phase 4:** a short way to write a filter in an address, as in the spec's examples. The interface sends a whole shape.

### 7. Running notes and fields (done)

The log, adding and correcting, notes that link to other entries, turning an ordinary field into a running one, and moving a repeated extra field to the whole type.

**Done when** a running field shows its newest value everywhere, its past values are all there, and correcting one leaves a trace.

**Result:** all of it holds, on both engines. 70 rules were broken on purpose, one at a time. The tests notice 67 of them, and for the other three a second check does the same work. Recording a running field is the fifth journey tested in a real browser. An install made by the version before opens with everything in it, and its fields can start to run.

The speed test now also has a log of five items for each of the 10,000 entries, and asks for entries without a new note or value. Measured on 16 December 2026, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 85 ms | 94 ms | 150 ms |
| Slowest search | 158 ms | 168 ms | 600 ms |

Decisions made along the way:

- **The newest value is also kept where every other value is.** The log is the record, and that is a copy of its newest item. Lists, filters and search therefore didn't need to learn anything new to use it.
- **The newest is the one with the latest date,** not the one added last. Writing down last month's weight today doesn't change what the goat weighs now.
- **A day without a time counts as the middle of that day.** Today means now, and nothing can be in the future.
- **A running field can't be changed in the entry itself,** not through the API either. It answers with `is_running`, so a script can't overwrite a record by accident.
- **Correcting needs to know what it corrects.** When two people correct the same thing, the second is told.
- **A note is only changed where it was written.** On the entries it links to, it can be read.
- **A field that becomes a running one starts with the value it has,** dated to when the entry last changed. Switching it off keeps the record.
- **Changing the kind of a running field changes its whole record.** What doesn't fit stays in the removed field called "(before)", as with any other.
- **Giving an extra field to the whole type saves at once,** and carries values, logs and the saved views that use it.
- **The interface always tries to reach the server,** even when the computer says it is offline. The server can be on the same computer.

Left for later steps:

- **Step 8:** simple formatting in notes. Until then they are plain text.
- **Step 9:** files in notes, and running fields that hold a file, such as progress photos.

### 8. Formatted text (done)

The full editor, built on step 1: toolbar, "/" menu, paste from Word and Google Docs, links to entries, locked blocks. HTML or a footnote marker inside a paragraph locks only that piece, not the whole paragraph.

**Done when** the files from step 1 still pass, and text pasted from both comes out clean.

**Result:** the files from step 1 pass. Pasted text comes out clean too, but only imitations were tested, written by hand after what Word, Word online and Google Docs put on the clipboard. Text copied from the real programs hasn't been tried yet. On both engines, 658 tests of the rules pass, and 53 in a real browser. About 60 rules were broken on purpose, one at a time. What the tests missed at first they now notice, except for a few breaks that change nothing anyone could see.

Measured again on 16 December 2026, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 84 ms | 104 ms | 150 ms |
| Slowest search | 154 ms | 166 ms | 600 ms |

Decisions made along the way:

- **A link to an entry holds its ID,** as `[words](entry:<ID>)`. Renaming the entry never breaks the link, and the other entry shows where it is linked from.
- **A link in text is never a reason to refuse a save.** One to something unknown, or to something the writer can't see, is only text.
- **Notes are formatted text as well.** A link in a note counts like one added below it. Notes from before are converted, and say exactly what they said. A remark beside a running value stays plain text.
- **What Markdown can't hold is changed while writing, not when reopening.** A table cell has one line, for example.
- **HTML at the start of a line, and an empty item in a checklist, are saved with a space written as `&#x20;`.** Without it, Markdown would lock the whole paragraph or forget the checkbox.
- **The editor loads only when there is something to write,** and most screens only when they are opened. The first load is 257 KB compressed, where everything together was 295 KB before this step.
- **Escape and then Tab leaves the text,** because Tab alone moves list items and goes through tables.

Left for later steps:

- **Step 9:** pictures. Until then, pasted ones are left out, and the editor says so. Done.
- **Phase 3:** links to entries in exported files. An ID means nothing outside this install.

### 9. Files (done)

Upload, content checks, image descriptions, viewing, playing audio and video, and where each file is used.

**Done when** a file can't be opened by someone without access to an entry that uses it, and a disguised or unsafe file is refused.

**Result:** both hold. Many ways to open a file without access were tried, such as writing its ID in a text, a note or a field, and each got the same answer as for a file that doesn't exist. On both engines, 888 tests of the rules pass, with 76 in a real browser and 9 of the container. 43 rules were broken on purpose, one at a time. The tests notice all but one, and for that one a second check does the same work.

The browser tests ran in Chrome only, and pictures were dropped and pasted by a script, not by hand. Firefox, Safari and a real phone haven't been tried.

The speed test now has files on 6,000 of the 10,000 entries. Measured on 16 December 2026, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 85 ms | 93 ms | 150 ms |
| Slowest search | 156 ms | 167 ms | 600 ms |

Decisions made along the way:

- **A file can be opened by whoever can see something that uses it.** While nothing does, only by the person who added it or the one who took it out last. Everyone else gets the same answer as for a file that doesn't exist.
- **Using a file gives others access to it, so it takes access to use one.** Writing down the ID of someone else's file does nothing.
- **Where a file is used is stored in one transaction with the save,** like links. Nothing has to be repaired or searched for later.
- **A file that nothing uses is deleted after 30 days.** Deleting an entry for good deletes its files at once, unless something else uses them.
- **Only what can be harmful is refused.** A list of allowed kinds would have kept out the files of whatever someone makes: patterns, scores, 3D models. A kind that isn't known is only ever offered as a download.
- **Pictures, sound and video with the wrong ending get the right one,** because phones and websites often mix them up. Any other difference between name and content is refused.
- **Files are served from the same address as everything else,** under a policy that lets nothing in them run or load anything. The server checks access each time a browser asks.
- **In a text, a picture is `![words](file:<ID>)` and any other file `[name](file:<ID>)`.** A picture from another website is still only named, because showing it would tell that website who reads the text.
- **A file in a text gets a paragraph of its own.** It can be moved into a sentence afterwards.
- **Nothing is made smaller.** Lists therefore don't show pictures yet.

Left for later steps:

- **Step 10:** earlier versions of an entry have to keep their files. Done.
- **Step 11:** a test for the size of the first load, with a limit of 275 KB of scripts. It is 258 KB now. It still holds the whole Markdown converter, about 38 KB, only because checking the filters in an address needs the rules for formatted text.
- **Later versions:** small versions of pictures, which would let lists show them, and putting the files of a field in another order.

### 10. History (done)

Opening, describing and restoring earlier versions.

**Done when** each version says what changed in plain words, and restoring one never loses the current text.

**Result:** both hold. On both engines, 1,084 tests of the rules pass, with 95 in a real browser and 9 of the container. The tests found seven faults in the rules and seven on the screens, all fixed. The worst one kept something in an old version that had been deleted from the log for good. Rules were broken on purpose 82 times, one at a time, and the tests now notice every time.

The browser tests ran in Chrome only. The speed test has no entries with many versions, so it says nothing about opening a long history.

Measured again on 17 December 2026, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 86 ms | 94 ms | 150 ms |
| Slowest search | 161 ms | 169 ms | 600 ms |

Decisions made along the way:

- **A version holds everything the entry said before someone started,** not only what they changed. Keeping only the changes would save space, but one damaged change would spoil every version that builds on it. What changed is worked out when someone looks.
- **What someone made is found in the next version,** or in the entry itself. Every version therefore says what changed in it, also the oldest one that is kept.
- **It doesn't depend on how values are stored.** Each version names its language and has every value by the ID of its field. Phase 2 can add languages without rebuilding any.
- **Old values are read through what happened to their field since.** If a text became a number, an old version shows the number. A value that doesn't fit any more isn't shown, and going back leaves that field alone.
- **What running fields say is never in a version,** because the log has it. Otherwise something deleted from the log for good could still be found in the history.
- **A version is only listed if something in it can be seen.** One that changed nothing but a removed field, or a link to something hidden, would only raise questions.
- **Files that only an earlier version has are for people who can edit the entry.** They can go back to that version anyway. The plan said that being in an old version lets nobody open anything, but then pictures would have been missing from the versions of the very people who need them. Whoever can only view gets the same answer as for a file that doesn't exist.
- **What wasn't chosen in a conflict is a version of its own,** with only that field. It was never part of the entry, so only people who can edit see it. It can still be used after all.
- **Going back saves what the entry says now first.** Deleted files and entries are left out, and running fields stay, because their log would go with them.
- **Entries from before this step start with one version.** It is called "The oldest version there is" if the entry was ever changed, because what it said before isn't known.
- **Texts are compared by paragraph, list item and table row first, and then by word.** The result is shown like any other text. Browsers know where words end in every language, so this needed no package.
- **Older versions are removed once an hour,** not during a save, so that saving stays quick. What wasn't chosen in a conflict is counted apart, so it never pushes out what the entry said.

Left for later steps:

- **Step 11:** the number of versions as a setting.
- **Phase 2:** versions of each language.
- **Later versions:** marking a change that isn't in any word, such as another language for a code block or another alignment in a table. The list says that the text changed, but the version doesn't show where.

### 11. Finish (done)

A home screen made of widgets, name, logo and color, themes, the activity log, showing who else has an entry open, clean-up jobs, phone layout, keyboard and screen reader checks, and a short guide. Also the API reference, described below.

**Done when** the final check below passes, and a theme from a repository of its own changes the look of every screen without a change to the app.

**The home screen** starts with two widgets: a list, showing a type or a saved view, and recent changes. Each person can add, remove and move them, and it begins with ones that suit what is there. The calendar joins them in phase 2. Each kind of widget is one file, as with kinds of fields, so that adding one touches nothing else.

**Shared panels come first.** Buttons, fields and windows are shared parts already, but most panels are styled where they are used: `bg-card` is written 50 times in 29 files. They become one part, and the side menu and the top of a screen get names of their own. Nothing looks different afterwards. The home screen and themes both build on this.

**Themes** change how everything looks, without adding weight for people who don't use one.

- **A theme is a folder, not code.** It holds `theme.json`, a stylesheet, and any fonts, pictures and sounds. It can live in a repository of its own, and nothing from it goes into this one.
- **Whoever runs the server adds it,** by putting the folder in `themes` inside the data folder. There is no screen for uploading one, because even a stylesheet can hide a button or make it look like another.
- **Each person chooses,** in the menu that has light and dark, and their device remembers it. Without any themes on the server, that menu stays as it is now.
- **Only the chosen one is loaded.** The app itself grows by a few KB at most, and what a theme brings doesn't count towards the 275 KB.
- **It builds on two things only:** the colors and fonts in `look.css`, and the names of the shared parts (`data-slot`). The font for headings is fixed there now, so it first has to become a value that a theme can change. All of these are marked as "may still change" until a few themes have used them. Class names are never part of it.
- **It says whether it is light, dark or both.** It can follow the brand color or bring its own colors.
- **Sounds are played by the app,** from files that the theme names for a few moments: moving through a menu, choosing, opening, closing, switching on or off, and a problem. Automatic saving stays silent. Each person can turn them off.
- **There is always a way back.** A theme that is missing or broken gives the ordinary look, and adding `?plain` to any address leaves the theme out once.
- **Nothing comes from other sites.** The rules that the app sends to browsers block that already. Fonts have to be files in the folder, because those rules also block fonts written into a stylesheet.

Not included: themes that replace the parts themselves. Those would be code that can do whatever the signed-in person can, and would add far more to download. One theme for a whole brand can come with white labeling in phase 5.

**A reference that can't fall behind.** The list of addresses at the end of this page is kept by hand, so it will become wrong sooner or later. It is replaced by one made from the code:

- **One source.** Each address gets a sentence about what it does, beside its route. What it accepts comes from the same Zod shapes that check each request, and who may use it from the list that the access test goes through. What it answers with needs shapes too, which don't exist yet.
- **Made from that:** an OpenAPI description at `/api/v1/openapi.json`, for tools, and `docs/api.md`, for people and AI agents.
- **Kept right by tests.** One fails when an address has no description, or when `docs/api.md` isn't what the code would make now. Another compares real answers from the other tests with the shapes.
- **It starts here and not in phase 4,** because describing about 50 addresses now is little work, and every later step then adds its own. It is marked as "may still change" until API tokens arrive.
- **Not included yet:** a page to try requests on, and a description for each install with its own types. Those come with tokens in phase 4.

**Result:** both hold. The final check was done in a container by an AI agent that had only [guide.md](guide.md), using only the interface, and all six parts worked. A person who hasn't seen PocketOrganizer should still try it once. Materia, a theme in a repository of its own, changes every screen. Trying it out showed which parts needed names of their own, and after they had them, it needed no change to the app.

On both engines, 1,230 tests of the rules pass, with 132 in a real browser and 9 of the container. They also pass on real PostgreSQL and on Node 24. The checks found faults that are all fixed now. The worst ones: a note removed from a log still showed in the recent changes, letters typed straight after adding a field were lost, and the page stayed blank while the server was away. Rules were broken on purpose 32 times, one at a time. The tests noticed 31. The other, the size limit of a logo, is checked in two places, so breaking one of them changes nothing.

The browser tests ran in Chrome only. Screen readers were checked through the names and roles that the browser hands them, not with a real one.

Measured again on 17 December 2026, on the same laptop:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 87 ms | 94 ms | 150 ms |
| Slowest search | 158 ms | 171 ms | 600 ms |

Decisions made along the way:

*The home screen*

- **Each change is saved at once,** like everywhere else. Until someone arranges their own, it shows the first few types and the recent changes.
- **A widget shows the first five entries** of its list and leads to the rest. Each loads by itself, so a slow one holds nothing up.

*Settings*

- **The logo is drawn again in the browser,** as a PNG of at most 512 pixels. An SVG therefore works without the server ever keeping one, and whatever is hidden in a photo, such as where it was taken, is gone.
- **The color shows on the whole screen while someone chooses.** Colors that would be too light or too dark to read are adjusted where words need it, so nobody can pick an unreadable one.
- **The time zone can be changed too.** It was taken from the browser at setup, with no way to correct it.
- **Between 10 and 200 versions** of each entry can be kept.

*Themes*

- **Names of parts are the promise,** not class names: `data-slot` on parts, `data-button` on everything that looks like a button, `data-widget` on the home screen. [themes.md](themes.md) lists them.
- **They are read each time someone opens the app,** so adding one needs no restart.
- **A backup holds them,** so that a copy looks the same.
- **Anyone can load the files of a theme,** because the sign-in page uses it too. Only stylesheets, fonts, pictures and sounds are handed out.

*Activity*

- **Everyone gets what is about things they can see.** People who only view get changes, not what was deleted. What is gone for good can't say whether it was hidden, so only someone who sees every type hears of it.
- **The screen is in the menu for those who manage people or settings.** Others reach it from the recent changes, to keep their menu short.
- **Who has an entry open is only kept in memory.** A minute later it is of no use to anyone. The same question brings news of what others saved, so nobody goes on reading something old.

*The API reference*

- **Each address describes itself, right beside its code.** The test that tries every address as someone without access reads who may use it from there, so the two can't differ.
- **Every answer in the tests of the rules is compared with its shape.** A name that is missing, new or misspelled fails. This would also notice something being given out that shouldn't be.
- **`docs/api.md` is written by a test,** so it took no new tool.

*Finishing*

- **The first load is 220 KB, down from 257 KB.** Checking the filters in an address no longer brings the Markdown converter along. The home screen brings it to 269 KB, which is what the test measures.
- **Files of the interface are compressed when the app is built.** Until now they were sent as they are, unless a proxy compressed them.
- **Invitations are forgotten 90 days after they were used, canceled or ran out,** like sign-ins. Everything else that runs out goes the next day.
- **Every screen is checked against WCAG 2.2 AA by a test,** in light and dark, with axe. It is only used by the tests, so the app doesn't grow. It found a switch without a name and a button whose name differed from its words.
- **The keyboard never starts again at the top.** Opening a screen puts it at the start of the content, and when what was pressed goes away, it goes on from the nearest place. Only after a page loads does the first Tab offer to skip the menu.
- **What is typed straight after adding a field lands in it,** even within the same moment. The menu it was chosen from took the first letters before.

Left for later steps:

- **Phase 2:** the calendar and what is due to be sent, as widgets.
- **Phase 4:** a page to try requests on, and a description for each install with its own types.
- **Phase 5:** a theme for a whole brand.
- **Later versions:** undoing a whole day's changes from the activity, and looking through it by date.

Permissions are tested in every step from 3 onwards, not left to the end.

## Tests

- **Rules:** run against real databases on both engines, each with a fresh one. No pretend databases.
- **Leaks:** one test tries every address in the API as someone without access. It fails if a new address isn't covered.
- **Content:** the Markdown files from step 1. Any file that ever breaks is added.
- **Speed:** 10,000 entries of one type. Filtering, sorting and grouping under 150 ms, search under 600 ms. On GitHub, whose machines vary a lot, going over is a warning, and only three times the limit is a failure.
- **Browser:** five journeys. Set up an install; build a type and add an entry; lose the connection while writing and keep the text; filter, save and share a view with someone restricted; record a running field.
- **Size:** the spec's limits on memory, image size and start time.

A test must be able to fail for a real reason. A bug fix comes with the test that would have caught it.

## Final check

Phase 1 is finished when someone who hasn't seen PocketOrganizer can do all of this in a container, using only the interface:

1. Set it up and choose a name and color.
2. From Blank, define three unrelated types, such as songs, craft projects and animals, in a few minutes each.
3. Add entries with links between them, a running note, a running field, a file and one extra field.
4. Save a view that filters by a link and a date.
5. Invite someone who can see only one of the types, and confirm that nothing else shows.
6. Back up, throw the container away, and restore everything.

## Addresses used in phase 1

[docs/api.md](api.md) lists them all. It is made from the code. They may still change until API tokens arrive in phase 4, when `/api/v1` becomes a promise to others.

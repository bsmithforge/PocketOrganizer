# Phase 3 plan: Markdown collections

**Starts after phase 2.** Phase 1 keeps track of anything. Phase 2 adds languages, sending, dates, the entry page, cards, fewer steps and boards. Phase 3 lets people work with what they keep as Markdown files, while the database stays the source of truth. [Phase 4](phase-4.md) then runs PocketOrganizer on someone's own computer and connects it to other tools.

This is a first draft. The maintainer set its direction on 22 December 2026: at the end, someone should feel they are managing their collection of Markdown things, whether posts, songs or goats. So that feeling is worked out in the app first, and then kept in step with a folder on the server. On 24 December 2026 the maintainer split the first draft in two, so that this part has a finish of its own before the desktop app and the connections.

## The goal

Someone can see a collection of their entries as a tidy folder of Markdown files, one per entry, give it to a person or an AI agent, and bring the changes back safely. Then the same collection stays in step with a folder beside the server by itself.

It works the other way too. Someone can bring a folder of Markdown they already have, as it is, such as the `docs` folder of this project, and get a new type and a collection of it, without changing how its files are written to suit the app.

## Included

- One entry as one Markdown file, out and back in, from its own page
- Export and import of a view or of everything, with a preview of what will change
- Suggested types for files that match no type
- A history of each type's changes, where one change can be put back
- A folder of Markdown someone already has, taken as it is: a new type and a collection, without changing how its files are written
- Collections: a type or a view shown and managed as its folder of files, with the changes brought back through a preview
- A guide for AI agents to a collection's types, fields, choices and file format
- Keeping a collection in step with a chosen folder on the server, while the app runs

## Not yet

| Left out | Why |
|---|---|
| The local edition, folders on someone's own computer, calendar links, API tokens, webhooks, websites and the demo | [Phase 4](phase-4.md). They build on the collections and the rules for files made here |
| Google Drive and other cloud folders | Phase 5 starts with Google Drive, after keeping a local folder in step has proved itself. It uses the same rules, and other services come later |
| The files deciding, rather than the database | It would change permissions, history, saving while offline and how clashes are handled. The database stays the source of truth |
| Keeping a folder in step while the app isn't running | Changes made meanwhile are found when it starts again |
| Editing together live | Version markers and visible clashes keep things safe enough here |
| An AI service built in | Agents use the folder, and later the API or a server for AI tools. PocketOrganizer sends nothing to an AI service |

## Keeping it light and safe

1. **One way to change content.** A change from a file goes through the same actions as one made in the app or the API, so checks, permissions, history and activity can't drift apart.
2. **One set of rules for files.** Bringing files back by hand and keeping a folder in step use the same preview, the same clashes and the same rules. Where the files come from doesn't change the rules.
3. **Only chosen folders.** PocketOrganizer reads only a folder someone chose. It never searches a computer by itself.
4. **Private until shared.** A collection holds only what its owner can see. Hidden and missing get the same answer.
5. **Nothing lost quietly.** A clash, a file it can't read, or a missing file is reported. It is never quietly overwritten, dropped or deleted.
6. **The folder stays plain.** Files hold fields and Markdown. What PocketOrganizer needs to keep them in step stays in the database, or in its own small folder beside them.
7. **Measured before it grows.** A collection of 10,000 entries is read and caught up in batches, never one query per file.

## The collection

A collection is a named set of entries, usually one type or one saved view. As files, it looks like this:

```text
goats/
  juniper.md
  marigold.md
  pip.md
  .pocketorganizer/
    collection.json
```

- A folder the app makes has the entry's permanent `id` at the top of each file. The file's name is only for reading, and can be changed without making a second entry.
- A folder someone brings keeps its files as they are. The app adds nothing to them, and remembers which file is which entry in its own `.pocketorganizer` folder.
- **Each collection has a shape:** how its files are named and laid out in folders, which names in them are which fields, and how languages, links and dates are written. A folder the app makes has the app's own shape. A folder someone brings gets a shape suggested from its files, which they can change in the preview, and whatever the app writes back keeps that shape.
- **A file is written again only when its entry changed,** or when a file it links to was renamed or moved, and then only that link's address changes. The rest of it stays as it was, so a folder someone brings isn't tidied behind their back.
- A collection of several types names the type in each file. One of a single type may name it too, so that a file still makes sense on its own.
- A type in several languages is written either as one file for each language or with every language in one file, in one of the layouts the app offers, as the type says. A collection can also show one language alone.
- The files hold the fields and text the collection shows. History, permissions, activity and the exact copies of sends stay in the app.
- The `.pocketorganizer` folder belongs to the app and can be made again. It may hold the collection's identity and last matching point, but never keys or passwords. Removing it means the folder is read afresh, and never removes an entry.
- Files that aren't entries stay where they are, and are listed as such.

## How changes come back

Whether a folder is brought back by hand or kept in step, the same happens:

1. Each changed file is read as YAML 1.2 and Markdown, and checked against the collection's type and the person's permissions.
2. A preview shows, as cards, what will be added, changed or moved to the trash, and what can't be read. Nothing changes before someone accepts it, unless the collection is set to keep in step by itself.
3. Each entry that is accepted changes in one transaction, with the usual history and activity.
4. If both the file and the entry changed since they last matched, neither wins. Both are kept, and someone chooses.
5. A missing file offers to move the entry to the trash, with Undo. Deleting for good is always done in the app.

## Build order

### 1. One entry as a file (done)

The file format of section 10 of the spec, for one entry, out and back in: Download as a file from the "⋯" menu, and dropping the file on its page. Links, files, languages, running fields and extra fields come back as they were. A type with Languages gets its setting for one file for each language or one file with every language, and this step works out how one file holds several languages, as a rough version tried before it is built.

The rough version also settles how a folder is read as it is, because one file and a whole folder follow the same rules: names, layouts, languages, links, dates and which file is which entry. Building that comes in steps 2 and 4.

**Done when** an entry with every kind of field goes out and comes back unchanged, on both engines, and a file with mistakes is refused with each one named.

**How the server side is built.** The rough version is in the maintainer's documents, under `rough-version-file`, and the maintainer approved it on 24 December 2026, with what it suggested, as the Decided table says. The server side of the app's own shape is built, for one language and for one file for each language.

- Reading and writing go through a shape, which says which names in a file are which fields. Nothing assumes a file has an `id` or anything at its top. The app's own shape is the first, and a folder someone brings gets one of its own in steps 2 and 4.
- `GET /entries/:id/file` gives an entry as a file, in one language, as the person can see it. The app keeps a copy of what it gave, for that person alone: the last five for each entry and language.
- `POST /entries/:id/file/preview` says what a file would change, and `POST /entries/:id/file` saves it, all of it or none of it, through the same actions as a change on the page, with the usual history and activity. Each part is compared with the copy that was given out and with the entry now: what only the file changed is a change, what only the app changed stays, and what both changed is a clash, for someone to choose.
- A file is read as if anyone could have written it: up to 1 MB, as YAML 1.2, at most 20 levels deep, and without anchors, aliases, merges, directives or tags other than YAML's own. Names such as `__proto__` are refused. Each mistake is named with its line, and a name the type doesn't know is offered, never dropped.
- YAML is read with the `yaml` package, version 2.9.1, ISC license, which needs no other package. It reads YAML 1.2 and says where each value was written, which naming the line of each mistake needs. Only the server uses it. It adds 230 KB to the server's file, 53 KB compressed, and nothing to what the browser loads. Reading TOML, which some folders use, comes in step 2.
- A link in a text to an entry someone can't see is only its words, in every answer and in files. Saving the text compares it with what they were shown, line by line and then word by word, and puts each link back around its words where at least half of them are still there and the text reads the same with it. Going back to an earlier version is exact, and puts back only what that version had.

**The screens, and every language in one file.** Built on 25 December 2026, after the rough version was approved.

- **Every language in one file** is written as the Decided table says: the first language as in a file of its own, then each other language under its code, with only the fields that differ in it and its `releases`, and its text after a line such as `<!-- language: fr -->`. A language with nothing written in it yet still has its place, empty. A language the file leaves out stays as it is, and a file whose other languages were taken out is still known by the copy it was made from.
- **The type's setting** is "Files", under "Written in several languages" in the builder, once the place has more than one language: One file for each language, the Default, or Every language in one file. `languageFiles` on a type keeps it. It is refused while a field is named like a language, such as `fr`.
- **The "⋯" menu** has "Download as a file" and "Update from a file…" after Duplicate. Someone who may only look gets Download alone.
- **A file dropped on the page,** or chosen with Update, shows what it would change: each change as a change, with the language it is in, clashes to choose between first, names the type doesn't know, kept as fields of the entry's own unless left out, and a notice when the file is in the other layout or its copy is gone. A file with mistakes names each on its line, with Choose another file. One that changes nothing says so.
- **Undo** in the notice takes all of a saved file back. `POST /entries/:id/file/undo` does it, for whoever saved it, within 10 minutes, and only while nothing changed since. The server keeps it in memory, like the entries people have open, so a restart forgets it.
- **A note later than now** is refused with the place's time now and its zone, which is how a file writes times.

**The journeys,** tried on 25 December by AI assistants with only a browser and the goals, each on an install of its own, and once more by a third after the fixes below:

1. Juniper's weight and a note through her file, then taking it back, wide in light and in dark: passed with friction. Downloading the file and bringing it back took 5 clicks and a file choice. Both walkers first dated the note 09:00 this morning, which was later than now in the place's time, and the mistake said neither why nor in which zone. Both took the save back by hand once the notice was gone.
2. A clash and a mistake, on a phone in dark mode: passed with friction. "about 14" for the weight was refused on its line, and choosing the fixed file took the menu again. The clash was clear, and Juniper ended in the Orchard at 14 kg with nothing lost.
3. The French post through a file with every language, wide and then on a phone: failed at first, because the file had no place for French, so the first walker guessed the format three times. After the fix, the second walker wrote French in the right places at the first try, on a phone, in 10 taps and a file choice, 4 of them for the setting.
4. Juniper's file as someone who may only look, on a phone: passed, with Download and no Update.

What they found, now fixed:

- **A file with every language showed nowhere to write a language** that had nothing yet. Each one now has its place, empty.
- **Taking those places out** made the file lose its copy, so every difference counted as a change. It is known by its copy now.
- **A note later than now** said "The date must be a day, or a moment with its offset, that has been already." It now says "A note can’t be later than now, which is 2026-12-25 08:52 in Europe/Paris." The guide says that times in a file are the place's time.

What still gets in the way:

- **Undo lasts as long as its notice,** as every Undo in the app does. After that, what a file changed is taken back one thing at a time, and the story keeps what was removed, as it always does.
- **The place's time is not the person's own** when they are somewhere else, so a time copied from the page can be a few hours off in a file. The mistake and the guide say which time a file uses.
- **The setting is inside "Written in several languages",** where one walker had to look for it, because it only matters for a type with languages.
- **Download shows no notice of its own.** The browser shows the file it saved.
- **Someone who may only look** finds no Update item, without a reason, as for everything that changes an entry.
- **Seen on the way, not part of files:** "Sam Lee also has this open" stayed on the page after Sam signed out in the same browser, the builder's Save bar covers the end of the form on a phone, and the handle of a part of the text stayed where the pointer had been after a file was saved.

**Ease of use,** measured on 25 December:

| | Takes |
|---|---|
| Downloading an entry as a file | 2 clicks: "⋯" and Download as a file |
| Bringing a changed file back | 3 clicks and a file choice: "⋯", Update from a file…, and Save. Or a drop and Save |
| A clash | One more click, to choose which to keep |
| Taking a saved file back | One click on Undo, or Ctrl or Cmd and Z |
| Keeping a type's languages in one file | 4 clicks: Change this type, Written in several languages, Every language in one file, and Save |

**Choices made while building it,** which the maintainer agreed to on 25 December 2026, as the Decided table says: where Download and Update sit in the menu, how long Undo of a file lasts, the empty place of a language with nothing written, and when the Files setting shows.

**Known limits.** Changing in a file when an item of the log was looks like taking it out and adding another. Changing the time of a send looks like a new send, and is refused. A file of more than 1 MB can be taken out, but not brought back.

- Saving a file adds to the log and takes from it in the same number of queries for 3 notes as for 30. A note that was corrected costs three queries more each, because each is checked against its own marker, as on the page. A note with links or files looks them up for itself. Cells and sends go through their own actions, once for each channel. `test/server/as-file-queries.test.ts` counts it.
- A link in a text that someone wasn't shown goes when its words move, such as before another link, or when more than half of them change. In a long text with lines added or taken out in more than a thousand places at once, only the links in its unchanged start and end are sure to come back, so that saving stays quick.
- Two were judged too small to fix. The address that gives a file, and keeps a copy of it, can be set off from another site, which at most pushes out one of the person's own older copies. The copies stay when someone loses access to a type, but a copy is only ever compared with, for its own person, on an entry they can still change.

### 2. Export and import

A view or everything goes out as a zip of files. An import shows the cards of what it will add or change before anything happens, and names what it can't read. Suggested types are offered for files that match none.

Front matter in TOML, between `+++` lines, is read as well as YAML, with the `smol-toml` package, version 1.9.1: BSD-3-Clause license, no other package, and only on the server. It is needed because Hugo and Zola sites write their tops in TOML, as the `frontmatter-hugo` sample does, and a reader of our own would be several hundred more lines to keep right, with TOML's dates and tables. It is 140 KB unpacked with its README, of which the server loads 57 KB. Only `src/server/markdown/toml.ts` uses it, so writing our own reader, or leaving TOML out, changes that one file.

A folder taken as it is, such as this project's `docs`, becomes a new type and its entries. The type, its fields and the folder's shape are suggested from the files, even when they have no fields at the top, and links between the files become links between entries. Files that aren't Markdown, such as pictures, stay where they are and are listed. The folders inside it become a choice field called Folder, which the preview can leave out. A link can lead to a heading in another entry, such as `phase-3.md#keeping-it-light-and-safe`. When an entry changes, the rows, items and runs of words of its file that didn't change stay exactly as they were, even inside a table or a list that changed.

**Done when** a whole install's content goes into an empty one and comes out the same, after a preview, and unknown names, clashes and hidden content are each handled out loud.

**The plan,** written on 25 December 2026. Whatever the spec and the Decided table don't already settle is marked as a suggestion, and waits for the maintainer. Until they answer, it is built as suggested, with each choice kept in one place, so that another answer is a small change.

The parts, in order:

1. A rough version of the screens, in the maintainer's documents under `rough-version-import`, tried by a tester with only a browser before any screen is built.
2. Zips, read and written by the app's own code, while the rough version is tried.
3. Export of a list or of everything, in the app's own shape.
4. Import of that shape, through a preview, all of it or none of it, with Undo. Then everything goes into an empty place and comes out the same, on both engines.
5. Folders as they are: TOML, suggested types, short names, Folder, languages by folder or by file name, links between files, links to headings, wikilinks and pictures.
6. Writing those files back exactly, down to the rows, items and runs of words that didn't change.
7. The screens, once the rough version is approved, then the journeys, the measurements, the docs and the screenshots.

A focused security review follows parts 2 and 4, because they add archive handling, a storage path and new addresses. The full `/security-review` reads the whole step before it is merged.

**What everything holds,** as the spec's layout has it, and only what the person making it can see, as the Decided table says:

- `settings.md`: the place's time zone, its languages in order, and its channels.
- `types/`: each type as the spec's "A type" writes it, with its saved views and the order of its board. Views name fields by their keys.
- `content/`: each entry, as step 1 writes it.
- `files/`: each file that the entries use, with its description, which an entry's file doesn't hold. Where the descriptions go is a suggestion: one `files.md` beside them.
- `.pocketorganizer/export.json`: which file is which entry, and the version of each, so that a file brought back is compared with what was given out, as `_version` does for one file.

It leaves out members, the history of each entry, the activity, the exact copies of what was sent, install settings that can hold a password, the trash, home screens, calendar links, which are keys, the place's look, and the values of fields that were removed, as the Decided table says. The backup is what moves all of it.

**The export, as part 3 built it:**

- Each entry is `content/<type>/<entry>.md`, as step 1 writes it, with every language the person can read. A type with a file for each language gets a folder for each entry instead, such as `content/article/hello/fr.md`, and a language with nothing of its own yet has no file there.
- A link to an entry or a file in the zip is the path to it from the linking file, such as `../author/ada.md`. One to an entry that isn't in it, as from one list to another type, is named as in a file by itself.
- Each file is `files/<id>/<name>`, and `files.md` holds the descriptions and translations of those that have any.
- One list holds its type's file, the entries its view, filters and words find, in its order, and their files. It has no `settings.md`. Someone who may only look can export.
- Every path is made only of keys, codes and file names made safe. A key that isn't safe, which the app never saves, is made into one, and gets a number when it would be the same as another, or is a name Windows keeps for itself, such as `con`. The zip writer refuses any other path.
- A copy of each file is kept for whoever exported it, as for one file downloaded alone, so that a file that comes back is compared with what it was. The zip is sent as it is made, so it is never held whole.
- Because each keeps a copy, `GET /export` and step 1's `GET /entries/:id/file` refuse a download that another website started, as a change from one is refused. The browser says so in `Sec-Fetch-Site`. The app's own pages, a typed address, a bookmark and other programs, which don't send it, are fine.
- Entries are read and written 500 at a time, in the same queries for each 500, and other requests get their turn after each 100, so that an export doesn't hold up everyone else. 10,000 entries in two languages take 5.4 seconds on SQLite and 9.8 on PostgreSQL in the tests, and the longest anyone else waits is 0.2 seconds.
- A type's file names no field that was removed, not in its dates, its lanes, its views, their columns or their order, for anyone. That is stricter than the type's page, which shows them to someone who may change types, and is a suggestion: a removed field has no values in the export, so naming it would only bring back an empty field.

**The import, as part 4 built it,** for a zip in the app's own shape. Folders as they are come in part 5.

- The preview and the bringing in work it out the same way, in `import-plan.ts` and `import-types.ts`. An entry that is here already is read back as step 1 reads one file, against the copy that was given out. A new one goes through the same reader and the same rules, so there is no second reader.
- Everything comes in in one save, or nothing does: the time zone and the languages, the channels, the new types and their fields, the files, the entries, the trash of those chosen, the views and the order of each board. A file that is refused, such as a picture that isn't what its name says, is removed again with the rest.
- A type the person can see with the zip's key is used as it is, and its file in the zip is not read. A type that isn't here is made from its file. When anything here has its key, hidden types too, it gets a number, as makeType does for one made by hand. Both are suggestions. A link field in its file leads only to types the person can see, so one they can't is as if it weren't there.
- A place with no entries yet takes the zip's time zone, as the Decided table says, for someone who may change settings. One with no types yet also takes its languages in their order, which is a suggestion. Any other place keeps its own and adds the languages it lacks, after its own. A time zone that isn't one is a mistake in `settings.md`, on its line, and the place keeps its own. A full export doesn't bring the place's name or its look, so a new place keeps its own.
- A name the type doesn't have can be added to the type, which needs the right to change types, kept on those entries, or left out, once for each type.
- Entries this place gave out that the zip doesn't have are listed as missing, and go to the trash only if they are chosen.
- A link to an entry of the zip that stays out, such as one whose type can't come in, is left out, and the preview says so. A link to an entry that is neither here nor in the zip is refused on its line, as for one file. One from an entry that is here to a new one of the same zip is checked once the new one is there.
- An ID that doesn't look like one is never used. A list in `export.json` with one is set aside, so each file is compared with what is here now, and a file whose `id:` isn't one can't be read, with its line.
- A view that names a field, an option, an entry or a person that isn't here leaves out that condition. One that can't be made at all is named in a notice, and the rest comes in.
- A note or a send in a new entry keeps the name of whoever the file says wrote it, in a new `writer` column of the log and of sends, and shows whoever brought it in as the one who added it. In an entry that is here already, a file still can't speak for others, as in step 1.
- Undo takes all of it back, for whoever brought it in, within 10 minutes, and only while nothing it brought changed since. Nothing that it didn't bring may link to what it added either, in a field, a text or a note, and nothing may have been added to what it made, such as an entry or a view of its type, or a plan or a send on its channel, since Undo would delete those with it. Then it says only that something links to it now, or was added to it, since what that is may be hidden. A link from an entry it changed doesn't count, since Undo puts that entry back as it was. It deletes the entries, views, types and channels it added, puts back the entries it changed and those it trashed, the languages and the time zone, and hides the fields it added to types that were here. Hiding rather than deleting them is a suggestion, so that nothing else written in them meanwhile is lost. Like Undo of one file, it is kept in memory, so a restart forgets it.
- Someone who may only look can't send a zip, and only whoever sent one can see its preview, bring it in, or let it go.
- Two bugs of step 1 were found and fixed on the way: a second field that keeps a running log was compared with the entry as it was before the first changed, and a new field of the entry's own that keeps a log got its first item twice. Log items brought in at one moment now keep their order.
- The focused security review of parts 3 and 4 found nothing high or medium, and five bugs, each now fixed with a test that fails without the fix: an ID that wasn't one could be given to a new entry, Undo removed links that others had made since, a time zone that isn't one was saved, the ID a new entry got showed whether that ID was in use, and a link field in a type's file could tell a hidden type from a missing one. Testing those found two more in the preview: a file whose `id:` was wrong showed no mistake until it was brought in, and an entry that is here, changed to link to a new one of the same zip, was refused.

**Speed and limits after part 4,** measured on SQLite:

- A preview takes the same 14 queries for 40 new entries as for 10, and an export brought back unchanged takes 11, with no file read again.
- Bringing in takes about 60 queries and about 3 milliseconds for each simple entry, because each goes through the same save as one file. For 10,000 entries that is about 30 seconds in one save, which on SQLite holds up everyone else. Part 5 brings new entries in 500 at a time instead: see below.
- The preview reads new entries with the same reader but checks less than the save does. A mistake found only while bringing in refuses all of it, and names the file and line.
- One list brought into another place refuses each link to an entry that isn't in the zip. Everything brought into an empty place keeps all of them.

**Folders as they are, as part 5 built it,** with the real folders in `test/folders/samples` and this project's `docs` as the main tests, in `test/server/import-folders.test.ts` and `import-folder-rules.test.ts`:

- A folder that isn't in the app's shape gets one suggested type, named after the folder, with a field for each name at the top of its files, its text, and Folder when it has folders inside. Each kind is guessed from the values: a list of `[[wikilinks]]` is a link, a list that is sometimes one word is tags, an empty value counts for nothing, and a value that differs between languages is never a choice.
- Each entry is named by `title` or `name` at the top, or else by its first heading, or else by its file's name. In a folder with `[[wikilinks]]` the file's name comes before the heading, since notes apps name each note by its file and link to it by that name. A name with spaces, or one that is only a number, is kept as it is written.
- A page bundle, a folder whose `index.md` or `_index.md` is the page, is one entry, and its folder isn't a Folder.
- The preview can change the suggested type before it is made: its name, plural and privacy, the name and kind of each field, leaving a field or a folder inside out, and whether names come from the first heading or the file. A name that is left out stays in the files as it is, and isn't asked about. A change that makes no sense is refused, each with why, such as leaving out the field that names each entry.
- A picture is matched by what it holds with one here that the person can open, so the same folder brought again brings none of its pictures again.
- Files, a folder or a zip dropped on a list come into its type, through `POST /imports?into=`. Only someone who may change that type's entries can, and for anyone else it isn't found, with nothing kept. A folder brought before keeps the shape it had then. A zip in the app's own shape with more than one type brings only that type's entries, and says "This list holds goats only." for the others.
- Each folder's shape, and the copy of each of its files, are kept in a collection, which Undo takes back with the rest.
- The focused security review of part 5 found nothing high or medium, and five small things, each now fixed, with a test that fails without the fix where there is a rule to break. The preview refused a link field that names an entry by its ID, which bringing it in takes. The preview missed a file field naming a file that is hidden or isn't there, which then refused all of it: now it is a mistake on its line, with the same words both ways. Undo didn't look again at what its person may do: now it is refused, naming nothing, once they may no longer change a type it touched, or types, or settings, as it needs. A link to a heading kept the heading decoded, so `%29` or `%0A` could end the link or the line: it now keeps it as it was written. And taking a collection away now names the place, as every other query does.

**Many new entries at once,** since part 5. New entries come in 500 at a time. Each file goes through the same reader as one file dropped on an entry, is compared with a blank entry kept in memory, and is checked by the same rules as a change on the page, with what the checks look up asked for once for the whole batch. Then each batch is written in the same queries, however many entries it has: on SQLite, 60 queries bring in 100 or 500 new notes, 82 bring in 600 or 1,000, and Undo takes 32 and 46. 1,000 short notes come in in 0.8 seconds, and 5,000 in 3.6, about 0.7 milliseconds each, where each took 3 before. `test/server/import-many.test.ts` counts them, and checks that what a batch writes is what one save writes: the words that search finds, links both ways, the files used, the first point in each entry's story, and each language's text. An entry with a log, sends or where it goes, or a mistake to show, still comes in by itself, through step 1's rules, which say what the mistake is. A new entry now has one point in its story, as one made on the page has. Before, a stage set by its file added a second.

**Measured after part 5,** on SQLite and PostgreSQL alike. "Same again" counts the files that a second import of the unchanged folder finds the same. Writing them back out exactly is part 6.

| Folder | Markdown files | Read as entries | Fields its tool agrees with | Same again |
|---|---|---|---|---|
| `plain-rust-book` | 24 | 24 | 2 of 2 | 24 |
| `blog-minima` | 6 | 6 | 8 of 9: Jekyll takes categories as a list, and they became a choice | 6 |
| `blog-docusaurus` | 4 | 4 | 6 of 6 | 4 |
| `components-docusaurus` | 5 | 5 | 4 of 4 | 5 |
| `components-hugo` | 3 | 3 | 6 of 6 | 3 |
| `frontmatter-hugo` | 5 | 5 | 6 of 6 | 5 |
| `notes-para-vault` | 20 | 17: three templates hold `{{date}}`, which isn't YAML, and can't be read, each with its line | 12 of 12 | 17 |
| `notes-daily-vault` | 11 | 10: one template | 4 of 5: the template's date made the date text | 10 |
| `recipes-cookbook` | 3 | 3 | 11 of 12: each is named by its first heading, and Jekyll names it by its file | 3 |
| `multilingual-kubernetes` | 8, in 4 languages | 2 | 14 of 14 | 2 |
| `messy-generated` | 4 | 4 | 6 of 6 | 4 |
| `docs` | 26 | 26 | 3 of 3 | 26 |

**Left for later from part 5:**

- A folder brought again into its type added another collection beside the first. Part 6 updates the one there instead.
- A link field read from `[[Name]]` had to be written back as `[[Name]]`. Part 6 does.
- An entry with a log or sends still comes in one at a time. Part 6 looked at why, below, and part 7 batches the notes.
- The docs folder takes about 2.5 seconds to bring in, almost all of it reading its long pages as Markdown several times. Part 7's speed test says whether that matters for ordinary entries. The editor takes 0.3 seconds to save a page of 155,000 letters, such as `phase-2.md`, as it did before part 6, because it reads the whole text again.

**Folders written back, as part 6 built it,** in `src/server/markdown/folder-out.ts`, `folder-top.ts` and `src/server/actions/collection-out.ts`, with the real folders and `docs` as the tests, in `test/server/folder-back.test.ts` and `folder-again.test.ts`:

- A file whose entry didn't change comes back exactly as it was kept, with its byte order mark and its line endings.
- In a file that changed, only what changed is written again. A value at the top is written in its place, the way the file wrote the one before: bare, or in double or single quotes, a time with the same separators and offset, such as `2016-05-20 22:21:36 +0200`, and a day bare in TOML. In a list only the items that changed are written, and a list of one stays a single value where the file wrote one, as `categories: misc`. A value taken out takes its lines with it, and a new name goes at the end of the top, or in TOML before its first table. Comments and names the app doesn't know stay as they are. What is written is read again, and a value that wouldn't read back the same is written again whole, in the app's way.
- A name that the first heading says changes only the words of that heading.
- A changed block of text keeps what didn't change in it as it was written: the words, lines and marks around the change, the rows of a table with their spaces, the items of a list, the line under a heading, reference links, escapes and bare addresses. A new item of a list is written as the others are, with their marker, and numbered `1.` each time if they are. This is a three-way merge, in `src/shared/text/merge.ts`, of the block as the editor would have written it before, as it writes it now, and as it was written. When what it keeps wouldn't read the same as the change, the block is written as the editor writes it, as before part 6. It is the editor's own rule, so it holds for every entry, not only for folders.
- Links follow the files they lead to. A file whose Folder changes moves, and every link to it, and each of its own, changes its path, written the way it was: with or without `./`, its ending, `%20` or a `/` first. In a notes folder, a renamed note's file is renamed, and each `[[Old name]]` becomes `[[New name]]`, in the text and in link fields, keeping the words after `|` and a heading after `#`. A link field read from `[[Name]]` goes back as `[[Name]]`.
- A file's name follows its entry where the name says something: its day, as in Jekyll's `2016-05-20-welcome.md`, its name in a notes app, where the file is the name, or its short name where the file is named by it. A page bundle, an `index.md` in a folder of its own, is never renamed or moved, since its folder holds its pictures.
- An entry added here gets a file written as the folder writes its others: in its Folder, named by its short name, by its day and short name in Jekyll, or by its name in a notes app. Its top is in YAML or TOML as the folder's files are, with each value written as another file writes that name, a time with its offset, and its name as a heading where the folder names its entries that way. A language with nothing of its own gets no file.
- Bringing the same folder in again updates its collection rather than adding another. A folder with another name is another folder, kept in a collection of its own with a shape of its own, so that it never mixes into the one brought before. That is a suggestion, which the maintainer hasn't decided yet. Each file is matched with an entry by its path first, then by its short name, and is compared with the copy kept of it, so that a change made here stays when its file didn't change. A file gone from the folder is offered for the trash, and leaves the collection when it goes. Undo puts the collection back as it was.
- A file whose entry is in the trash waits until the entry is restored, as a change on its page does, and its card says "This is in the trash. Restore it first." Before, the preview showed it as changed, and bringing it in then refused everything, for the app's own zips too. Only someone who may change the type learns that the entry is in the trash: for anyone else it is as if it weren't there, as on its page.
- A collection keeps each entry's short name as its file had it, so that a file named by it can follow a new one. Migration 0024 isn't on `main` yet, so it was changed rather than followed by another.
- Writing a collection back has no address yet. Step 4's collection screen is the first to need one, a suggestion.

**The focused security review of part 6** found nothing high or medium, and five things to fix, with three small ones, most of them about never losing what someone wrote. Each is now fixed, with a test that fails when the fix is broken, in `test/server/folder-paths.test.ts` and `folder-write.test.ts`:

- A Folder's name went into a file's path as it was, so a Folder called `../../../../etc/cron.d` led out of the folder. Now each part of a Folder's name is refused when it is empty, `.` or `..`, or has a control character or a backslash, and every path is made the one way it can be written and refused when it starts with `..` or `/`, where the path is made, so that every caller has it.
- Two entries could get the same path, so that one file took the place of another, as a note renamed "Ideas" beside a new note "Ideas". A file that stays where it was keeps its name, and any other that would have the same name, also with other capitals, as macOS and Windows see them, gets a number at its end, as `Ideas-2.md`.
- Taking a name out of TOML could take a line out of a value in three double quotes, since the scan didn't skip what was escaped inside it. Now it does, and every other value has to read back the same after any change, not only the one changed.
- Changing a YAML list dropped the comments between its items. They stay where they were, and any left over follow the last item.
- A folder with another name brought into a type mixed into the collection of the one brought before. It now starts its own, as above.
- Lines of HTML before a heading were written twice when they changed: once before the heading, where they were, and again below it. Now they take the place of the old ones.
- The server's merge of a text now has the editor's check: each block it changed has to read as the same block written whole, or it is written whole, and blocks it didn't change stay as they were.
- `folderOut` now refuses a collection that isn't the type's, or a type the person can't see, as not found, and `collectionsOf` gives each collection's type.

**Measured after part 6,** on SQLite and PostgreSQL alike. Each folder is brought in and written back with nothing changed. Then a letter is typed into one block of each entry's text, saved as the editor saves it, and each file written back is compared with the one that came in. The block is the one in the middle of each text, so that lists, tables, quotes and links are typed into as well as first paragraphs.

| Folder | Files written back | The same when nothing changed | Entries typed into | Characters changed outside that line |
|---|---|---|---|---|
| `plain-rust-book` | 24 | 24 | 24 | 0 |
| `blog-minima` | 6 | 6 | 6 | 0 |
| `blog-docusaurus` | 4 | 4 | 4 | 0 |
| `components-docusaurus` | 5 | 5 | 5 | 0 |
| `components-hugo` | 3 | 3 | 3 | 0 |
| `frontmatter-hugo` | 5 | 5 | 5 | 0 |
| `notes-para-vault` | 17 | 17 | 17 | 0. In one, the letter went into the words of a wikilink, which became `[[Health Habits\|QHealth Habits]]` on its line |
| `notes-daily-vault` | 10 | 10 | 10 | 0 |
| `recipes-cookbook` | 3 | 3 | 3 | 0 |
| `multilingual-kubernetes` | 8, in 4 languages | 8 | 1: the other has no text | 0 |
| `messy-generated` | 4 | 4 | 3: one file is empty | 0 |
| `docs` | 26 | 26 | 26 | 0 |

Typing a letter into every block that can be changed, one at a time, and saving it as the editor does: before the merge, 182 of the 792 blocks of the Rust book changed only by the letter, and 1,646 of the 1,723 of `docs`. After it, all of them do, and so do all of every other folder's. In 16, the words the editor shows differ from those written, as in a Hugo definition list, so the script couldn't find its letter by them, and the letter is still the only change.

**What still changes beyond the letters typed,** found by trying each kind of block, and kept in `test/shared/text.test.ts`:

- A cell of a table that grows keeps the spaces after it, so the columns may no longer line up. A new row has no spaces to line it up.
- The line under a heading grows with its words, as `Part` and `---` become `PartQ` and `----`.
- A new block, and a changed block whose kept parts would read differently, such as bold added across words that had marks of their own, are written as the editor writes them: `*` for emphasis, `**` for bold, and one space after a list's marker.
- A link added here to an entry that isn't in the collection, such as one of another type, is written `entry:<id>`, which only the app can follow. A picture added here is linked as `files/<id>/<name>`, which step 4 has to write beside the files.
- When a clash kept what is here, the file stays apart from its entry, so the collection keeps the copy it had, and the same file brought again shows the clash again until the folder is written back.
- A TOML value in a new file is in double quotes, even where the folder's others use single ones.
- A Jekyll post added here without a day gets none in its name, so Jekyll leaves it out.

**Notes of new entries, many at a time,** since part 7. Until then an entry with notes came in by itself, since the batch took only values, and the log's own save checks each note with queries of its own, adds the notes, and writes the entry again to show the newest value of each field that keeps a log. Now each note goes through the same checks, with what they look up asked once for the batch: a note can't be later than now, its text can link only to entries and files the person can see, and a value has to suit its field. An entry with a note they refuse comes in by itself, which says what is wrong with it. The newest value of each field that keeps a log is worked out before the entry is written, by time and then by the order the file gives them, as the log shows them, and every note of the batch is added at once, after all the new entries, since a note can link to one that comes later. A value that keeps a log, given at the top of a file without a note, no longer keeps an entry out of the batch either. 10 entries with notes come in in the same queries as 40, and `test/server/import-many.test.ts` checks that what the batch writes is what the log's own save writes: each note with its values, the newest value shown, the words search finds, the links from notes, the files they show and the activity. An entry with sends or where it goes, or whose file in another language translates its notes, still comes in by itself.

**Bringing in 10,000 entries with notes,** measured by the speed test, which exports 10,000 entries with two notes and three values each, 8 MB zipped, and brings them into an empty place. Before part 7 they couldn't come in at all, since the activity of 10,000 new entries was written in one query, which can't take that many values. With only that fixed, they came in one at a time, in 61 seconds on SQLite and 106 on PostgreSQL. Now they take 20 seconds on SQLite and 25 on PostgreSQL. Reading them first takes 3 seconds on either, so the 2.5 seconds that `docs` takes, as part 5 found, come from its long pages, not from how many files it has. On SQLite nobody else gets an answer meanwhile, since a save there is never interrupted, which is why the aim is 30 seconds.

**Undo of those 10,000 took 32 seconds on SQLite,** and 10 on PostgreSQL, almost all of it deleting the entries. SQLite looked up each entry's notes through an index that only narrows them to the place, so it read the whole place's log for each entry it deleted, and again each time someone opened an entry's notes, which no test had noticed. That index keeps a note from being added twice when a request is sent again. Migration 0025 makes it hold only the notes sent that way, so that it is no longer chosen, and Undo now takes 1 second, and 2.5 on PostgreSQL. The copies a collection keeps of its files had no index by entry either, so migration 0024 has one now. `test/server/indexes.test.ts` checks that whatever refers to what is deleted many at a time, such as entries, notes and files, is found through an index.

**Ask about the past,** since part 7. When a folder comes into a type that sends, the preview names its channels, and for each one its new entries can be already sent, not planned, which is the default, or not going. Already sent records a send for each new entry in each language of its files that the channel takes, the way marking it sent by hand does: nothing is sent, and it is recorded even when a field the channel needs is empty. It is dated by the entry's own day, the first of its dates on the calendar, or else its first date field: a day at noon in the place, a moment as it is, and now when it has none or it is still to come. Not going says the entry isn't going there. Both are recorded inside the same save, and Undo takes them away with the entries. Only someone who may send is asked, and the choices refuse a type or a channel that wasn't asked about. `test/server/import-past.test.ts` brings the Jekyll blog's posts into a type with two channels.

**What the focused review of Ask about the past and the batched notes found,** none of it high or medium, each with a test that fails without its fix:

- A type that keeps its channels but has stopped sending was still asked about the past, and choosing already sent failed the whole import. Only a type that sends is asked now.
- The preview didn't read the notes of a new entry, so a note that links to what isn't there or is hidden, a value with a file the person can't open, or a note later than now failed the bringing in as a whole. Nor did it read a new entry's fields of its own or where it goes, so a channel that isn't there did the same. The preview now reads all of them as bringing them in does, in `import-rest.ts`, and checks each note with the log's own rules, with what it looked up for the batch, so each shows on its line, in the same words for hidden and missing, and the rest still comes in. A link by name to an entry that comes in with it is taken in the preview too, as bringing it in takes it. Reading 10,000 entries with five notes each now takes 6 seconds rather than 3, and bringing them in 23 on SQLite and 28 on PostgreSQL, since bringing them in reads them again first.
- A "once" sent again with another entry, or by someone else, hit the database's rule that each is used once, and the answer was "Something went wrong". Adding a note or an entry by hand did the same. Both now refuse it with `already_exists`, on `once`.
- What is said of the past read the days of all new entries in one query, which past about 32,000 of them SQLite refuses. It reads them 1,000 at a time, as every other lookup does. The speed test now brings a folder of 10,000 posts into a type that sends, as already sent, in 10 seconds on SQLite and 29 on PostgreSQL, and checks that no query takes a value for each of them.
- Found while testing that: a folder of more than about 1,000 files brought into its type couldn't be read on SQLite, since the entries it might be were asked for with a condition for each name, which SQLite can only nest so deep. They are asked for as two lists now, and each name then picks out its own.

**What the focused review of the preview's cards found,** one of it medium, each with a test that fails without its fix:

- The cards after the first 50 showed each entry here as it was then, but checked only that the person could see it when the preview was made. Someone whose access to a private type was taken away since still got its new values, and someone who may only look at a type still got the card of an entry that went to the trash since. Each entry is now checked against what the person may see when the page is asked for. One they can't see any more, or that was deleted, is a card that can't be read, since it changed, with nothing that came from it: no name, card, changes or clashes. A missing one isn't listed. `test/server/import-cards.test.ts` tries both.
- The name of an entry on a card was the one it had at the preview, above its card as it is now. Both are from the same moment now.
- The name of each entry that is here was asked for in one query, which past about 32,000 of them SQLite refuses. It is asked for 1,000 at a time, and `test/server/import-many.test.ts` checks that a folder of 2,500 files brought again into its type takes no value for each in one query.

**Sends from before, many at a time,** since GitHub found a folder of 10,000 posts brought in as already sent slower than its aim on PostgreSQL. Each new entry was recorded as sent one at a time, with about fifteen queries each. Now 500 cells share each query, in `actions/sends-many.ts`, with the same checks as one alone, in the same order: the entry and whether the person may see it, a type that sends, whether they may record sends, a channel that is there and takes the language, and a cell that nobody has changed yet. A send's copy, what it lacks and the files it keeps are made by the same code as for one, which now takes many: `copyOf` is `copiesOf` with one, `addSend` is `addSends` with one, and a release that nobody had changed is added the same way. `test/server/sends-many.test.ts` checks that cells recorded at once write the same rows as each recorded alone, the releases, sends, the files they keep and the activity, and that each check refuses as one alone does, and then writes nothing. Bringing in the 10,000 posts as already sent now takes 5.2 seconds on SQLite rather than 10.3, and 8.5 on PostgreSQL rather than 29.9.

**Left for later from part 7's server side:**

- An entry with sends or where it goes, or whose file in another language translates its notes, still comes in by itself. It isn't common, and is as quick as before. What is said of the past is recorded many at a time since then.
- The list of an export's files, `.pocketorganizer/export.json`, is about 140 bytes for each file, and is held to `MAX_UPLOAD_MB` as any file in a zip is. At the default of 25 MB that is about 180,000 files, far past the 10,000 entries the app is measured with. Giving it a limit of its own would be a small change in the zip reader.
- Exporting 10,000 entries in two languages took 10.1 seconds on PostgreSQL in the test before part 7 and 10.8 after, just over the aim of 10. The test runs it in PGlite, which is slower than a PostgreSQL server, and GitHub only warns about it. SQLite takes 5.6.

**Left for later from part 6:**

- Batching the notes of new entries, in part 7.
- An address to write a collection back, and writing its pictures beside it, in step 4. It has to check that the person can see the type and that the collection belongs to it, before anything else. `folderOut` refuses both too, as a second guard.
- A Folder renamed here doesn't move the files already in it, since their entries still hold the same option. Only an entry moved to another Folder moves.
- A link to an entry outside the collection could be written as the app's address for it.

**Zips** are read and written by the app's own code, on Node's `zlib`, and zipped in the browser with `CompressionStream`, so no package is added. A suggestion, which part 2 builds while the maintainer decides. The package it would otherwise be is `yauzl` 3.4: MIT, 110 KB and one more package, for reading only. A zip is read as if anyone could have made it:

- Nothing in it is unpacked to disk. A path only becomes a name, a short name or a Folder, and a picture becomes an upload under an ID of its own.
- A path that is absolute, or has `..`, a backslash or a control character, is refused.
- A link, which a zip can hold as a file, is refused.
- A file is refused when it unpacks to more than the zip says, or overlaps another. The limits are 1 MB for a Markdown file, `MAX_UPLOAD_MB` for any other, and in all ten times the zip's size, or 100 MB if that is more. The sample folders and `docs` unpack to one to three times their zips, so four times, as first planned, was too close. So 100 MB counts for a zip under 10 MB, where a small zip of very repetitive text can unpack to much more than ten times its size and is still harmless, and ten times its size counts for a larger one, so that the time and the space it takes stay in proportion to what was sent. A file packed into more than it unpacks to, by more than a hundredth and 1 KB, is refused too, since no tool packs a file that way.
- A zip with more than 50,000 files, or more than 20 folders deep, is refused. A zip inside a zip is listed, not opened.
- Two names that are the same after Unicode normalization and ignoring capitals are refused, and so are a file and a folder with one name.
- An encrypted file is refused, with why, and so is one packed in a way other than deflate, such as bzip2. Zips over 4 GB, sizes written after a file, and names in encodings older than UTF-8 are read: a name that doesn't say it is UTF-8 is read as UTF-8 when it can be, as a Mac writes it, and otherwise as CP437, as Windows Explorer writes it in the United States. What a Mac adds in `__MACOSX` is left out. `test/folders/zips` holds zips made by Finder, Info-ZIP, 7-Zip, bsdtar and `git archive`, and says why Windows Explorer's is built by the test instead.

**From the browser,** files, a folder or a zip go to the server in one request, as a zip: the browser zips files and folders itself, keeping their paths. The server streams it into the data folder under a random name, counting the bytes as they arrive, not as the request says, up to a new setting, `MAX_IMPORT_MB`, 500 by default, as the Decided table says. It is removed an hour later, once it is brought in, and when the app starts. Each person can have three waiting, and a fourth removes the oldest, so that nobody can fill the disk. Only someone who may change some type's entries, or change types, can send one, so that someone who may only look holds none. Reading pauses every 200 files so that the app stays quick for everyone else, one import is read at a time in each place, and reading stops after two minutes.

**The addresses,** each with who may use it:

- `GET /export`: anyone who is signed in. It gives everything they can see, or one list as they see it, by its view, filters and language.
- `POST /imports`: anyone who may change some type's entries, or change types, with a zip. It gives the preview, and keeps the zip for whoever sent it. What the preview offers then depends on what they may do: bringing entries into a type needs the right to change that type's entries, making a new type or adding a language or a channel needs the right to change types, as it does anywhere else, and taking the zip's time zone needs the right to change settings. What they may not do is said, and nothing they can't see is named.
- `GET /imports/:id/cards`: only whoever sent the zip. The cards of the preview, 50 at a time.
- `POST /imports/:id/choices`: only whoever sent the zip. The preview again, after changing the suggested type, the names a type doesn't have, the past, the clashes, or what goes to the trash.
- `POST /imports/:id`: only whoever sent the zip, with the marker of the preview they saw. It brings in all of it, or none of it if anything changed since.
- `POST /imports/:id/undo`: only whoever brought it in, within 10 minutes, and only while nothing changed since, as for one file.
- `DELETE /imports/:id`: only whoever sent the zip. It lets go of it without bringing it in.

**The screens,** as the rough version shows them, which the maintainer approved on 25 December 2026, as the Decided table says:

- Each list gets a "⋯" with "Download as files", which gives the list as it is shown, and "Bring in files…". Dropping files, a folder or a zip on a list brings them into its type. Someone who may only look gets Download alone.
- New type offers "Bring in a folder…", for a folder that becomes a new type.
- Settings has "Download everything" and "Bring in everything…", and says what stays here.
- One page shows what bringing something in would do: the suggested type, with each field's name, kind and source to change; the languages to add; Ask about the past, once for each channel; then cards, with clashes and names the type doesn't have first, then new, changed, missing, those that can't be read, each with its line and reason, the same, folded, the links, and what stays where it is. Its button says what it will do, such as "Add 2 animals and change 3".
- A zip with something unsafe in it, such as a link, is refused whole, with each reason. A file that only can't be read stays out, with its line, and the rest come in.
- Someone who may change entries but not types can keep a name the type doesn't have on those entries, or leave it out, but not add it to the type, and the page says why.

**The screens as built,** and where they differ from the rough version:

- Languages the place doesn't have are asked about above the suggested type rather than below it, since a folder with many fields pushed them far down a phone's screen.
- Choosing files is two buttons, one for files or a zip and one for a folder, because a browser can't offer both in one window.
- Everything an import adds besides entries, such as types, channels, languages, fields and the time zone, has a list of its own, "This place".
- In the suggested type, only the name's source can be changed, from the first heading to the file's name. A new type's icon and color are changed afterwards, where types are.
- Where nobody uses languages or sends anything, Settings and the page say nothing about languages, channels or sends.

**What building the screens found on the server,** each fixed, with a test on both engines:

- One file from an export, or downloaded alone, is read as the file of its entry when it is dropped on a list. Its `type`, `id` and `key` were offered as fields. Which copy it was is known only while it says just what was given out, or says its `_version`. A file of an entry someone can't see comes in as a new one, as one that isn't here does.
- A name that an entry already keeps as a field of its own updates that field. It was refused as a name already taken.
- Undo takes away a name that was kept on an entry, and puts back the words of a note that a file corrected.
- An entry with a file for each language can change in more than one of them at once. Each clash is chosen by the path of the file it is in.
- Names the type doesn't have are asked about once, whatever their capitals or the language file they are in. One that can't be a field, such as one with names inside it, is left out, with a notice.
- A line of 60,000 brackets held up the server for 2.6 seconds, and ten times as many would have taken minutes. It takes no longer than other text now. So does a picture written into a text, as one word a million letters long.

**Left for later from the screens:** a list that differs between the files of an entry, kept as a field of its own, keeps only what the last file says.

**Choices waiting for the maintainer,** each a suggestion, which is built while they wait and is shown to the maintainer with the step's results:

1. An entry or a file from a zip keeps its ID only in a place with no entries yet, as when everything is restored, unless another place in the install has it. In any other place it gets an ID made from the place and the one it had, so the ID it ends up with says nothing about which are in use, hidden ones too. The same zip brought in again gets the same IDs, so it finds what it brought the first time, and an export brought back where it came from finds each entry by the ID it has. Its card is the same either way. This was first planned as keeping the ID unless anything had it, which showed whether an ID was in use, as the focused review of parts 3 and 4 found.
2. Links between entries in an export are written as paths from one file to the other, such as `../people/jo-park.md`, which Markdown viewers and agents follow. One file downloaded alone keeps step 1's way.
3. The spec's `collections` and `collection_files` tables start in this step, to keep the shape of a folder someone brings and the last copy of each of its files, which writing it back exactly needs. The collection screen stays in step 4.
4. One type is suggested for each folder, and folders inside it, such as an Obsidian vault's Templates, can be left out. `.mdx` files are read as Markdown, with what the editor can't reproduce locked, as anywhere else.
5. Zips are read and written by the app's own code, as above, rather than with a package.
6. A type's file in an export names no removed field for anyone, as part 3 says.
7. On import, a type that is here is used as it is, a type made from the zip gets a number when its key is taken, a place with no types takes the zip's languages in their order, and Undo hides the fields it added to types that were here, as part 4 says.
8. Someone who may change entries of some type, or change types, may send a zip. In the list of addresses this is called "bring".
9. A file by itself is one the app wrote only if its top has a type, an ID like those the app makes, and a short name or a language. Any other keeps its `type` and `id` as fields of its own.
10. Files in another language stay out of a type that is written in one language, and the preview says so.
11. A name such as `type`, which means something else in the app's own files, gets the key `type_2` when it is added to a type. Its name stays as it was.

**What is measured,** for each folder in `test/folders/samples` and for this project's `docs`: how many files are read as entries, how many suggested fields the folder's own tool would agree with, how many files come back exactly the same when nothing changed, and after one line is changed, how many characters change outside it. The aim is every file the same, and no character. `large-kubernetes` holds no files, only where to find them, so it is run by hand.

**Speed:** the speed test exports 10,000 entries in two languages, previews 100 changes to them, and brings all of them into an empty place, counting queries for each batch of 500, which must be the same for 1,000 entries as for 10,000. The aims are under 10 seconds to export or preview and 30 to bring in, and it says the longest the app paused.

### 3. A history for each type

A type keeps one list of its changes, shown for each field, and one change can be put back at a time, with Undo. A change of kind keeps the values it changed with the change, instead of in a removed field called "(before)", so that putting it back gives back both. [Its own page](phase-3-history.md) says how it works.

The maintainer asked for it on 26 December 2026, in this phase, after a "Category (before)" field brought back by mistake couldn't be told apart from Category. It belongs with files because what a type says is what every file of it says. It comes right after export and import, before collections, because it needs nothing from them. The maintainer agreed to that on 29 December 2026.

**Done when** the journeys on [its page](phase-3-history.md#tests-and-journeys) pass, the maintainer's own first: Category changed from a choice to a number by mistake, and "one" back without a second field. No change of kind makes a "(before)" field, every put-back can be taken back exactly, on both engines, and 100,000 values stay within the aim on that page.

### 4. Collections in the app

A collection screen shows a type or a view as its files, says how many there are and when they were last brought back, and offers the folder as a zip and the guide for AI agents. Changes come back by dropping the folder or its zip, through the preview. A collection made from a folder someone brought goes back out in its own shape, through `folderOut`. Its address checks first that the person can see the type and that the collection belongs to that type. This is where someone first feels they are managing their collection of Markdown things, so its journeys are tried before anything keeps in step by itself.

**Done when** someone can make a collection from a view, give its folder to an AI agent with the guide, and bring the agent's changes back with their history, resolving a clash without losing either side. Its journeys pass.

### 5. Keeping a folder in step

The same collection, kept in step with a folder that whoever runs the server chose, such as one mounted into the container. This builds the common reading, writing, matching and clash rules that every folder connection uses. It is watched while the app runs, and read again when it starts, because watching can miss a change.

**Done when** changing an entry changes its file, changing its file changes the entry, changes on both sides make a clash, and a stop halfway goes on without losing or repeating anything.

## Tests

- **The file format:** going out and back in, YAML 1.2 values, reserved names, links, files, languages and Markdown kept as it was.
- **Folders as they are:** a folder with nothing at the top of its files, one with names of its own, and one that lays out languages its own way each become a type and a collection. Going back out leaves every file whose entry didn't change exactly as it was. This project's `docs` folder is one of them.
- **Safety:** nothing outside the chosen folder, including through links in the file system, no keys in the files, and no hidden entry in a collection.
- **Changes from files:** added, changed, renamed, moved, missing, a clash, and a stop halfway.
- **Speed:** reading and catching up 10,000 entries in batches, never one query per file.
- **A type's history:** as [its page](phase-3-history.md#tests-and-journeys) says.
- **The API:** every new address has strict shapes, steady errors, permissions and its place in the reference.
- **Journeys:** make a collection, have an agent change it, bring it back, resolve a clash, and open the same entry from each place.

## Final check

Phase 3 is finished when someone can:

1. Make a collection from a saved view and see one tidy Markdown file for each entry.
2. Give the folder to an AI agent, have it add and change entries, and see the changes in PocketOrganizer with their history.
3. Resolve a clash without losing either side.
4. Keep the collection in step with a folder on the server, and see a change on either side reach the other.
5. Export and import, after seeing exactly what will change.
6. Bring a folder of Markdown they already have, such as this project's `docs`, and manage it as a collection without changing how its files are written.
7. Change a field's kind by mistake, and put the change back without ending up with a second field.

Someone who hasn't seen the app does these from goals alone. What gets in the way is fixed, or written down with why it stays.

## Left from phase 2

- **A time written with an offset,** such as `2026-12-30T19:00:00+01:00`, keeps its moment when it is sent or brought back as text, but gets the place's time zone, because an offset alone doesn't say which zone it was. A file has to keep the zone it names, such as `2026-12-30 19:00 Europe/Paris`, which is how a date and time is written out, and an offset that doesn't fit the place's zone at that moment has to be said in the preview rather than quietly changed. Found on 23 December 2026, while making a date and time able to be a day alone. Settled in step 1: see the Decided table.
- **A choice is written by its one name** in the file of every language, as the spec's file format says, because names stopped being translated on 25 December 2026. Step 1 reads and writes choices and channels that way.

## Decided

On 22 December 2026:

| Question | Decision |
|---|---|
| What is the source of truth? | The database. Folders are copies kept in step with it |
| What does a collection look like? | A tidy folder with one Markdown file per entry, and the app's own small `.pocketorganizer` folder |
| What comes first? | Managing a collection in the app, with changes brought back through a preview. Keeping a folder in step comes after, then the local edition |
| How are clashes handled? | When both sides changed since they last matched, neither wins. Both are kept, and someone chooses |
| What does removing a file do? | It offers to move the entry to the trash. Deleting for good is always done in the app |

On 23 December 2026:

| Question | Decision |
|---|---|
| How are entries in several languages written? | Either as one file for each language or as one file with every language, chosen as a setting of the type |

On 24 December 2026:

| Question | Decision |
|---|---|
| How do files hold several languages? | As the type chooses, from the layouts the app offers. One file for each language is the default. Each layout is written and read by a small part of its own, so more can be offered, and a dropped file comes back in whichever offered layout it was written, where that is certain. Decided by the maintainer |
| Must a folder follow the app's layout? | No. Someone can bring a folder of Markdown as it is, such as this project's `docs`, and get a new type and a collection of it. The app learns the folder's shape and writes back in it, adding nothing to its files. The app's own layout, with each entry's `id` at the top, is the shape of a folder it makes. Decided by the maintainer |
| Which layouts does the type's setting offer? | One file for each language, the Default, and every language in one file, written first language first. The two other ways in the rough version, by language and side by side, are kept there for later. Decided by the maintainer |
| How does a file show that the entry changed in the app since it was downloaded? | A file downloaded alone ends its top with `_version`, a short code for the copy that the app kept of what it gave. A folder keeps that record in its `.pocketorganizer` folder, and a folder someone brings gets nothing added. Decided by the maintainer |
| What does a link in a text carry when it leads to an entry someone can't see? | Only its words, in the app's answers as well as in files. When the text is saved, the link goes back around its words where those are still there, and deleting the words takes the link with them. Built in step 1. Decided by the maintainer |
| Who adds a note or a send that comes from a file? | Whoever brings the file, whatever the file says, and the preview says so. Decided by the maintainer |
| How do a running field's line and its log go together? | The line shows the newest value. Changing only the line adds a value for today. If only the log changed, the log counts, and a line that disagrees with a changed log is a mistake. Decided by the maintainer |
| Can a file change what was sent? | It can add to it, as Mark sent does, but can't change or take out what is there, because it is a record of what went out. Decided by the maintainer |
| How are times written? | In the place's time, with the zone after it only when it isn't the place's, such as `2026-12-30 19:00 America/New_York`. A time with an offset keeps its moment, in the zone it had if the offset fits it, or else in the place's, and the preview says what it is there. An offset and a zone that disagree are a mistake. This settles what was left from phase 2. Decided by the maintainer |
| Which names are reserved, and how are channels written? | `key`, the short name in the address, is reserved too. Channels are written by their names under `releases`, such as `LinkedIn`. Decided by the maintainer |
| What does Download give for an entry written one file for each language? | The language being read, such as `why-we-moved.fr.md`. Decided by the maintainer |
| What does the "⋯" menu say? | "Download as a file" and "Update from a file…". Decided by the maintainer |
| When is a file written again? | When its entry changed, and also when a file it links to was renamed or moved, and then only that link's address changes. Decided by the maintainer |
| Is front matter in TOML read? | Yes, from step 2, with `smol-toml`. Decided by the maintainer |
| What does step 2 keep of a folder someone brings? | Its folders become a choice field called Folder, which the preview can leave out. A link can lead to a heading in another entry. The rows, items and runs of words of a changed file that didn't change stay exactly as they were. Decided by the maintainer |
| How is the first draft of phase 3 split? | In two. Phase 3 is Markdown collections, up to keeping a folder on the server in step. The local edition, folders for remote servers, the connections and the demo became [phase 4](phase-4.md), and what was phase 4 became phase 5. Decided by the maintainer |

On 25 December 2026, after step 1 was built:

| Question | Decision |
|---|---|
| Where do Download and Update go in the "⋯" menu? | After Duplicate, so See earlier versions stays first. Decided by the maintainer |
| How long can a saved file be taken back? | For 10 minutes, by whoever saved it, the last file for each entry, and only while nothing changed since. A restart forgets it. Decided by the maintainer |
| What does a file with every language hold for a language with nothing written yet? | Its place, empty, so someone can see where to write it. Decided by the maintainer |
| When does the Files setting show? | Only when the place has more than one language. Decided by the maintainer |

On 25 December 2026, for step 2's plan:

| Question | Decision |
|---|---|
| What does an export of everything hold? | The place's settings, which are its time zone, languages and channels, its types with their views and the order of their boards, the entries, and their files with their descriptions. It leaves out members, history, activity, the exact copies of what was sent, install settings that can hold a password, the trash, home screens, calendar links, the place's look, and the values of fields that were removed. The backup is what moves everything. Decided by the maintainer |
| Who wrote a note or a send that is imported? | A note or send that a file adds to an entry already in the place is added by whoever brings the file, whether it is one file or a zip, as step 1 does, so that a file can't put words in someone else's name. One that comes with an entry being brought into the place, such as in an export going into an empty one, keeps its writer's name, shown as "Alex Kim, from a file", and the history names whoever brought it in. This took the place of the answer given that morning, which kept the writer's name in every import. Decided by the maintainer |
| Does an export list the types it left out? | No. It says only that it holds what the person making it can see, so that it never reveals that hidden types exist. The spec said it listed them. Decided by the maintainer |
| What happens to an entry whose file is missing from an export that's brought back? | It is offered for the trash, switched off at first, so that a zip of a few files changes nothing else. Decided by the maintainer |
| Which time zone does an import of everything give a place? | The export's, when the place has no entries yet, and the preview says so. Otherwise the place keeps its own. Decided by the maintainer |
| How large can an import be? | As large as a new setting, `MAX_IMPORT_MB`, allows: 500 MB by default. Decided by the maintainer |

On 25 December 2026, after the rough version of the screens was tried:

| Question | Decision |
|---|---|
| What do the screens say? | "Download as files" and "Bring in files…" in a list's "⋯", "Bring in a folder…" on New type, and "Download everything" and "Bring in everything…" in Settings. Decided by the maintainer |
| Where do they sit? | As those words say, and dropping files, a folder or a zip on a list brings them into its type. Decided by the maintainer |
| In what order does the page of what an import would do show it? | As the rough version has it: what needs a choice first, then new, changed, missing, can't be read, the same, folded, the links, and what stays where it is. Decided by the maintainer |
| What happens to a zip with something wrong in it? | A zip with something unsafe in it is refused whole, with each reason. A file that only can't be read stays out, with its line, and the rest come in. Decided by the maintainer |
| What can someone do with a name the type doesn't have, if they may change entries but not types? | Keep it on those entries, or leave it out, but not add it to the type, and the page says why. Decided by the maintainer |
| What does Ask about the past offer? | Already sent, not planned and not going, once for each channel, with a short line under each saying what it means. Decided by the maintainer |

On 26 December 2026:

| Question | Decision |
|---|---|
| Does a type keep a history of its changes? | Yes, in this phase: one list for the type, shown for each field, with one change put back at a time and Undo, and a change of kind keeping its values with it rather than in a "(before)" field. Asked for by the maintainer, who agreed to how it works, on [its page](phase-3-history.md), on 29 December 2026 |

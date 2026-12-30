# Export and import: how it was built

Step 2 of [phase 3](phase-3.md#2-export-and-import) says what this step is for and when it is done. This page has its plan, what each part built, what it measured, what the reviews found and what was left for later. Search it for what you need: what the app does is in [SPEC.md](../SPEC.md), and how to use it in [the guide](guide.md).

## The plan

Written on 25 December 2026. Whatever the spec and the Decided table don't already settle is marked as a suggestion, and waits for the maintainer. Until they answer, it is built as suggested, with each choice kept in one place, so that another answer is a small change.

The parts, in order:

1. A rough version of the screens, in the maintainer's documents under `rough-version-import`, tried by a tester with only a browser before any screen is built.
2. Zips, read and written by the app's own code, while the rough version is tried.
3. Export of a list or of everything, in the app's own shape.
4. Import of that shape, through a preview, all of it or none of it, with Undo. Then everything goes into an empty place and comes out the same, on both engines.
5. Folders as they are: TOML, suggested types, short names, Folder, languages by folder or by file name, links between files, links to headings, wikilinks and pictures.
6. Writing those files back exactly, down to the rows, items and runs of words that didn't change.
7. The screens, once the rough version is approved, then the journeys, the measurements, the docs and the screenshots.

A focused security review follows parts 2 and 4, because they add archive handling, a storage path and new addresses. The full `/security-review` reads the whole step before it is merged.

## What an export holds

As the spec's layout has it, and only what the person making it can see, as the Decided table says:

- `settings.md`: the place's time zone, its languages in order, and its channels.
- `types/`: each type as the spec's "A type" writes it, with its saved views and the order of its board. Views name fields by their keys.
- `content/`: each entry, as step 1 writes it.
- `files/`: each file that the entries use, with its description, which an entry's file doesn't hold. Where the descriptions go is a suggestion: one `files.md` beside them.
- `.pocketorganizer/export.json`: which file is which entry, and the version of each, so that a file brought back is compared with what was given out, as `_version` does for one file.

It leaves out members, the history of each entry, the activity, the exact copies of what was sent, install settings that can hold a password, the trash, home screens, calendar links, which are keys, the place's look, and the values of fields that were removed, as the Decided table says. The backup is what moves all of it.

## The export, part 3

- Each entry is `content/<type>/<entry>.md`, as step 1 writes it, with every language the person can read. A type with a file for each language gets a folder for each entry instead, such as `content/article/hello/fr.md`, and a language with nothing of its own yet has no file there.
- A link to an entry or a file in the zip is the path to it from the linking file, such as `../author/ada.md`. One to an entry that isn't in it, as from one list to another type, is named as in a file by itself.
- Each file is `files/<id>/<name>`, and `files.md` holds the descriptions and translations of those that have any.
- One list holds its type's file, the entries its view, filters and words find, in its order, and their files. It has no `settings.md`. Someone who may only look can export.
- Every path is made only of keys, codes and file names made safe. A key that isn't safe, which the app never saves, is made into one, and gets a number when it would be the same as another, or is a name Windows keeps for itself, such as `con`. The zip writer refuses any other path.
- A copy of each file is kept for whoever exported it, as for one file downloaded alone, so that a file that comes back is compared with what it was. The zip is sent as it is made, so it is never held whole.
- Because each keeps a copy, `GET /export` and step 1's `GET /entries/:id/file` refuse a download that another website started, as a change from one is refused. The browser says so in `Sec-Fetch-Site`. The app's own pages, a typed address, a bookmark and other programs, which don't send it, are fine.
- Entries are read and written 500 at a time, in the same queries for each 500, and other requests get their turn after each 100, so that an export doesn't hold up everyone else. 10,000 entries in two languages take 5.4 seconds on SQLite and 9.8 on PostgreSQL in the tests, and the longest anyone else waits is 0.2 seconds.
- A type's file names no field that was removed, not in its dates, its lanes, its views, their columns or their order, for anyone. That is stricter than the type's page, which shows them to someone who may change types, and is a suggestion: a removed field has no values in the export, so naming it would only bring back an empty field.

## The import, part 4

For a zip in the app's own shape. Folders as they are come in part 5.

- The preview and the bringing in work it out the same way, in `import-plan.ts` and `import-types.ts`. An entry that is here already is read back as step 1 reads one file, against the copy that was given out. A new one goes through the same reader and the same rules, so there is no second reader.
- Everything comes in in one save, or nothing does: the time zone and the languages, the channels, the new types and their fields, the files, the entries, the trash of those chosen, the views and the order of each board. A file that is refused, such as a picture that isn't what its name says, is removed again with the rest.
- A type the person can see with the zip's key is used as it is, and its file in the zip is not read. A type that isn't here is made from its file. When anything here has its key, hidden types too, it gets a number, as makeType does for one made by hand. Both are suggestions. A link field in its file leads only to types the person can see, so one they can't is as if it weren't there.
- A place with no entries yet takes the zip's time zone, as the Decided table says, when an Owner brings it in. One with no types yet also takes its languages in their order, which is a suggestion. For anyone else a place never counts as empty, since what tells them so could be hidden from them. Any other place keeps its own and adds the languages it lacks, after its own. A time zone that isn't one is a mistake in `settings.md`, on its line, and the place keeps its own. A full export doesn't bring the place's name or its look, so a new place keeps its own.
- A name the type doesn't have can be added to the type, which needs the right to change types, kept on those entries, or left out, once for each type.
- Entries this place gave out that the zip doesn't have are listed as missing, and go to the trash only if they are chosen.
- A link to an entry of the zip that stays out, such as one whose type can't come in, is left out, and the preview says so. A link to an entry that is neither here nor in the zip is refused on its line, as for one file. One from an entry that is here to a new one of the same zip is checked once the new one is there.
- An ID that doesn't look like one is never used. A list in `export.json` with one is set aside, so each file is compared with what is here now, and a file whose `id:` isn't one can't be read, with its line.
- A view that names a field, an option, an entry or a person that isn't here leaves out that condition. One that can't be made at all is named in a notice, and the rest comes in.
- A note or a send in a new entry keeps the name of whoever the file says wrote it, in a new `writer` column of the log and of sends, and shows whoever brought it in as the one who added it. In an entry that is here already, a file still can't speak for others, as in step 1.
- Undo takes all of it back, for whoever brought it in, within 10 minutes, and only while nothing it brought changed since. Nothing that it didn't bring may link to what it added either, in a field, a text or a note, and nothing may have been added to what it made, such as an entry or a view of its type, or a plan or a send on its channel, since Undo would delete those with it. Then it says only that something links to it now, or was added to it, since what that is may be hidden. An import that only changed the place, such as its time zone or its channels, can be undone too, unless someone changed the time zone or the languages since. A link from an entry it changed doesn't count, since Undo puts that entry back as it was. It deletes the entries, views, types and channels it added, puts back the entries it changed and those it trashed, the languages and the time zone, and hides the fields it added to types that were here. Hiding rather than deleting them is a suggestion, so that nothing else written in them meanwhile is lost. Like Undo of one file, it is kept in memory, so a restart forgets it.
- Someone who may only look can't send a zip, and only whoever sent one can see its preview, bring it in, or let it go.
- Two bugs of step 1 were found and fixed on the way: a second field that keeps a running log was compared with the entry as it was before the first changed, and a new field of the entry's own that keeps a log got its first item twice. Log items brought in at one moment now keep their order.
- The focused security review of parts 3 and 4 found nothing high or medium, and five bugs, each now fixed with a test that fails without the fix: an ID that wasn't one could be given to a new entry, Undo removed links that others had made since, a time zone that isn't one was saved, the ID a new entry got showed whether that ID was in use, and a link field in a type's file could tell a hidden type from a missing one. Testing those found two more in the preview: a file whose `id:` was wrong showed no mistake until it was brought in, and an entry that is here, changed to link to a new one of the same zip, was refused.

- An entry that was sent to a channel, or is planned for one, comes in with it, also when the same zip brings that channel.

**Speed and limits after part 4,** measured on SQLite:

- A preview takes the same 14 queries for 40 new entries as for 10, and an export brought back unchanged takes 11, with no file read again.
- Bringing in takes about 60 queries and about 3 milliseconds for each simple entry, because each goes through the same save as one file. For 10,000 entries that is about 30 seconds in one save, which on SQLite holds up everyone else. Part 5 brings new entries in 500 at a time instead: see below.
- The preview reads new entries with the same reader but checks less than the save does. A mistake found only while bringing in refuses all of it, and names the file and line.
- One list brought into another place refuses each link to an entry that isn't in the zip. Everything brought into an empty place keeps all of them.

## Folders as they are, part 5

Built with the real folders in `test/folders/samples` and this project's `docs` as the main tests, in `test/server/import-folders.test.ts` and `import-folder-rules.test.ts`:

- A folder that isn't in the app's shape gets one suggested type, named after the folder, with a field for each name at the top of its files, its text, and Folder when it has folders inside. Each kind is guessed from the values: a list of `[[wikilinks]]` is a link, a list that is sometimes one word is tags, an empty value counts for nothing, and a value that differs between languages is never a choice.
- Each entry is named by `title` or `name` at the top, or else by its first heading, or else by its file's name. In a folder with `[[wikilinks]]` the file's name comes before the heading, since notes apps name each note by its file and link to it by that name. A name with spaces, or one that is only a number, is kept as it is written.
- A page bundle, a folder whose `index.md` or `_index.md` is the page, is one entry, and its folder isn't a Folder. When everything is inside such a folder, as in `docs/home/index.md`, the type is named after the folder around it, so "Docs" rather than "Home".
- The preview can change the suggested type before it is made: its name, plural and privacy, the name and kind of each field, leaving a field or a folder inside out, and whether names come from the first heading or the file. A name that is left out stays in the files as it is, and isn't asked about. A change that makes no sense is refused, each with why, such as leaving out the field that names each entry.
- A picture is matched by what it holds with one here that the person can open, so the same folder brought again brings none of its pictures again.
- Files, a folder or a zip dropped on a list come into its type, through `POST /imports?into=`. Only someone who may change that type's entries can, and for anyone else it isn't found, with nothing kept. A folder brought before keeps the shape it had then. A zip in the app's own shape with more than one type brings only that type's entries, and says "This list holds goats only." for the others.
- Each folder's shape, and the copy of each of its files, are kept in a collection, which Undo takes back with the rest.
- The focused security review of part 5 found nothing high or medium, and five small things, each now fixed, with a test that fails without the fix where there is a rule to break. The preview refused a link field that names an entry by its ID, which bringing it in takes. The preview missed a file field naming a file that is hidden or isn't there, which then refused all of it: now it is a mistake on its line, with the same words both ways. Undo didn't look again at what its person may do: now it is refused, naming nothing, once they may no longer change a type it touched, or types, or settings, as it needs. A link to a heading kept the heading decoded, so `%29` or `%0A` could end the link or the line: it now keeps it as it was written. And taking a collection away now names the place, as every other query does.

## Many new entries at once

Since part 5, new entries come in 500 at a time. Each file goes through the same reader as one file dropped on an entry, is compared with a blank entry kept in memory, and is checked by the same rules as a change on the page, with what the checks look up asked for once for the whole batch. Then each batch is written in the same queries, however many entries it has: on SQLite, 60 queries bring in 100 or 500 new notes, 82 bring in 600 or 1,000, and Undo takes 32 and 46. 1,000 short notes come in in 0.8 seconds, and 5,000 in 3.6, about 0.7 milliseconds each, where each took 3 before. `test/server/import-many.test.ts` counts them, and checks that what a batch writes is what one save writes: the words that search finds, links both ways, the files used, the first point in each entry's story, and each language's text. An entry with a log, sends or where it goes, or a mistake to show, still comes in by itself, through step 1's rules, which say what the mistake is. A new entry now has one point in its story, as one made on the page has. Before, a stage set by its file added a second.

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

## Folders written back, part 6

Built in `src/server/markdown/folder-out.ts`, `folder-top.ts` and `src/server/actions/collection-out.ts`, with the real folders and `docs` as the tests, in `test/server/folder-back.test.ts` and `folder-again.test.ts`:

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

## Many notes, sends and copies at once, part 7

**Notes of new entries** come in many at a time since part 7. Until then an entry with notes came in by itself, since the batch took only values, and the log's own save checks each note with queries of its own, adds the notes, and writes the entry again to show the newest value of each field that keeps a log. Now each note goes through the same checks, with what they look up asked once for the batch: a note can't be later than now, its text can link only to entries and files the person can see, and a value has to suit its field. An entry with a note they refuse comes in by itself, which says what is wrong with it. The newest value of each field that keeps a log is worked out before the entry is written, by time and then by the order the file gives them, as the log shows them, and every note of the batch is added at once, after all the new entries, since a note can link to one that comes later. A value that keeps a log, given at the top of a file without a note, no longer keeps an entry out of the batch either. 10 entries with notes come in in the same queries as 40, and `test/server/import-many.test.ts` checks that what the batch writes is what the log's own save writes: each note with its values, the newest value shown, the words search finds, the links from notes, the files they show and the activity. An entry with sends or where it goes, or whose file in another language translates its notes, still comes in by itself.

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
- Exporting 10,000 entries in two languages took 10.1 seconds on PostgreSQL in the test before part 7, 10.8 after and 10.3 since the security review, just over the aim of 10. The test runs it in PGlite, which is slower than a PostgreSQL server, and GitHub only warns about it. SQLite takes 5.6.

**Left for later from part 6:**

- Batching the notes of new entries, in part 7.
- An address to write a collection back, and writing its pictures beside it, in step 4. It has to check that the person can see the type and that the collection belongs to it, before anything else. `folderOut` refuses both too, as a second guard.
- A Folder renamed here doesn't move the files already in it, since their entries still hold the same option. Only an entry moved to another Folder moves.
- A link to an entry outside the collection could be written as the app's address for it.

## Zips

Zips are read and written by the app's own code, on Node's `zlib`, and zipped in the browser with `CompressionStream`, so no package is added. A suggestion, which part 2 builds while the maintainer decides. The package it would otherwise be is `yauzl` 3.4: MIT, 110 KB and one more package, for reading only. A zip is read as if anyone could have made it:

- Nothing in it is unpacked to disk. A path only becomes a name, a short name or a Folder, and a picture becomes an upload under an ID of its own.
- A path that is absolute, or has `..`, a backslash or a control character, is refused.
- A link, which a zip can hold as a file, is refused.
- A file is refused when it unpacks to more than the zip says, or overlaps another. The limits are 1 MB for a Markdown file, `MAX_UPLOAD_MB` for any other, and in all ten times the zip's size, or 100 MB if that is more. The sample folders and `docs` unpack to one to three times their zips, so four times, as first planned, was too close. So 100 MB counts for a zip under 10 MB, where a small zip of very repetitive text can unpack to much more than ten times its size and is harmless once what its files' tops hold is limited too, and ten times its size counts for a larger one, so that the time and the space it takes stay in proportion to what was sent. A file packed into more than it unpacks to, by more than a hundredth and 1 KB, is refused too, since no tool packs a file that way.
- A zip with more than 50,000 files, or more than 20 folders deep, is refused, and so is one whose files' tops hold more than 500,000 names and values together when it isn't the app's own. A zip inside a zip is listed, not opened.
- Two names that are the same after Unicode normalization and ignoring capitals are refused, and so are a file and a folder with one name.
- An encrypted file is refused, with why, and so is one packed in a way other than deflate, such as bzip2. Zips over 4 GB, sizes written after a file, and names in encodings older than UTF-8 are read: a name that doesn't say it is UTF-8 is read as UTF-8 when it can be, as a Mac writes it, and otherwise as CP437, as Windows Explorer writes it in the United States. What a Mac adds in `__MACOSX` is left out. `test/folders/zips` holds zips made by Finder, Info-ZIP, 7-Zip, bsdtar and `git archive`, and says why Windows Explorer's is built by the test instead.

**From the browser,** files, a folder or a zip go to the server in one request, as a zip: the browser zips files and folders itself, keeping their paths. The server streams it into the data folder under a random name, counting the bytes as they arrive, not as the request says, up to a new setting, `MAX_IMPORT_MB`, 500 by default, as the Decided table says. It is removed an hour later, once it is brought in, and when the app starts. Each person can have three waiting, and a fourth removes the oldest, so that nobody can fill the disk. Only someone who may change some type's entries, or change types, can send one, so that someone who may only look holds none. Reading pauses every 200 files so that the app stays quick for everyone else, one import is read at a time in each place, and reading stops after two minutes.

## The addresses

Each with who may use it:

- `GET /export`: anyone who is signed in. It gives everything they can see, or one list as they see it, by its view, filters and language.
- `POST /imports`: anyone who may change some type's entries, or change types, with a zip. It gives the preview, and keeps the zip for whoever sent it. What the preview offers then depends on what they may do: bringing entries into a type needs the right to change that type's entries, making a new type or adding a language or a channel needs the right to change types, as it does anywhere else, and taking the zip's time zone needs the right to change settings. What they may not do is said, and nothing they can't see is named.
- `GET /imports/:id/cards`: only whoever sent the zip. The cards of the preview, 50 at a time.
- `POST /imports/:id/choices`: only whoever sent the zip. The preview again, after changing the suggested type, the names a type doesn't have, the past, the clashes, or what goes to the trash.
- `POST /imports/:id`: only whoever sent the zip, with the marker of the preview they saw. It brings in all of it, or none of it if anything changed since.
- `POST /imports/:id/undo`: only whoever brought it in, within 10 minutes, and only while nothing changed since, as for one file.
- `DELETE /imports/:id`: only whoever sent the zip. It lets go of it without bringing it in.

## The screens

As the rough version shows them, which the maintainer approved on 25 December 2026, as the Decided table says:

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

## The journeys

Tried on 29 December 2026 by two AI assistants with only a browser and the goals, each on an install of its own, wide and on a phone, in light and dark. All twelve goals were reached. The goals were:

1. Take a list out, change it outside the app while someone changes it in the app, and bring it back. Then take it all back.
2. One entry's file, brought back from the list rather than from its page.
3. What someone who may only look can do with files.
4. A zip with something unsafe in it, and what to do next.
5. Everything into a new, empty place.
6. This project's `docs` as a new type, without one of its folders. A folder of notes. A site in four languages, of which only one is wanted.
7. An old blog's posts into a type that sends, first as someone who may send, then as someone who may not.
8. Take back what came in last, also after a reload.

What they found, now fixed:

- **Two quick changes on the preview left old numbers,** such as typing in a name's box and then pressing Leave out. The second was refused while the first was worked out, and the button could still be pressed. Changes made meanwhile are now asked about together, and the button waits until what is shown is what was chosen.
- **Undo was promised for 10 minutes and went with its notice,** after 8 seconds or a reload. The list's "⋯" menu has it now, and Settings beside "Bring in everything…". The browser's tab remembers it, only for whoever brought it in.
- **The browser's Back led to a preview that was over,** with a reason that wasn't the real one. The preview is no longer in the browser's history.
- **A value that a file replaced was lost** when the same person had changed the entry within 30 minutes, though the page said it stays in the earlier versions. A file that replaces something now always starts a version of its own.
- **Notes from a file showed whoever brought them in.** They say "Alex Kim, from a file" now, and so do sends and the newest value of a running field.
- **A send from years ago read as if someone had pressed Mark sent then.** The story now says who recorded it and on which day, and gives no time when only the day was known.
- **A changed card that only gained a name of its own** showed no change. It lists each with its value.
- **"Not in it: people"** read as a type called People. It says "members".
- **Someone without Settings found no way to take everything out.** It is on their account page.
- **An empty place didn't say that everything can be brought in.** Add a type offers it until there is a type, and the notice after says how many types were made.
- **Smaller:** a folder field that named three of seven folders as if that were all, a value's box that touched the name's box below it, and 104 presses of Tab from the names to the button, which Ctrl or Cmd and Enter now press from anywhere.

What still gets in the way:

- **A new type with many fields is a long page.** Everything on it can be left as it is, and the button is always in sight.
- **A name the type doesn't have can't go into a field it has,** such as `categories` into Category. It can be added, kept on the entry or left out, and the value typed over afterwards. Matching names by hand is an idea for later.
- **A link to a heading of the same file,** such as `[Problems](#problems)`, shows as plain words, since a text has no headings to jump to. The file keeps it. So does a link to a file that wasn't brought in.
- **A note named by its file whose first heading is the same name** shows it twice. The heading stays, because it is what the file says.
- **Someone who may not send isn't asked where posts were sent before,** and nothing says so. Their posts come in as Not planned.
- **"Not going" and "Not planned"** made one of them hesitate, though each says below what it means.

**Ease of use,** measured the same day:

| | Takes |
|---|---|
| Taking a list out as files | 2 clicks: "⋯" and Download as files |
| Bringing files back into it | One drop and one click. Or 4 clicks and a file choice: "⋯", Bring in files…, Choose files or a zip, and the button |
| A folder as a new type, as suggested | 4 clicks and a folder choice: Add a type, Bring in a folder…, Choose a folder, and Make |
| Taking it back | One click on Undo. Later, 2: "⋯" and Undo bringing in |
| Everything out | 2 clicks: Settings and Download everything |
| Everything into an empty place | 4 clicks and a file choice: Add a type, Bring in everything…, Choose a zip, and the button |

## The full security review

It read the whole step on 29 December 2026, and found four things to fix and several slow inputs. Each is fixed, with a test that fails without the fix, in `test/server/import-unseen.test.ts` and `import-large.test.ts`.

- **A clash could show that a hidden entry is linked.** Which entries a file's links led to when it was given out was kept as whoever took it out saw it. Someone who sees less could then be shown a clash about a link they can't see. What was kept is now read as the person asking may see it.
- **An empty place told people about hidden types.** Whether the place takes the zip's time zone, languages and IDs depended on there being nothing in it, so someone who sees nothing could learn whether there is something. It now depends on that only for an Owner, who sees everything.
- **The IDs of new entries and files differed with what was hidden.** Each is now made from the IDs in the zip and of the type it goes into, so it is the same whatever else is here.
- **Someone whose access was taken away while their zip was read** could still have it brought in. What they may do is looked at again when everything is ready to be saved, and when it is undone.

**Slow inputs,** made to keep the server busy:

| What was in the zip | Before | Now |
|---|---|---|
| Notes that all link to each other by name | 4,000 took 3.8 seconds and 1.5 GB | 14,000 take 0.6 seconds and 135 MB |
| 10,000 names at the top, in TOML | 25 seconds | 0.1 |
| 20,000 names at the top, in YAML | 15.6 seconds | 0.4 |
| 5,000 files called `x1.en.md`, `x2.en.md` and so on | 8.1 seconds | 0.2 |
| Files that all have one name, in folders | 5,000 took 14 seconds | 15,000 take 0.7 |
| 100 notes with 6,000 links each | 21 seconds | 1.1 |
| 500 files with 30 names of their own each | 5.2 seconds | 0.3 |

**A second look,** the same day and by someone new to the code, read the fixes and what else had changed. The four above held. It found seven more, each fixed with a test that fails without the fix, in `import-undo.test.ts`, `import-large.test.ts`, `import-names.test.ts` and `story.test.ts`:

- **Undo could delete what someone had just written.** What everything looked like after an import was read once it was saved, so a change made in between counted as part of it. Both now happen in one save.
- **Undo took back languages and channels that others used by then.** It is now refused once a type is written first in such a language, or goes to such a channel, or someone changed the channel.
- **Tiny files could stop the server for minutes,** such as a heading with a long gap in it, code that starts again and again, or what is nearly an email address. Each is now read once from start to end.
- **A file could have any number of mistakes,** each of which was kept and sent. The first 20 are named and the rest counted, and a file can have up to 1,000 names at its top.
- **Thousands of notes in one file held everyone up** while they were checked. Others now get a turn between them.
- **An entry said that a hidden link was recorded in it:** when, and by whom. That now needs the right to see what it leads to, and a file that takes out a field that keeps its values gets the same answer whether or not it has any.
- **A channel named like another one's ID** could be taken for it in the preview.

While fixing those, a 9 KB zip was found to take 1.9 GB of memory. The tops of a folder's files can now hold up to 500,000 names and values together, which is 50 in each of 10,000 files, and a zip with more is refused. A type is asked about the 1,000 names that the most entries have, and the preview says how many others are left out.

**A third look,** again by someone new to the code, read those fixes and the parts of the app they lean on. Some of what it found is older than this step. These are fixed, each with a test that fails without the fix, in the same files and `test/shared/fields.test.ts`. Only the memory that changed files take was measured instead:

- **Search and lists told of hidden links.** Search found and quoted a note kept with a link that someone can't see, and a list could be narrowed or sorted by it. Both now treat such a value as if it weren't there.
- **A short text could stop the server for minutes** while its words were found for search, by repeating what starts bold or a link. A long text is now read in pieces, and one made of little but such marks is kept as it is written.
- **Undo removed what others had added** to a view, a Folder or a field that the import made. It is now refused once someone changed one of these, brought more into it, or filled in the field.
- **A long log took minutes to compare** with another long log. 3,000 notes against 3,000 took 14 seconds, and now take less than one.
- **A small zip could get a very large answer, or fill the memory.** Notices are named like mistakes, the first 20 and then how many more. Long cards come fewer at a time. A file's top can have up to 100,000 values and lines, and what was read from each file is let go of once it is compared.

**How long others wait** depends on the largest file, since each is read in one go: a hundredth of a second for ordinary notes, half a second for one file with 30,000 notes in its log, and just over a second for the slowest 1 MB that could be made.

Bugs found on the way, each fixed with a test: an entry that is here and gained a file from the same zip showed as one that can't be read; `about.md` beside `about.fr.md` was taken as French; two long names could get one key; a choice about a file that stays out was refused; and a folder without Markdown, or with two files for one language of an entry, gave an error with no reason. An import could also make a type with more than 100 fields or a choice with more than 300 options, which its own page then refused to save. Now the names that the fewest files use are left out of a suggested type, the preview says how many, and any can be brought back in place of another. A Folder with more than 300 folders is words instead, so changing it leaves the file where it is.

**Left for later from it:**

- Bringing in many notes holds up everyone else, since all of it is one save: about a second for 8,000 notes on SQLite, and longer for more. It was 3.3 seconds until the third look, because today's date was worked out from scratch for every note.
- Someone who sees less than the person who took the files out may be asked about a clash that isn't one, about a link they can't see being gone.

## What is measured

For each folder in `test/folders/samples` and for this project's `docs`: how many files are read as entries, how many suggested fields the folder's own tool would agree with, how many files come back exactly the same when nothing changed, and after one line is changed, how many characters change outside it. The aim is every file the same, and no character. `large-kubernetes` holds no files, only where to find them, so it is run by hand.

**Speed:** the speed test exports 10,000 entries in two languages, previews 100 changes to them, and brings all of them into an empty place, counting queries for each batch of 500, which must be the same for 1,000 entries as for 10,000. The aims are under 10 seconds to export or preview and 30 to bring in, and it says the longest the app paused.

## Why a package reads TOML

Front matter in TOML, between `+++` lines, is read as well as YAML, with the `smol-toml` package, version 1.9.1: BSD-3-Clause license, no other package, and only on the server. It is needed because Hugo and Zola sites write their tops in TOML, as the `frontmatter-hugo` sample does, and a reader of our own would be several hundred more lines to keep right, with TOML's dates and tables. It is 140 KB unpacked with its README, of which the server loads 57 KB. Only `src/server/markdown/toml.ts` uses it, so writing our own reader, or leaving TOML out, changes that one file.

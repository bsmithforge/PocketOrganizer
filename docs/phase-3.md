# Phase 3 plan: collections and connections

**Starts after phase 2.** Phase 1 keeps track of anything. Phase 2 adds languages, sending, dates, the entry page, cards, fewer steps and boards. Phase 3 lets people work with what they keep as Markdown files, and connects PocketOrganizer to other tools, while the database stays the source of truth.

This is a first draft. The maintainer set its direction on 22 December 2026: at the end, someone should feel they are managing their collection of Markdown things, whether posts, songs or goats. So that feeling is worked out in the app first, and then kept in step with a folder on a server or on someone's own computer, including when the desktop app is connected to a remote server.

## The goal

Someone can see a collection of their entries as a tidy folder of Markdown files, one per entry, give it to a person or an AI agent, and bring the changes back safely. Later the same collection stays in step with a folder by itself, either beside the server or on the computer running the desktop app. Someone who doesn't want to host anything can run PocketOrganizer on their own computer, while someone who does host it can use the same desktop app as a remote client.

The other half of the phase connects PocketOrganizer to the tools that already handle calendars, websites and automation. PocketOrganizer keeps the entries, the permissions, the history and the record, and the other tools do what they are good at.

## Included

- One entry as one Markdown file, out and back in, from its own page
- Export and import of a view or of everything, with a preview of what will change
- Collections: a type or a view shown and managed as its folder of files, with the changes brought back through a preview
- A guide for AI agents to a collection's types, fields, choices and file format
- Keeping a collection in step with a chosen folder on the server or through the desktop app, while the app runs
- Calendar links and calendar files
- API tokens, the generated reference and a command line
- Channels that websites can read, and public copies of sends
- Webhooks, signed, retried, with a record of each delivery
- Suggested types for files that match no type
- A local Electron edition, for one person on their own computer, with no hosting or separate browser
- A desktop client that can keep a chosen local folder in step with a remote server
- A hosted demo in an explicit demo mode, with ordinary Markdown files as seed data and short-lived workspaces

## Not yet

| Left out | Why |
|---|---|
| Google Drive and other cloud folders | Phase 4 starts with Google Drive, after keeping a local folder in step has proved itself. It uses the same rules, while other providers come later |
| The files deciding, rather than the database | It would change permissions, history, saving while offline and how clashes are handled. The database stays the source of truth |
| Keeping a folder in step while the app isn't running | Changes made meanwhile are found when it starts again |
| Editing together live | Version markers and visible clashes keep things safe enough here |
| An AI service built in | Agents use the folder, the API, or later a server for AI tools. PocketOrganizer sends nothing to an AI service |

## Keeping it light and safe

1. **One way to change content.** A change from a file goes through the same actions as one made in the app or the API, so checks, permissions, history and activity can't drift apart.
2. **One set of rules for files.** Bringing files back by hand and keeping a folder in step use the same preview, the same clashes and the same rules. Where the files come from doesn't change the rules.
3. **Only chosen folders.** PocketOrganizer reads only a folder someone chose. It never searches a computer by itself. In remote mode, the desktop app sends only that folder's changes to the configured server.
4. **Private until shared.** A collection holds only what its owner can see. Hidden and missing get the same answer.
5. **Nothing lost quietly.** A clash, a file it can't read, or a missing file is reported. It is never quietly overwritten, dropped or deleted.
6. **The folder stays plain.** Files hold fields and Markdown. What PocketOrganizer needs to keep them in step stays in the database, or in its own small folder beside them.
7. **The desktop app is the same app.** Local mode runs the same server, actions, database code and screens. Remote mode uses the hosted server's screens and actions, and adds only the small client that watches the chosen local folder.
8. **Measured before it grows.** A collection of 10,000 entries is read and caught up in batches, never one query per file.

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

- Each file has the entry's permanent `id` at its top. The file's name is only for reading, and can be changed without making a second entry.
- A collection of several types names the type in each file. One of a single type may name it too, so that a file still makes sense on its own.
- A type in several languages is written either as one file for each language or as one file with every language, as the type says. A collection can also show one language alone.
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

### 1. One entry as a file

The file format of section 10 of the spec, for one entry, out and back in: Download as a file from the "⋯" menu, and dropping the file on its page. Links, files, languages, running fields and extra fields come back as they were. A type with Languages gets its setting for one file for each language or one file with every language, and this step works out how one file holds several languages, as a rough version tried before it is built.

**Done when** an entry with every kind of field goes out and comes back unchanged, on both engines, and a file with mistakes is refused with each one named.

### 2. Export and import

A view or everything goes out as a zip of files. An import shows the cards of what it will add or change before anything happens, and names what it can't read. Suggested types are offered for files that match none.

**Done when** a whole install's content goes into an empty one and comes out the same, after a preview, and unknown names, clashes and hidden content are each handled out loud.

### 3. Collections in the app

A collection screen shows a type or a view as its files, says how many there are and when they were last brought back, and offers the folder as a zip and the guide for AI agents. Changes come back by dropping the folder or its zip, through the preview. This is where someone first feels they are managing their collection of Markdown things, so its journeys are tried before anything keeps in step by itself.

**Done when** someone can make a collection from a view, give its folder to an AI agent with the guide, and bring the agent's changes back with their history, resolving a clash without losing either side. Its journeys pass.

### 4. Keeping a folder in step

The same collection, kept in step with a folder that whoever runs the server chose, such as one mounted into the container. This builds the common reading, writing, matching and clash rules that every folder connection uses. It is watched while the app runs, and read again when it starts, because watching can miss a change.

**Done when** changing an entry changes its file, changing its file changes the entry, changes on both sides make a clash, and a stop halfway goes on without losing or repeating anything.

### 5. Connections

Calendar links and files, API tokens with the reference and a command line, channels that websites can read, and webhooks. Each uses the same permissions, and leaves a record of who made or used it. A website only ever sees the shared copy of a send, never a draft, a note or something on hold.

**Done when** every address from outside has its `about()`, its answer, its reach test, a security review and its place in the generated reference.

### 6. The local edition

PocketOrganizer's local edition is an Electron application. It opens its own window and does not require a separate browser or a hosted server. The application inside uses the same server, actions, database layer, screens and permissions as a hosted install.

On first launch it creates a local Owner automatically. The local edition has no sign-in screen, password or invitation flow, but every request still resolves to that local Owner and goes through the normal actions and permission checks.

The app-data folder contains the database, uploads, logs and local secrets. A collection folder is separate and is chosen by the person when they connect a collection. Only the chosen folder is read, and only while the app is running.

The local server listens only on the loopback interface and uses an install-scoped secret between Electron and the server. The renderer cannot load remote pages or use Node APIs directly.

**Done when** a fresh install creates its own app-data folder, opens without a browser, starts and stops safely, cannot be reached from another computer, connects to a chosen collection folder, updates after backing up and migrating the database, and gives the same answers as a hosted install.

### 7. Local folders for remote servers

The same Electron build can connect to a hosted or self-hosted PocketOrganizer server. Setup asks whether to keep data on this computer or connect to a server. Remote mode uses the server's normal screens, sign-in and permissions, and does not start a local database or local PocketOrganizer server.

In remote mode, someone can connect a collection to a chosen folder on their own computer. The desktop app watches that folder and talks to only the configured server. File changes go through the same import, permission, history, activity and clash rules as changes made on the server. The server remains the source of truth, and the folder is a copy kept in step with it.

The remote mode never gives the server an arbitrary path on the computer, and the folder never contains a password or session key. A stopped app catches up when it starts again. A folder connected to one server cannot silently be applied to another one.

**Done when** someone can connect the desktop app to a remote server, choose a local folder for a collection, see changes travel both ways, resolve a clash without losing either side, work through a stopped connection, and prove that the server cannot read outside the chosen folder or reach a different server origin.

### 8. Hosted demo and finish

A public demo runs the real PocketOrganizer application in an explicit demo mode. It opens directly to the home screen with no sign-in or setup wizard.

The sample data starts as ordinary Markdown fixtures in the repository. When a visitor arrives, those files are imported through the same importer used by a real install into a short-lived private workspace. The visitor can use the normal screens, edit entries and try the phase journeys.

Each browser gets its own temporary Owner and workspace. The workspace is deleted after a period of inactivity, when the demo restarts, or when the visitor resets it. Nothing written in the demo is treated as durable data.

Demo mode has no credentials, secrets, email, external connections, tokens, webhooks or persistent folder mounts. Disabled actions are refused by the server as well as hidden from the interface. A clear notice says that the workspace is temporary.

**Done when** someone can open the hosted demo without an account, understand that changes are temporary, try the complete journeys on a wide screen and phone, and see the same entry, list, collection and import as a normal install.

## Tests

- **The file format:** going out and back in, YAML 1.2 values, reserved names, links, files, languages and Markdown kept as it was.
- **Safety:** nothing outside the chosen folder, including through links in the file system, no keys in the files, and no hidden entry in a collection.
- **Changes from files:** added, changed, renamed, moved, missing, a clash, and a stop halfway.
- **Speed:** reading and catching up 10,000 entries in batches, never one query per file.
- **The local edition:** starting, stopping, a fresh app-data folder, a separate chosen collection folder, updating, and being reachable only from that computer.
- **Remote folder sync:** an Electron client connects to one configured server, keeps a chosen local folder in step, catches up after a stop, handles clashes, and cannot expose another local path or server origin.
- **The hosted demo:** nobody signs in, each browser has a private short-lived workspace, import and collections work as usual, and server-side refusal of disabled capabilities.
- **The API:** every new address has strict shapes, steady errors, permissions and its place in the reference.
- **Journeys:** make a collection, have an agent change it, bring it back, resolve a clash, and open the same entry from each place.

## Final check

Phase 3 is finished when someone can:

1. Make a collection from a saved view and see one tidy Markdown file for each entry.
2. Give the folder to an AI agent, have it add and change entries, and see the changes in PocketOrganizer with their history.
3. Resolve a clash without losing either side.
4. Keep the collection in step with a folder, and see a change on either side reach the other.
5. Make a calendar link, an API token, a webhook and a channel a website can read, each with the right permissions.
6. Export and import, after seeing exactly what will change.
7. Run PocketOrganizer in its own window on their computer with no hosting, and connect a chosen folder.
8. Connect the same desktop app to a remote server, and keep a chosen local folder in step with a collection there.
9. Open the hosted demo without an account, try its journeys, and understand what is kept and what is wiped.

Someone who hasn't seen the app does these from goals alone. What gets in the way is fixed, or written down with why it stays.

## Left from phase 2

- **A time written with an offset,** such as `2026-12-30T19:00:00+01:00`, keeps its moment when it is sent or brought back as text, but gets the place's time zone, because an offset alone doesn't say which zone it was. A file has to keep the zone it names, such as `2026-12-30 19:00 Europe/Paris`, which is how a date and time is written out, and an offset that doesn't fit the place's zone at that moment has to be said in the preview rather than quietly changed. Found on 23 December 2026, while making a date and time able to be a day alone. It belongs to step 1.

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
| How is the local edition packaged? | Electron, opening the same app in its own window rather than a separate browser |
| How does the local edition sign in? | It creates one local Owner on first launch and skips signing in, while keeping the normal person and permission checks |
| How does the hosted demo work? | An explicit demo mode gives each browser a temporary Owner and a private short-lived workspace seeded through the normal Markdown importer |

On 24 December 2026:

| Question | Decision |
|---|---|
| Can a desktop app sync a local folder with a remote server? | Yes. The Electron app can run in remote mode, where it signs in to one configured server and keeps a chosen local collection folder in step through the same import, permission, history, activity and clash rules. The server remains the source of truth, and the folder holds no credentials |
| What is supported for cloud folders? | The rules for keeping a folder in step are the same for any cloud service. Google Drive starts in phase 4 after local folder sync has proved itself, and other services come later |
| When does Google Drive arrive? | Phase 4 starts with a direct Google Drive folder connection, once keeping a local folder in step has proved itself |

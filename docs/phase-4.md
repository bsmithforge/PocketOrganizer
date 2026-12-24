# Phase 4 plan: connections and running anywhere

**Starts after phase 3.** Phase 3 lets people work with what they keep as Markdown files. Phase 4 runs PocketOrganizer on someone's own computer, keeps a folder there in step with a server, and connects PocketOrganizer to the tools that already handle calendars, websites and automation. It ends with a demo that anyone can open.

This is a first draft, split from [phase 3](phase-3.md) by the maintainer on 24 December 2026. A folder here follows phase 3's rules: [The collection](phase-3.md#the-collection) and [How changes come back](phase-3.md#how-changes-come-back).

## The goal

Someone who doesn't want to host anything can run PocketOrganizer on their own computer, in its own window. Someone who does host it can use the same desktop app to keep a folder on their computer in step with a collection on the server.

PocketOrganizer also connects to the tools that already handle calendars, websites and automation. It keeps the entries, the permissions, the history and the record, and the other tools do what they are good at. Last, a demo lets anyone try it without installing anything.

## Included

- A local Electron edition, for one person on their own computer, with no hosting or separate browser
- A desktop client that keeps a chosen local folder in step with a remote server
- Calendar links and calendar files
- API tokens, the generated reference and a command line
- Channels that websites can read, and public copies of sends
- Webhooks, signed, retried, with a record of each delivery
- A hosted demo in an explicit demo mode, with ordinary Markdown files as seed data and short-lived workspaces

## Not yet

| Left out | Why |
|---|---|
| Google Drive and other cloud folders | Phase 5 starts with Google Drive, after keeping a local folder in step has proved itself. It uses the same rules, and other services come later |
| An AI service built in | Agents use the folder, the API, or later a server for AI tools. PocketOrganizer sends nothing to an AI service |

## Keeping it light and safe

1. **The desktop app is the same app.** Local mode runs the same server, actions, database code and screens. Remote mode uses the hosted server's screens and actions, and adds only the small client that watches the chosen local folder.
2. **Only chosen folders.** PocketOrganizer reads only a folder someone chose. It never searches a computer by itself. In remote mode, the desktop app sends only that folder's changes to the configured server.
3. **The same rules for files.** A folder on someone's computer uses phase 3's preview, clashes and rules, whichever server it is kept in step with.
4. **Nothing reached from outside without a record.** A calendar link, a token, a webhook and a channel a website reads each have no more than the permissions of the person who made them, and leave a record of who made or used them.

## Build order

### 1. The local edition

PocketOrganizer's local edition is an Electron application. It opens its own window and does not require a separate browser or a hosted server. The application inside uses the same server, actions, database layer, screens and permissions as a hosted install.

On first launch it creates a local Owner automatically. The local edition has no sign-in screen, password or invitation flow, but every request still resolves to that local Owner and goes through the normal actions and permission checks.

The app-data folder contains the database, uploads, logs and local secrets. A collection folder is separate and is chosen by the person when they connect a collection. Only the chosen folder is read, and only while the app is running.

The local server listens only on the loopback interface and uses an install-scoped secret between Electron and the server. The renderer cannot load remote pages or use Node APIs directly.

**Done when** a fresh install creates its own app-data folder, opens without a browser, starts and stops safely, cannot be reached from another computer, connects to a chosen collection folder, updates after backing up and migrating the database, and gives the same answers as a hosted install.

### 2. Local folders for remote servers

The same Electron build can connect to a hosted or self-hosted PocketOrganizer server. Setup asks whether to keep data on this computer or connect to a server. Remote mode uses the server's normal screens, sign-in and permissions, and does not start a local database or local PocketOrganizer server.

In remote mode, someone can connect a collection to a chosen folder on their own computer. The desktop app watches that folder and talks to only the configured server. File changes go through the same import, permission, history, activity and clash rules as changes made on the server. The server remains the source of truth, and the folder is a copy kept in step with it.

The remote mode never gives the server an arbitrary path on the computer, and the folder never contains a password or session key. A stopped app catches up when it starts again. A folder connected to one server cannot silently be applied to another one.

**Done when** someone can connect the desktop app to a remote server, choose a local folder for a collection, see changes travel both ways, resolve a clash without losing either side, work through a stopped connection, and prove that the server cannot read outside the chosen folder or reach a different server origin.

### 3. Connections

Calendar links and files, API tokens with the reference and a command line, channels that websites can read, and webhooks. Each uses the same permissions, and leaves a record of who made or used it. A website only ever sees the shared copy of a send, never a draft, a note or something on hold.

**Done when** every address from outside has its `about()`, its answer, its reach test, a security review and its place in the generated reference.

### 4. Hosted demo and finish

A public demo runs the real PocketOrganizer application in an explicit demo mode. It opens directly to the home screen with no sign-in or setup wizard.

The sample data starts as ordinary Markdown fixtures in the repository. When a visitor arrives, those files are imported through the same importer used by a real install into a short-lived private workspace. The visitor can use the normal screens, edit entries and try the phase journeys.

Each browser gets its own temporary Owner and workspace. The workspace is deleted after a period of inactivity, when the demo restarts, or when the visitor resets it. Nothing written in the demo is treated as durable data.

Demo mode has no credentials, secrets, email, external connections, tokens, webhooks or persistent folder mounts. Disabled actions are refused by the server as well as hidden from the interface. A clear notice says that the workspace is temporary.

**Done when** someone can open the hosted demo without an account, understand that changes are temporary, try the complete journeys on a wide screen and phone, and see the same entry, list, collection and import as a normal install.

## Tests

- **The local edition:** starting, stopping, a fresh app-data folder, a separate chosen collection folder, updating, and being reachable only from that computer.
- **Remote folder sync:** an Electron client connects to one configured server, keeps a chosen local folder in step, catches up after a stop, handles clashes, and cannot expose another local path or server origin.
- **The hosted demo:** nobody signs in, each browser has a private short-lived workspace, import and collections work as usual, and server-side refusal of disabled capabilities.
- **The API:** every new address has strict shapes, steady errors, permissions and its place in the reference.
- **Journeys:** run it on one's own computer, connect a folder, keep a local folder in step with a remote server, make a calendar link, a token, a webhook and a channel a website reads, and open the demo.

## Final check

Phase 4 is finished when someone can:

1. Run PocketOrganizer in its own window on their computer with no hosting, and connect a chosen folder.
2. Connect the same desktop app to a remote server, and keep a chosen local folder in step with a collection there.
3. Make a calendar link, an API token, a webhook and a channel a website can read, each with the right permissions.
4. Open the hosted demo without an account, try its journeys, and understand what is kept and what is wiped.

Someone who hasn't seen the app does these from goals alone. What gets in the way is fixed, or written down with why it stays.

## Decided

On 23 December 2026, while this was still part of phase 3:

| Question | Decision |
|---|---|
| How is the local edition packaged? | Electron, opening the same app in its own window rather than a separate browser |
| How does the local edition sign in? | It creates one local Owner on first launch and skips signing in, while keeping the normal person and permission checks |
| How does the hosted demo work? | An explicit demo mode gives each browser a temporary Owner and a private short-lived workspace seeded through the normal Markdown importer |

On 24 December 2026:

| Question | Decision |
|---|---|
| Can a desktop app sync a local folder with a remote server? | Yes. The Electron app can run in remote mode, where it signs in to one configured server and keeps a chosen local collection folder in step through the same import, permission, history, activity and clash rules. The server remains the source of truth, and the folder holds no credentials |
| What is supported for cloud folders? | The rules for keeping a folder in step are the same for any cloud service. Google Drive starts in phase 5 after local folder sync has proved itself, and other services come later |
| When does Google Drive arrive? | Phase 5 starts with a direct Google Drive folder connection, once keeping a local folder in step has proved itself |
| How is the first draft of phase 3 split? | In two. Phase 3 is Markdown collections, up to keeping a folder on the server in step. The local edition, folders for remote servers, the connections and the demo became phase 4, and what was phase 4 became phase 5. Decided by the maintainer |

# Phase 3 plan: collections and connections

**Starts after phase 2.** Phase 1 keeps track of anything. Phase 2 adds languages, sending, dates, the entry page, cards, fewer steps and boards. Phase 3 makes PocketOrganizer easy to work with from files, desktop tools and other services, while keeping the database as the source of truth.

## The goal

Someone can give an AI agent a tidy folder of Markdown files, ask it to make or change a collection of things, and see those changes safely in PocketOrganizer. The same collection can be mounted from a local folder or a Google Drive folder. Someone who prefers a desktop app can install one bundled copy of PocketOrganizer, with no browser or remote server to set up.

The other side of this phase connects PocketOrganizer to the tools that already handle calendars, websites and automation. PocketOrganizer keeps the entries, permissions, history and record; outside tools do the work they are good at.

## Included

- A flat Markdown collection format: one visible file per entry at the root of a folder
- An optional app-owned `.pocketorganizer` folder for a manifest and sync state
- A provider-neutral sync engine with the database as its source of truth
- A local-folder mount
- A Google Drive mount
- A bundled Electron desktop edition with the app server, interface, SQLite and sync workers
- Preview, apply, conflict and error handling for collection changes
- A guide for AI agents that describes a collection's types, fields, choices and file format
- Calendar links and calendar files
- API tokens, generated reference and a command line
- Website-readable channels and public send copies
- Webhooks with signing, retries and a record of delivery
- Markdown export and import with a preview
- Suggested types for files that have no known type
- A demo with ordinary Markdown sample data

## Not yet

| Left out | Why |
|---|---|
| File-authoritative or local-first mode | It would change permissions, history, offline saves and conflict handling. The database stays authoritative in this phase |
| Sync while a local desktop app is closed | A server deployment can run a cloud provider worker, but a local folder needs a running desktop process |
| Every cloud storage provider | Local folders and Google Drive come first. The provider boundary stays open for others |
| Real-time collaborative editing | Version markers and visible conflicts give the safety needed here |
| Built-in AI service | Agents use the folder, API or later MCP server; PocketOrganizer does not send content to an AI service |

## Keeping it light and safe

1. **One sync engine.** Local folders and Google Drive adapt to the same collection and conflict rules. Provider code does not contain entry rules.
2. **One way to change content.** A file change goes through the same actions as a web or API change, so validation, permissions, history and activity cannot drift apart.
3. **Explicit mounts.** PocketOrganizer only reads a folder or Drive location someone chose. It never searches a computer or a whole Drive by itself.
4. **Private until shared.** A collection contains only what its owner can see and chose to mount. Hidden and missing have the same answer.
5. **No silent loss.** A conflict, invalid file, provider error or missing file is reported. It is never silently overwritten, dropped or destroyed.
6. **The visible folder stays boring.** Entity files contain useful fields and Markdown. Sync cursors, provider IDs, hashes and repair data stay in the database or `.pocketorganizer`.
7. **The desktop build is a distribution.** It reuses the server, actions, data layer and interface. Electron adds lifecycle, filesystem access and desktop notices, not a second set of rules.
8. **Measure before adding providers.** A collection with 10,000 entries is scanned and caught up in batches, with no query or provider request for each item.

## The collection format

A collection is a named scope, normally one type or saved view. A mount connects that collection to a provider and location. The visible folder looks like this:

```text
my-collection/
  item-1.md
  item-2.md
  item-3.md
  .pocketorganizer/
    manifest.json
    sync-state.json
```

- Every entity file has a permanent `id` in its frontmatter. Its readable filename is not identity and may be renamed.
- A mixed collection includes `type` in each file. A collection of one type may still include it, so an agent can understand a file outside its folder.
- A collection of a multilingual type chooses the language it exposes. Shared values appear once, and the file names the language when needed.
- The root has no required `types/`, `content/` or database folders. A full export may use the more complete archive layout in [SPEC.md](../SPEC.md), but a working collection is flat.
- The optional `.pocketorganizer` folder is app-owned and rebuildable. It may hold a manifest and sync markers, but never provider tokens. Removing it causes a scan and a new baseline; it never removes database entries.
- Files not recognised as entity files remain untouched and are reported in the mount status.

## Sync rules

The first mount reads the folder, checks the frontmatter and shows a plan before creating or changing entries. The person can accept, reject or map an unknown type or field. After that:

1. A change in PocketOrganizer writes the corresponding Markdown file.
2. A file change is queued, parsed as YAML 1.2 and checked against the collection's type and permissions.
3. A valid change is applied in one transaction and gets normal history and activity.
4. The sync stores the last file hash and database version for a three-way comparison.
5. If both sides changed from that baseline, neither wins automatically. The mount shows a conflict and keeps both versions available.

Removing a file proposes moving the entry to the PocketOrganizer trash. Restoring the entry writes the file back. Delete for good is still an explicit action in the app. A provider outage pauses the queue and retries; it does not turn missing remote files into deletions.

The collection screen shows the mount, provider, last successful sync, queued changes, conflicts and errors. A person can pause, retry, re-scan or disconnect a mount. Disconnecting stops sync and leaves the database and folder untouched.

## Build order

### 1. Collection format and safe changes

Define the frontmatter, flat folder layout, collection scope, language choice, reserved names and the optional `.pocketorganizer` state. Reuse the existing Markdown parser and the same actions used by the interface and API.

**Done when** a folder of new, changed, renamed, deleted, invalid and unknown files can be read, previewed and applied without silent loss. Exporting a collection and reading it back gives the same entries, links, files and language values that the scope exposes.

### 2. The sync engine

Add the collection and mount records, baselines, queues, conflicts, retries and status. Sync changes in batches, with one transaction per entry and a bounded amount of memory. Keep provider IDs and revisions separate from the entity's Markdown.

**Done when** changing an entry in the app changes its file, changing its file changes the entry, simultaneous edits produce a conflict, and a stopped sync resumes without repeating or losing work.

### 3. Local folders

Mount an explicitly chosen local folder. Watch it while the app is running, but also scan on start because a watcher can miss a change. Use the same preview, conflict and deletion rules for a folder on the same computer or a mounted network folder.

**Done when** an AI agent can create and edit entity files in the folder, and the changes appear in the app with their normal history. A file removed while the app is closed is reported safely when it starts again.

### 4. Google Drive

Add OAuth with the smallest useful Drive permission, store tokens encrypted, and bind files by Drive ID and revision rather than by name or path. Use Drive's change cursor where available, and a periodic scan as a recovery path. A moved or renamed file remains the same entity.

**Done when** a person can choose one Drive folder, preview its contents, sync it, edit an entity in the app, edit its file in Drive and recover from a conflict without creating a duplicate.

### 5. The desktop edition

Package the existing Node app, React assets, SQLite and background workers in Electron. Electron starts the app locally, waits for its health address and opens the interface without a separate browser or remote server. The local server is an implementation detail and is bound to the desktop app by default.

**Done when** a clean install can create a local data folder, start and stop safely, mount a local folder, sync while running, upgrade without losing data and show the same screens and answers as the web deployment.

### 6. Connections

Calendar links and files, API tokens and reference, channels that websites can read, and webhooks follow the collection work. They use the same permissions and leave a record of who made or used them. A website token sees only the shared copy of a send, never a draft, log or held release.

**Done when** each external address has an `about()` description, an answer shape, a reach test, a security review and an entry in the generated API reference.

### 7. Import, export and the AI guide

Keep a whole-site export distinct from a collection mount. A whole-site export can move content between installs; a collection is a live working surface. Both use the same entry format and checks. The guide explains the collection a person gives an agent, with examples and allowed values.

**Done when** a person can export a view or collection, inspect a preview, import it into an empty install, and verify that unknown names, conflicts and hidden content are all handled explicitly.

### 8. Demo and finish

The demo uses a folder of ordinary Markdown files and the same import and collection code as a real install. It has no secrets, public integrations or lasting data. Every journey is tried again by someone who has not seen the code, wide and on a phone, in the web app and in the desktop edition where it applies.

## Tests

- **Collection format:** round trips, YAML 1.2 values, reserved names, links, files, languages and exact Markdown blocks.
- **Safety:** no path escape, no symlink escape, no access outside a chosen folder, no provider token in entity files, and no hidden entry in a collection.
- **Sync:** app-to-file, file-to-app, rename, move, deletion, reconnect, retry, conflict and restart after interruption.
- **Provider:** local folder and Google Drive use the same cases, including a provider outage and a remote move.
- **Speed:** scan and catch up 10,000 entries in batches, with no query or provider request for each item.
- **Desktop:** start, stop, health, clean data folder, update, local folder access and offline provider errors.
- **API:** every new address has strict input shapes, stable errors, permissions and a generated reference entry.
- **Security:** OAuth token storage, folder boundaries, Drive scopes, sync logs, public website copies and hidden content are reviewed before release.
- **Browser and desktop journeys:** create a collection, have an agent change it, resolve a conflict, connect Drive, use a board from Phase 2, and open the same entry from each surface.

## Final check

Phase 3 is finished when someone can:

1. Create a collection from a saved view and see one tidy Markdown file per entry.
2. Give the folder to an AI agent, have it add and change entries, and see the changes in PocketOrganizer with history.
3. Resolve a conflict without losing either version.
4. Mount the same kind of collection from Google Drive and survive a rename, move and temporary outage.
5. Install the Electron edition, use it without a browser or remote server, and mount a local folder.
6. Create a calendar link, an API token, a webhook and a website-readable channel with the right permissions.
7. Export and import content after previewing exactly what will change.
8. Open the demo and understand what will be kept and what will be wiped.

Someone who has not seen the app does these from goals alone. What gets in the way is fixed or recorded with why it remains.

## Decided

| Question | Decision |
|---|---|
| What is the source of truth? | The PocketOrganizer database. Markdown folders and provider folders are synchronized working copies |
| What does a collection look like? | A tidy folder with one visible Markdown file per entry and optional app-owned `.pocketorganizer` state |
| What is a mount? | A provider and location connected to a collection. Local filesystem and Google Drive come first |
| How are conflicts handled? | By baseline hash and version markers; both versions are kept visible and neither is silently overwritten |
| What does deleting a file do? | It proposes moving the entry to the app's trash. Delete for good remains explicit |
| What is the desktop edition? | A bundled Electron distribution of the same server, interface, SQLite database and sync workers |
| Does a desktop install need a remote server? | No. It starts its own local app. A server deployment remains available for hosted use and continuous cloud sync |

# Database

How data is stored, changed and protected.

## Engines

It runs on SQLite, on PostgreSQL and on several hosted SQLite-style databases. All queries go through Kysely, which is also our choice. A thin adapter connects Node's built-in SQLite to it.

Where engines differ, they learned these lessons:

- **Text sorting.** SQLite compares raw characters, while PostgreSQL usually sorts by language rules. Anything that relies on an exact order must ask for plain character order on PostgreSQL.
- **Number of values per query.** Some engines limit it, so long lists are sent in chunks.
- **Binary data** comes back as a different type from each driver and has to be normalized.
- **Search** was built on an SQLite-only feature. On PostgreSQL, search is simply unavailable. This is the clearest example of what our "nothing depends on one engine" rule prevents.

## SQLite care

- It uses write-ahead logging, so reads and writes don't block each other.
- The file must be on a local disk. Network drives can corrupt it.
- If SQLite's helper files exist but the main database file is missing, the app refuses to start. Creating a fresh database there would hide the fact that data is missing.
- Backups use SQLite's own online backup. Copying the file while the app runs can produce a broken copy.

## Transactions

Any change that touches several tables happens inside one transaction, so a failure undoes all of it. Code already inside a transaction joins it instead of starting another. Messages to other parts of the app, such as "this entry changed", wait until the transaction has finished, so nothing reacts to a change that later fails.

## Migrations

There are about 100 migrations, and they only go forward. To go back, you restore a backup.

- A lock stops two processes from migrating at once.
- Each one can be run again safely after being interrupted.
- There are three modes: apply on start, refuse to start if any are waiting, or leave it to the operator. A command shows which are waiting.
- The command confirms which database it is about to change, after a past risk of migrating the wrong one.
- Very large content changes don't run while a visitor waits. They run from the command line.
- Changes are made in two steps, so the old version of the app keeps working while the new one rolls out: first add the new column, and remove the old one in a later release.

Several of their migrations rebuild tables to fix early choices, mostly to add languages to things that began with one. Adding language support late cost them far more than starting with it.

## Conventions

- IDs are random but sort by creation time.
- Times are stored in UTC in one format, everywhere.
- Table and column names built from user input are checked against a strict pattern. Values are always passed separately from the query.
- Every list query has a limit.

## What the tables cover

| Area | Holds |
|---|---|
| Content model | Types, fields, relationships, block definitions |
| Content | One table per type, history, references |
| Organization | Categories, tags and their assignments |
| Files | Files, folders, unfinished uploads, where each file is used |
| People | Accounts, passkeys, one-time links, sign-in challenges, allowed email domains |
| Access | API tokens, connected apps, device sign-ins, rate limits |
| Website | Menus, widgets, sections, redirects, visitor comments, search engine settings |
| Working together | Edit locks, comment threads, co-editing rooms |
| Background work | Scheduled tasks, clean-up queues, import and export progress |
| Plugins | Their state, storage and indexes |
| Everything else | Settings, activity log |

## For PocketOrganizer

**Same idea**

- Kysely over Node's built-in SQLite, with tests on both engines.
- Forward-only migrations that run on start.
- Webhook messages are saved in the same transaction as the change.

**Different on purpose**

- Search uses a plain text copy and works on both engines.
- A copy of the database is saved automatically before migrating. They leave this to the operator.
- Far fewer tables, because we don't create one per type and don't build websites.

**Worth adding**

- **Refuse to start** if SQLite's helper files exist without the database, or if the database was made by a newer version of PocketOrganizer.
- **Use the online backup** for both the backup command and the copy made before updates.
- **Sort and compare text by plain character order** wherever order matters, so both engines agree.
- **Make a nested transaction join the outer one.** This belongs in the phase 1 proof that failed saves undo everything.

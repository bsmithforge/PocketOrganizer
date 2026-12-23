# Moving content in and out

Import, export and backup.

## Moving a whole site

A site can be exported to one file and imported into an empty install, even on a different database engine. The file contains a summary, the records in a neutral format and every uploaded file, each with a checksum.

**Left out:** people, passkeys, tokens, secrets and plugin data. The new site's administrator maps the old authors to people who exist there.

Importing has firm stages:

1. **Upload** the file in parts, checking each one.
2. **Analyse** everything without writing.
3. **Plan.** Show what will be created, with warnings and blockers.
4. **Confirm.** The confirmation belongs to that exact plan. If anything changes, it must be confirmed again.
5. **Run** in small steps that can pick up where they stopped.
6. **Verify**, and give a receipt with counts.

Editing pauses during an import. If someone edits during an export, the export starts again, so the file never mixes two moments in time. Exports are deleted after 7 days. An import that was analysed but not run expires after 24 hours.

## Backups

Backing up is the operator's job: the database, the files and the encryption key, each separately. The documentation recommends practising a restore. The older JSON export can be inspected but not restored.

## Importing from other systems

The main importer is for WordPress:

1. Connect, or upload an export file.
2. Analyse what types, fields, languages and authors it holds.
3. Review each type, marked as ready, new, needing extra fields or not compatible.
4. Create the missing types and fields. This only ever adds.
5. Import the entries.
6. Copy the images and update the links to them.

Entries with an unknown status become drafts. Running it again skips whatever already exists, matched by type, address and language. An import from a file can't continue after an interruption and has to be run again.

There is no bulk import of Markdown files.

## For PocketOrganizer

**Same idea**

- Look first, write second. Their analyse, plan and confirm stages match our read, suggest, preview and apply.
- The archive doesn't depend on the database engine.
- Checksums on every file.

**Different on purpose**

- Markdown files are our main way in and out, and they have none. A collection can also be kept as a tidy folder of Markdown files. This is one of our real differences.
- Our import applies completely or not at all. Ours are small enough for one transaction, and theirs aren't.
- We separate a **backup**, which is complete and includes people, from an **export**, which is only content. They have one portable format without people, so it can't restore a site fully.
- One command makes a complete backup.

**Worth adding**

- **Tie approval to the exact preview.** If content changes between preview and apply, show the preview again.
- **Check a backup before restoring.** Verify the checksums, show what it contains, the version and the date, and refuse one from a newer PocketOrganizer.
- **Only restore into an empty install**, unless the person explicitly chooses to replace everything.
- **Take the export from a single moment**, using one read transaction.
- **WordPress import**, as a later idea. Their stages are a good outline, and most people with an existing blog have one.

# Reference: how an existing CMS works

Notes on a large, open source CMS that we studied in December 2026, before building PocketOrganizer. They describe **what it does and why**, so we can learn from it without going back to its code.

[SPEC.md](../../SPEC.md) says what PocketOrganizer will do. If these pages disagree with it, the spec wins.

## Rules

- **No code from it goes into PocketOrganizer**, and none is quoted here. Everything is in our own words.
- Build from the spec and these pages. If something is missing, work it out from the behaviour you want.
- These notes come from its documentation and source. We didn't run it, so treat fine details as a guide.

## Pages

Each page explains how one part works, then ends with **For PocketOrganizer**: what we do the same, what we do differently on purpose, and what is worth adding.

| Page | Covers | Most useful in |
|---|---|---|
| [Architecture](architecture.md) | Layers, the path of a request, configuration | Phase 1 |
| [Database](database.md) | Engines, transactions, migrations | Phase 1 |
| [Content types](content-types.md) | Types, fields, relationships, validation, templates | Phase 1 |
| [Entries](entries.md) | States, languages, conflicts, lists | Phase 1 |
| [Calendar and dashboard](calendar-and-dashboard.md) | Dates, and the first screen | Phases 1 and 2 |
| [The editor](editor.md) | Rich text, saving, history, comments, working together | Phase 1 |
| [Accounts and security](accounts-and-security.md) | Setup, sign-in, roles, tokens, defences | Phase 1 |
| [Files](files.md) | Uploads, storage, where files are used | Phase 1 |
| [Admin interface](admin-interface.md) | Screens, lists, accessibility, translation, making forms lighter | Phases 1 and 2 |
| [Background work](background-work.md) | Scheduling, webhooks, email, search | Phases 2 and 3 |
| [API and agents](api-and-agents.md) | API rules, command line, AI tools | Phase 3 |
| [Import and export](import-export.md) | Moving sites, backups, importing from others | Phases 3 and 4 |
| [Running it](running-it.md) | Hosting, updates, speed, testing | Phase 4 |
| [Plugins](plugins.md) | Extending it | Later |
| [Website features](website-features.md) | What we leave out | Rarely |

## How it compares

| | Reference | PocketOrganizer |
|---|---|---|
| Purpose | Builds and serves one website | Keeps track of anything, and records what was sent |
| Installed by | A developer, as part of a website project | Anyone, as one Docker container |
| An entry is | Something to publish | Anything. Sending is switched on per type |
| Permissions | Fixed roles | Set per person and per type |
| Content stored as | A table per type, rich text as JSON blocks | JSON fields, rich text as Markdown |
| Markdown files | No bulk import | The main way in and out |
| Webhooks | Optional plugin, no lasting retries | Built in, signed and retried |
| Brands | One per install | One or several |

## Biggest lessons

1. **Build languages in from the start.** It added them later, and had to rebuild several tables.
2. **Put every rule in one layer.** The interface, API, imports and agents then behave the same.
3. **Don't depend on one database engine.** Its search stops working when you switch.
4. **Never lose writing.** Keep unknown content, detect conflicts, and keep failed saves on screen.
5. **Live co-editing is expensive.** Detecting conflicts gives most of the safety for very little.
6. **History should say what changed in plain words.** Comparing the stored data doesn't help anyone.

## Suggestions for our spec

**Now in the spec:** error and paging rules, the version marker when saving, refusing unknown filters, links that aren't used up by opening them, keeping files that a send used, the history limit, and plain dates that never shift.

**Now in the [phase 1 plan](../phase-1.md):** choice values kept apart from labels, refusing a damaged or newer database, listing waiting invitations, how long activity is kept, and several smaller ones.

The rest are not decided. Each page has more, with reasons.

**Can wait**

| Suggestion | Page |
|---|---|
| Actions on several entries at once | [Admin interface](admin-interface.md) |
| Offer to encrypt backups with a passphrase | [Accounts and security](accounts-and-security.md) |
| Draft previews on your own website | [Website features](website-features.md) |
| Team comments | [The editor](editor.md) |
| An MCP server for AI tools | [API and agents](api-and-agents.md) |

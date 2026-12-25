# Proposal: a smaller translation model

**Status: implemented on `translation-simplification-plan`.** This records the cleanup: the interface and its setup labels have one language, while the words inside an entry can have several. The fixed channel catalog remains a separate follow-up.

The exact data and API contract is in [Translation scope: data and API specification](translation-data-api.md).

## Why change it

The interface already has one locale in `src/web/text/en.json`. The second translation system was added for user-defined names as well as entry content, so it now translates several things that are only labels for the app.

That makes the model, API, type builder and entry page carry more language data than most entries need. It also makes a French entry change the names of its fields, options, views and channels, even though those are parts of the setup rather than the entry itself.

The smaller rule should be:

> A language changes the content of an entry, not the names of the parts used to manage it.

This does not change the interface locale. It also does not remove the `Languages` feature for entry content.

## What stays and what goes

| Part | Current behavior | Proposal | Reason |
|---|---|---|---|
| Entry title and fields marked `Varies by language` | Stored and shown by entry language | Keep | This is the content people write |
| Text values of an entry's extra fields | Stored as a translation on the extra field | Keep | The value belongs to the entry |
| Notes and remarks in the entry story | Can have translated text | Keep | They are content attached to the entry |
| File names and descriptions | Can vary by language and are used in send copies | Keep for now | A name or description can be public content or accessibility text |
| Channel-specific release text | Stored per release language | Keep | It is content prepared for one destination |
| Entry history and send copies | Keep the language of the content that was saved | Keep | Old content must still be readable exactly as it was |
| Type name and plural | Can be translated | Remove | They name a setup object |
| Type guidance | Can be translated | Remove | It is setup help for writers, not entry content |
| Field name and help | Can be translated | Remove | They label the editor and list |
| Choice option name | Can be translated | Remove in the first cut | It is type setup; its ID and canonical name stay stable |
| Saved view name | Can be translated | Remove | It names a way to look at a list |
| Channel name | Can be translated | Remove | It names a destination in the setup and grid |

Choice options are the one boundary worth checking before implementation. They can look like setup labels such as `Draft`, but they can also be published values such as `News`. The recommendation is to keep them in the first removal because the requested scope treats field setup as one language; if published choice values must be localized, they should return as a separate content feature rather than keep the current all-purpose rule.

Boards are covered by the same rule. A board has no separate translated name: its title is a saved view name, its lane field is a field name, and its lane labels are choice option names. Removing those three setup translations removes board translations too.

## The resulting language behavior

An entry opened in French still shows its French title and French field values where those fields vary.

The type name, field names, help, choice labels, view names and channel names stay in the canonical setup language on every entry, list, card, board, calendar and send screen.

The language switch on an entry still changes content. It no longer changes the shape of the editor around that content.

Search still searches entry values, notes and translated content. It stops searching translated setup labels and option names once those translations are retired.

The exact copy of a send keeps the canonical names of its type, fields and options, while keeping the selected language's entry values and file descriptions.

## Current code to simplify

The active translation paths are spread across these areas:

- `src/shared/types.ts` puts translations on `EntryType`, `Field` and `Option`.
- `src/shared/views.ts` puts translations on `View`.
- `src/shared/sending.ts` puts translations on `Channel`.
- `src/shared/translations.ts` supplies the common merge, fallback and search helpers.
- `src/server/actions/types.ts`, `field-check.ts`, `views.ts` and `sending.ts` validate and save setup translations.
- `src/server/routes/types.ts`, `views.ts` and `sending.ts` expose them in strict request and answer shapes.
- `src/web/builder/names.tsx`, `src/web/sending/channels.tsx` and `src/web/list/views.tsx` render editors for them.
- `src/server/routes/boards.ts`, `src/server/actions/boards.ts` and `src/web/builder/board.tsx` create board titles, lane field names and lane option names through those same setup objects.
- `src/web/entry/languages.tsx`, the card code, date code and story code remap setup names for the entry language.
- `src/server/data/find-parts.ts` and the search actions look through translated options and notes.

The content paths to keep are the file and log actions, entry values, history, send copies and their tests. The shared translation helper can stay, but it should describe content translations rather than claim that every named part is translated.

## Full inventory

The current scan finds six active places where a user-defined object has a `translations` value: types, fields and options, views, channels, files and log items.

Only the first four are setup metadata. Files and log items are attached to content and stay language-aware. Extra field names are already single-language; only their text values can be translated. Release text is already stored by release language rather than in the general `translations` shape.

There is no separate translation path for boards, calendar settings, activity, people, brands, themes or interface words. Their names are already single-language, or they use one of the setup objects listed above.

The main edge cases are choice option labels and file names. Option labels can be published values, and file names can appear in send copies, so both need an explicit product decision before they are removed. The plan recommends removing option translations with the rest of type setup and keeping file name and description translations.

## Confidence and risks

I have high confidence that the change can be completed successfully, roughly 85–90% before the final product decisions are made.

The work is localized enough to control: setup translations use one shared shape, the board path reuses views and fields, and the content paths are easy to test separately. The likely failures are not conceptual; they are places where old metadata may still leak through a query, send copy, search condition or browser card.

The important risks to plan for are:

- Existing setup translations are nested inside the JSON for types and fields, so the first rollout must stop reading them everywhere rather than only removing the editor.
- Existing send copies already store the names that went out. They must remain unchanged, while new copies use canonical setup names.
- Search conditions for option names must stop looking at retired translations, even if dormant JSON remains in the database.
- Old API clients must receive a clear refusal for retired inputs, not a successful response that silently drops their translations.
- Future Markdown export and import must use canonical setup names while keeping translated entry content.

Those risks are covered by the migration, API, search, send-copy, export and browser checks below.

## Safe rollout

The first change should stop reading and writing setup translations, but should not delete their stored JSON.

That keeps old data recoverable, lets a maintainer roll back safely, and avoids silently throwing away words someone wrote. The old columns and nested values can stay dormant for one release while the active types and answers stop exposing them.

Do not edit `0013-translations.ts` or `0014-sending.ts`. If the dormant data is later removed, add a new migration after `0019-boards.ts` and make the choice explicit in its notes. A later cleanup can either archive the old setup translations or remove them after a documented backup and export path exists.

The API change must also be explicit. The clean end state removes `translations` from the `/types`, `/views` and `/channels` request and answer shapes, and removes nested field and option translations from type input. During the transition, an old client must get a clear refusal for these retired parts, not have them silently ignored.

The content routes keep their translation shapes:

- `/entries` and entry history keep language-aware content.
- `/entries/:id/log` keeps translated notes and remarks.
- `/files` keeps translated file names and descriptions.
- Release text remains language-specific as it is today.

Regenerate `docs/api.md` after the route shapes change.

## Build order

### 1. Confirm the boundary

Decide whether choice option labels are setup or published content, and choose whether dormant setup translations will stay indefinitely or move to a one-time archive later.

Write that decision in this document and, if it changes product behavior, in `SPEC.md` section 20 before coding.

### 2. Simplify the shared and server model

Remove setup translations from the shared API types and from the active server data objects.

Keep the old database columns unread by the active code for the safe first rollout.

Remove setup translation validation, merging, fallback and search. Keep the same helpers for notes, file descriptions and other content that remains language-aware.

Make all setup names canonical in list, entry, board, calendar, history and send answers, regardless of the requested entry language.

### 3. Simplify the screens

Remove the translated-name section from the type builder, the translated channel fields from the channel dialog, and the translated-name fields from the view dialog.

Remove the language remapping that changes type, field, option and channel labels on an entry. Keep the language side-by-side editor for entry values and the translated note editor.

Check the empty-entry face again: it should show one set of setup labels, not a second set for each language.

### 4. Migrate tests and documentation

Add rule tests that prove setup names stay canonical in a French entry and list, while title, body, note and file description content still follow the chosen language.

Add API tests for the retired fields, including strict rejection and no partial save.

Add migration coverage for an install that already has setup translations, proving that the active app hides them without losing the stored data.

Update the guide and phase notes to describe the smaller rule, then run `npm run api` and check the API reference.

### 5. Try it in a browser

Use an entry type with English and French content, a translated note, a file description and a saved view.

Open the entry, list, board, calendar and send copy in both languages. The content should change, while the type, field, option, view and channel labels should not.

Repeat on a phone, in dark mode and by keyboard. Measure the type builder and entry page again because the old names section and language remapping can now leave less work and less UI on screen.

### 6. Focused security review

Review the new migration, the retired API inputs, language access checks, send-copy output and the file and note paths that remain translated.

Check that hidden setup translations are never returned by a list, search result, error, export or public send answer, while content translations still obey the entry and file permissions.

## Bonus: a fixed channel catalog

Channels should be chosen from a small catalog first, with `Custom` for destinations that are not in it.

The catalog should have a stable provider key, a canonical name, a brand icon and default formatting. A channel instance should keep its own ID, language limits, ordering and removed state, so two LinkedIn channels can still be different channels of one brand.

Suggested first catalog entries are LinkedIn, Facebook, Instagram, YouTube, TikTok, X, Mastodon, Bluesky, Email, Blog and Custom. The maintainer should confirm the list before it becomes part of the API.

Use a new `provider` or `kind` field rather than guessing from the current channel name. Existing channels should migrate to `custom` with a generic icon; matching `LinkedIn` by name could change a user's choice without asking.

The channel dialog should choose the catalog entry, then show only the settings that still vary: the display name when custom, languages, and formatted or plain text. A preset may keep its brand name by default, while an optional local label can remain a single canonical name.

Keep the icons local and small. A shared catalog can hold the provider data, and a web-only map can hold the approved inline SVG paths for the selected brands. Do not load remote images or add a full icon font just for these logos; check the first-page size budget and record the source and license for each path.

Add the channel icon to the settings list, type builder, entry grid, list columns and send history, with a text name for screen readers and a generic fallback for custom or unknown providers.

The catalog is only a label and an icon. It does not connect to, post to or fetch from any social service.

## Bonus build order and checks

Add a new migration for `provider` and the icon or catalog key; never change the old channel migration.

Add strict API shapes for the provider key, reject unknown providers, and keep custom channels working.

Test old custom channels, removed channels, duplicate providers, multiple instances of one provider, and a provider whose icon is not known to an older client.

Try the channel picker and the grid on a wide screen, a phone, dark mode and keyboard-only navigation.

Check that no channel name translation is brought back as part of the catalog, and that a channel's provider never grants access or sends anything by itself.

## Definition of done

- Setup labels have one canonical value and are no longer translated by entry language.
- Entry values, notes, file descriptions and release text still support the languages they need.
- Existing setup translation data is not silently lost during the first rollout.
- The API reference, guide, phase notes and tests describe the same boundary.
- The smaller builder and entry page pass the browser journeys and size checks.
- Channels have a small, documented preset catalog, local brand icons, and a clear custom path.

# Translation scope: data and API specification

**Status: implemented on `translation-simplification-plan`.** This document records the data and API contract for the cleanup. The fixed channel catalog remains a separate follow-up.

## 1. Scope

PocketOrganizer has two different kinds of language data:

1. **Setup metadata:** names that describe how the app is arranged.
2. **Entry content:** words that belong to something being kept, written, sent or remembered.

Only entry content is language-aware after this change.

“Canonical” means the one existing string stored for a setup object. It does not mean English, and the migration must not rewrite it from the brand's default language.

The `language` query on an entry, list or board still changes the content language. It no longer changes setup metadata around that content.

## 2. Active data model

These are the active shared types after the change.

| Type | Fields kept | Translation change |
|---|---|---|
| `EntryType` | `name`, `plural`, `guidance`, switches, fields and channels | Remove `translations` |
| `Field` | `name`, `help`, settings and values | Remove `translations` |
| `Option` | `name`, `hidden` and ID | Remove `translations` |
| `View` | `name`, `shared` and shape | Remove `translations` |
| `Channel` | `name`, language limits and format | Remove `translations`; `provider` is part of the separate channel-catalog follow-up |
| `FileInfo` | `name`, `description` and file details | Keep `translations` |
| `ExtraField` | The field's one canonical `name`, and its value | Keep translations of eligible text values only |
| `Said` / `LogItem` | Note or remark text and history | Keep `translations` |
| `Release` | Text for one entry, language and channel | Keep; it is already keyed by release language |
| `Copy` / `Send` | The exact copy that went out | Keep old copies unchanged |

`src/shared/translations.ts` remains for content translations. Its generic fallback and merge helpers should no longer be used by setup objects.

## 3. Setup metadata rules

The following values have one canonical string everywhere:

- Type name, plural name and guidance.
- Field name and help.
- Choice option name.
- Saved view name.
- Board name, because a board is a saved view.
- Board lane field name and lane option names, because they are an ordinary field and its options.
- Channel name.

This includes hidden and removed setup objects. They keep one name so that restoring them, showing old values or explaining a conflict never needs a language lookup.

Extra field names are already single-language and need no migration rule. Their text values remain content and can still have translations.

## 4. Content rules

The following remain language-aware:

- Entry titles and fields marked `Varies by language`.
- Text values of an entry's extra fields where the current rules allow translation.
- Notes and remarks in the entry story, including earlier corrected text.
- File names and descriptions, because they can be sent or used as accessibility text.
- Text written for one release and the entry content used to make a post.
- Entry history, files and links needed to read those values.

Choice option names are setup metadata in this proposal. A choice value still stores its option ID, and its displayed label is the one canonical option name.

If published choice values must be localized later, that should be a separate content feature with its own rules. It should not restore translations to every field option.

## 5. Database transition

### 5.1 Existing storage

The current database stores setup translations in four places:

- `types.translations` for type name, plural and guidance.
- The JSON in `types.fields` for field and option translations.
- `views.translations` for saved view names, including board names.
- `channels.translations` for channel names.

The same database also stores live content translations in `log.translations`, `files.translations` and entry extra-field JSON. Those live columns are not retired.

### 5.2 Preservation migration

Add a new migration after the last migration on the branch. Never edit `0013-translations.ts` or `0014-sending.ts`.

The migration adds an internal table named `setup_translation_archive`:

| Column | Rule |
|---|---|
| `brand_id` | Required, tied to the brand, deleted with it |
| `path` | Required, unique within a brand, and never exposed by the API |
| `translations` | The complete old `Translations` object, including removed-language codes |
| `archived_at` | Required timestamp |

The primary key is `(brand_id, path)`. Paths are deterministic:

- `type/<type id>`
- `field/<type id>/<field id>`
- `option/<type id>/<field id>/<option id>`
- `view/<view id>`
- `channel/<channel id>`

The migration copies every non-empty setup translation into this table, including hidden fields, hidden options, removed views and removed channels. It stores the full object once per source object, not one row per language or part.

The first rollout does not drop the old columns. That keeps a pre-change backup readable and gives the archive a checked copy before active code stops using the old values.

The archive is the preservation record for retired setup translations. It is not returned by normal reads, exports, search, errors or permissions checks.

### 5.3 Active read and write behavior

After the migration:

- Active data readers do not select setup translation columns into shared API objects.
- Readers strip nested field and option translations before returning a type or using it for display, search, validation or send output.
- Writers never create new setup translations.
- Writers must not copy a setup translation into a new field, option, view or channel.
- A normal edit may normalize an old live JSON value as part of saving; the archived copy remains the recovery record.
- Content translation columns and nested content values are read and written as before.

The archive is not a user-facing restore feature in this change. If the old labels ever need to be recovered, a later maintainer tool or a database restore can use it.

### 5.4 Later physical cleanup

Dropping `types.translations`, `views.translations`, `channels.translations` and the retired nested JSON keys is a separate migration after the compatibility window.

That cleanup must keep `setup_translation_archive` until an explicit purge decision is made. There is no automatic purge, because the old translations are user data even though the active product no longer uses them.

## 6. API contract

The route paths and HTTP methods stay the same. The schema change is intentionally strict.

### 6.1 Types

`POST /types` and `PATCH /types/:id` no longer accept a top-level `translations` member.

The field input no longer accepts `fields[].translations`.

The option input no longer accepts `fields[].options[].translations`.

`GET /types` and `GET /types/:id` no longer return those members. The returned `Type`, `Field` and `Option` shapes contain only their canonical names and the rest of their current settings.

The `language` member on a type remains. It still says which language the type's entries were first written in; it is not a language for the type's setup labels.

### 6.2 Views and boards

`POST /views` and `PATCH /views/:id` no longer accept `translations`.

`GET /views` no longer returns `translations`.

`POST /types/:id/boards` already has no translation member. Its `name` is the canonical board/view name, `lanes` are canonical option names, and `view` is the canonical saved-view name.

`GET /board` keeps its `language` query. It changes the language of the entry cards and values in the lanes, not the board name, field name or lane labels.

The home-screen board widget keeps its existing `view` ID. No widget data migration is needed.

### 6.3 Channels

`POST /channels` and `PATCH /channels/:id` no longer accept `translations`.

`GET /channels` no longer returns `translations`.

The channel `name` is one canonical label. It may still be changed, and changing it remains a normal channel edit with its marker and activity entry.

### 6.4 Content routes that stay unchanged

The following keep their current translation contract:

- `PATCH /files/:id` accepts and returns translated file `name` and `description`.
- `POST /entries/:id/log` and `PATCH /entries/:id/log/:item` accept and return translated note or remark text.
- Entry reads, lists, history and story keep their existing language query and content behavior.
- Release text remains per language and per channel.

### 6.5 Retired input errors

All affected request bodies remain strict Zod shapes.

An old client that sends a retired member gets HTTP 400 with an `unknown_name` problem:

| Input | Error field |
|---|---|
| Type or view `translations` | `translations` |
| Channel `translations` | `translations` |
| Type field `translations` | `fields.<index>.translations` |
| Type option `translations` | `fields.<index>.options.<index>.translations` |

The request makes no changes. The server must not accept the member and silently discard it.

This is a breaking request-schema change to the existing v1 API. There is no compatibility parser in the first implementation. If a compatibility window is required, it must be an explicit API version or a separate opt-in route; it must not weaken strict input checking.

### 6.6 API documentation

Update `about()` beside each changed route, update the answer shapes in `routes/answers.ts`, run `npm run api`, and review every changed section of `docs/api.md`.

The API reference must say that setup names are canonical and that only content translations remain on files, log items and entries.

## 7. Read, search and send semantics

### 7.1 Language reads

For `?language=fr`, the app changes the entry title, varying fields, extra text values, notes and file descriptions where those values have French text.

It does not change the type name, field name, field help, option label, view name, board name, channel name or type guidance.

### 7.2 Search and filters

Search continues to look through entry values and translated notes.

Search no longer looks through retired setup translations. A choice condition resolves its option IDs from canonical option names only.

The old archived JSON must not affect search, “written in” counts, sorting, grouping or list labels.

### 7.3 Send copies

Existing `Send.copy` objects are immutable historical records. Their copied field names, option names, file names and descriptions remain exactly as stored, even if a name was previously translated.

New copies use canonical type, field and option names, and the selected content language for entry values and file descriptions.

`Missing.name` uses the canonical field name. Story events for plans and sends use the current canonical channel name.

No migration rewrites old sends or their fingerprints.

### 7.4 History and activity

Existing history and activity records remain as stored. New field and option names in history, activity and errors use their canonical strings.

Retired setup translations never change entry version markers, entry values, release markers, send fingerprints or permissions.

## 8. Channel catalog contract

The channel catalog is separate from translation cleanup but follows the same single-language rule.

### 8.1 Stored channel data

Add a `provider` text column to `channels`, with a default of `custom` for existing rows and a check in application validation against the catalog keys.

`Channel` adds:

```text
provider: string
```

The stored channel `name` remains the one canonical display label. The provider controls the icon and does not force the name to a particular language.

Channel IDs remain generated IDs. The provider is not the ID, so one brand can have several LinkedIn channels with different language limits or settings.

### 8.2 Catalog shape

The shared catalog has one record per supported provider:

```text
key: stable provider key
name: canonical brand name
icon: local icon key
formatted: default whether formatted text is accepted
```

The first proposed keys are `linkedin`, `facebook`, `instagram`, `youtube`, `tiktok`, `x`, `mastodon`, `bluesky`, `email`, `blog` and `custom`.

The maintainer must approve the final list. Adding a provider later is a code and API change, not a user-created translation or remote lookup.

### 8.3 Channel endpoints

`POST /channels` accepts:

```text
name: required canonical label
provider: optional catalog key, defaulting to custom
languages: optional language-code list
formatted: optional boolean, defaulting to true
```

`PATCH /channels/:id` accepts the same changeable members, plus `marker` and `removed` as today.

`GET /channels` returns `provider` with the current channel fields.

The server rejects an unknown provider with `invalid_value` at `provider`. It never fetches an icon or talks to the named service.

The UI uses the provider key to pick a local inline SVG and falls back to the custom icon for an unknown key. The API does not return remote icon URLs.

### 8.4 Existing channels

The channel migration sets every existing channel's provider to `custom` and keeps its current name, language limits, formatting, marker and removed state.

It must not guess a provider from names such as `LinkedIn`, because that could change a user's choice without asking.

Choosing a preset pre-fills its canonical brand name and icon. The name remains editable so a brand can have labels such as `LinkedIn — French`; the provider and icon still identify the service.

### 8.5 Icon rules

Brand icons are local, approved SVG path data loaded only with the channel UI. No remote images, icon fonts or service scripts are allowed.

Every icon has a text name for screen readers. `custom` and unknown providers use a generic channel icon.

The bundle-size check must include the catalog icons, and the source and license for each icon path must be recorded before merge.

## 9. Required tests before implementation is called done

### Data and migration

- Run the preservation migration on SQLite and PostgreSQL with translations on every retired object, including hidden and removed objects.
- Verify the archive contains the complete old JSON and all removed-language codes.
- Verify active reads never return archived setup translations.
- Verify content translations remain unchanged.
- Verify a type edit cannot make an archived setup translation appear in an API answer.

### API

- Test every retired input path and assert `unknown_name`, HTTP 400 and no partial save.
- Assert the new `Type`, `Field`, `Option`, `View` and `Channel` answers have no `translations` member.
- Assert files and log items still accept, return and merge translations.
- Regenerate and review `docs/api.md`.

### Behavior

- Open an English/French entry, list, board, calendar and send copy in both languages.
- Assert that only entry content changes language.
- Assert choice filters use canonical option names only.
- Assert old send copies keep their old copied names and new copies use canonical names.

### Channels

- Test custom channels, preset channels, duplicate preset instances, removed channels and an unknown provider.
- Test that provider changes never grant access or send anything.
- Test the icon fallback and keyboard, phone and dark-mode layouts.

## 10. Approval gates

No source code should change until the maintainer approves these points:

1. Choice option labels are setup metadata in this proposal, not localized content.
2. Existing setup translations are archived and hidden, not copied into canonical names or silently deleted.
3. Retired API inputs are rejected as a breaking v1 request-schema change.
4. File names and descriptions remain content translations.
5. Existing channels migrate to `custom`, and the final provider catalog is approved.

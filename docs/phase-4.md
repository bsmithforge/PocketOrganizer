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
- Channels chosen from a short list, each with an icon beside its name
- API tokens, the generated reference and a command line
- Channels that websites can read, and public copies of sends
- Webhooks, signed, retried, with a record of each delivery
- A hosted demo in an explicit demo mode, with ordinary Markdown files as seed data and short-lived workspaces

## Not yet

| Left out | Why |
|---|---|
| Google Drive and other cloud folders | Phase 5 starts with Google Drive, after keeping a local folder in step has proved itself. It uses the same rules, and other services come later |
| An AI service built in | Agents use the folder, the API, or later a server for AI tools. PocketOrganizer sends nothing to an AI service |
| Logos of LinkedIn, Bluesky and the other places on the list | Their owners' rules don't allow them in an app like this without permission. See [step 3](#3-channels-from-a-list) |
| Posting to those places, or reading from them | PocketOrganizer gives a copy for posting and records what went out. Webhooks let other tools post |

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

### 3. Channels from a list

**Planned on 25 December 2026,** with the maintainer's answers in the Decided table. The rough version and the sources for what follows are in the maintainer's documents, under `channel-catalog`.

Someone who sends things chooses where they go from a short list, such as LinkedIn, Bluesky or a newsletter, or types any other name, as now. Each channel then has an icon beside its name, wherever channels are listed. The list only fills things in. PocketOrganizer still connects to nothing, posts nothing and fetches nothing from those places.

It comes before Connections, because the API that tokens open to other tools, and the webhooks that tell them what is due, should say from the first day which place a channel is from. It comes before the demo, so that someone who has never seen the app starts with it. It needs nothing else from this phase, so it could also come earlier in it.

**Done when** someone can add LinkedIn, Bluesky and a newsletter without typing, in three clicks each, tell two LinkedIn pages apart everywhere, give channels made before this step their icons with Undo, and see whether a post is short enough for Bluesky before copying it. A type without Sending still shows none of it, and the first page stays within its budget. Its journeys pass.

How it would work:

- **The list is data.** One file in `src/shared` holds it. Each place on it has a key, such as `linkedin`, the name it suggests, an icon, whether it takes formatted text, and its character limit, if there is one everyone has. That is all a place may decide. It never decides the languages, the order in a type, whether a website reads it, what is shared, who may plan, or how a cell is labeled. No other code names a key, and a test checks it.
- **Choosing one.** The New channel dialog has the name first, as now, and below it **Or choose one of these**: the list, each with its icon. Choosing one fills in the name, the icon, **Takes formatted text** and **Character limit**, which can all still be changed. Typing a name of its own makes a channel as today. The words "custom" and "other" never show: a channel that isn't from the list simply has a name.
- **Out of sight.** The list is only in that dialog, which only someone who sends things ever opens. Someone who doesn't send never sees it, or an icon of a channel.
- **Every channel has an icon,** from the same drawings as types, in one color and without a color of its own. One from the list starts with the list's icon, and any other with a paper plane. The small button at the start of the name changes it, as in the type builder.
- **Where a channel is from is kept,** as `service`, such as `linkedin`, or none. Tools that read the API or a webhook can tell LinkedIn from Bluesky that way, even after someone renames a channel. A service never grants access, connects, posts or fetches anything.
- **Changing a channel** shows the list too, as **Is it one of these?**, with its own place chosen. Choosing another changes its icon and where it is from, and never its name, its languages, its format or its character limit, because someone chose those already.
- **Two channels from one place,** such as the museum's LinkedIn page and the café's, are told apart by their names. Choosing LinkedIn when there is a LinkedIn already keeps the cursor at the end of the name, with "There is already a channel called LinkedIn. Add what tells them apart, such as LinkedIn Café." A channel whose name doesn't say where it is from says so in the settings, as "LinkedIn · Plain text".
- **A removed channel of that name** is offered back in the dialog, as **Bring back LinkedIn**, with everything planned for it, rather than only refused as now.
- **The character limit** is a setting of any channel, also one that isn't from the list. Under a channel's own text, or above **Text to copy** when it has none, a count says what would go out, such as "212 of 300 characters", and "312 of 300 characters, 12 too many". It is a warning, never a stop, like an empty required field. It counts characters as people see them. X counts a link as 23 and some scripts, such as Japanese, as two each, so for X the count is a guide.
- **Channels made before this step** have no service and the paper plane. Nothing is guessed from their names. Settings, above the channels, offers once for those whose name is exactly one on the list, whatever its capitals and accents, such as "Blog, LinkedIn and Newsletter can have icons of their own.", with **Give them their icons** and **Leave them as they are**. Either is done at once, with Undo, and the line goes. Giving them icons changes only their icon and where they are from.
- **Names.** Brand names are written once, in the list, and never translated. Blog, Website and Newsletter are words, in `en.json`, in the language of whoever adds the channel. Whichever is chosen becomes the channel's one name, as every channel has one.
- **The order of the list** is the three that are words first, then the rest in alphabetical order, so that no company comes first.
- **The API.** `/channels` gives and takes `service`, `icon` and `characterLimit`, in strict shapes. A service or an icon that isn't on the list is refused with `invalid_value` at its field. Adding a channel with a service fills in what is left out, as the dialog does, and what is given wins. Keys are only added to the list, never renamed or taken away, as `/api/v1` only gains things. A place that closes stays on the list, keeps its channels working, and isn't offered for new ones. An app that meets a key it doesn't know shows the channel's stored icon and name. `npm run api` writes [docs/api.md](api.md) again.
- **Files.** An entry's file names its channels by name under `releases`, as [phase 3](phase-3.md) writes it, and never their service. A full export's `settings.md` lists each channel with its service, icon and character limit, so that importing it gives the same channels. A service that the importing app doesn't know is named in the preview and left out, and the channel still comes in.
- **Websites and webhooks,** in step 4. Website and Blog on the list are only a name and an icon. Whether a website reads a channel is a setting of its own, which the list never turns on, because it changes how sends are recorded. A webhook's message names the service beside the channel, as the example in section 12 of the [spec](../SPEC.md) shows.
- **The demo,** in step 5, has channels from the list, so the sample data shows their icons.
- **Light.** The drawings are those the first page already has for types, and one more, the paper plane, which To send already uses. The new words add about 0.3 KB to the first page. The list, about 0.4 KB, loads only with the dialog, and the size test checks that it isn't loaded on the first screen. Logos would have been about 5.6 KB for 16 of them, and would have loaded with every list.
- **Changes are recorded** with the other settings, as channels are now.

Where the icons show. Each is only decoration, hidden from screen readers, because the name is always written beside it:

| Place | Icon | Why |
|---|---|---|
| Settings, the channels | Before each name | Where channels are looked after |
| The New channel and Change dialogs | On each place of the list, and on the button that changes it | Where one is chosen |
| The type builder, under Where entries usually go | Before each name | The summary line stays words, like the lines of the other switches |
| An entry's Where it goes, and Also send to… | Before each name | |
| All languages | In each column's head, and above the name on a phone, where heads are tight | |
| A list's columns of channels | In each head, and before "LinkedIn, French:" on a phone | |
| The window of a cell | In its title | |
| The card's Next line, the calendar, To send, the story, the activity, Filter, Sort, Group, Columns and the builder's menu of channels | None | They are sentences, or tight lines, that already name the channel. The calendar and To send are also on the first page, and a menu of the browser's own can't show a picture |

Why no logos. The place's name is always there, and a logo would only add a picture of it:

- LinkedIn lets its members link to their own profile with its logo, and developers with a client ID use it for Share buttons. Nothing else, without asking first. Simple Icons, where most apps find logos, took LinkedIn out in version 14, in December 2024, quoting those rules.
- Meta asks for its own files of the Facebook and Instagram logos, unchanged and never recolored, so a logo in the color of the text breaks its rules. TikTok asks for written permission. Bluesky allows its butterfly as a link to one's own profile, in its own form. Mastodon allows its logo in black or white, for what is built with Mastodon.
- Simple Icons gives up only its own rights to its drawings, under CC0. Each logo still belongs to its brand, and it asks those who use one to get permission. A few of its drawings have licenses of their own, such as CC BY-NC-SA, which an MIT project can't take in.
- So the app ships no logos. A logo could join later, one at a time, only with its owner's written permission or a published rule that clearly covers it, recorded with where it came from, its license and the date it was checked.

Themes. New names for [docs/themes.md](themes.md) when this is built:

- `channel-icon`, the drawing beside a channel's name, with its name in `data-icon` and its service in `data-service` when it has one. A theme may change its size and color, or draw its own pictures for a service. The page says that a logo belongs to its company, as fonts and pictures already have to say where they come from.
- `channel-choices`, the list of places in the dialog, and `channel-choice`, each place, with `aria-pressed` on the one chosen.
- `text-length`, the count beside a channel's text, with `data-over` when it is too long. It uses the colors of a problem only then.

Security. A focused review, as [docs/security-review.md](security-review.md) says, because `/channels` changes. What it checks:

- An icon is a name from the app's own list, drawn by the app's own code. Nothing stored or sent is ever put on the page as HTML or SVG, and nothing is fetched.
- A service is a key from the list, refused otherwise. It grants nothing, and no code acts on its value.
- The character limit is a whole number from 1 to 100,000, or none.
- Who may change channels is unchanged: the permission to change types.

Tests:

- **The list:** keys are unique, short and in small letters, names are unique, icons are drawings the app has, and limits are whole numbers. A test reads `src/` and fails if any file but the list compares a service with a written key. Adding `if (channel.service === 'linkedin')` somewhere must make it fail.
- **The rules, on both engines:** a channel from the list gets its settings, what is given wins, an unknown service or icon is refused, two channels from one place, a removed one keeps its service, changing the place keeps the name, languages, format and limit, and an update from before this step leaves every channel as it was, with no service.
- **The API:** strict shapes for the three new names, the reach test's request for `/channels`, and its place in the reference.
- **The browser:** add from the list and by a name of its own, by pointer and by keyboard, a second LinkedIn, a removed one brought back, the offer for older channels and its Undo, the count over a limit, the icons in each place of the table above, on a phone and in dark mode. Someone who may not change types sees no dialog and no offer, and a type without Sending shows no icon.
- **Size:** the first page stays under its budget, and the list's file isn't loaded there.

Journeys:

1. Kim posts a museum's news in English and French on LinkedIn, on Instagram and in a newsletter, and wants those three as the places its posts go. They have the post type, and no channels yet. Checked through the API: three channels, from `linkedin`, `instagram` and `newsletter`, the first two taking plain text.
2. Sam posts for both the museum's LinkedIn page and the café's, and wants to plan a post on each and tell them apart. Checked: two channels from `linkedin`, with different names, each with its own plan.
3. Robin set up Blog, LinkedIn and Radio Harbour before this step, and wants them to look like the rest. Checked: Blog and LinkedIn are from the list, with their names, formats and languages as before, and Radio Harbour has the icon Robin chose and no service.
4. Ada wants to know, before posting on Bluesky, whether the post is short enough, and to make it fit. Checked: the Bluesky cell's own text is 300 characters or fewer.
5. Jo checks on a phone which posts go out on Mastodon this week, and which are still to plan. Checked: what they say matches the list's cells.
6. Lee keeps track of goats and sends nothing, and looks through the settings and a goat. Checked: nothing about channels, places or icons was shown.

What it takes, measured again when it is built:

| | Now | Aim |
|---|---|---|
| Adding LinkedIn as a channel | 3 clicks, 8 letters, and remembering to switch off formatted text | 3 clicks and no typing, with plain text already chosen |
| Telling two channels from one place apart | Their names only | Their names, with the place said in the settings |
| A post too long for Bluesky | Found out on Bluesky | A count under its text, before copying |

**The rough version was tried** on 25 December 2026 by an AI assistant with only a browser and the goal, wide with a mouse, on a phone in dark mode, and by keyboard. It reached the goal each time: adding LinkedIn and Instagram, then the café's LinkedIn page, and finding out whether the spring post fits Bluesky. Each channel from the list took about 3 clicks, and the second LinkedIn 5 letters more. The two LinkedIn pages were easy to tell apart by their names, in the settings, the grid and the heads of a list. No icon looked like a company's logo. What it found, for when this is built:

- **Several places share an icon:** Bluesky, Mastodon, Threads and X a speech bubble, LINE, Telegram and WhatsApp a megaphone, and TikTok and YouTube a film. The name beside it tells them apart, so the icon says what kind of place it is, not which one.
- **After Add the channel,** focus went back to the top of the page, so adding the next one by keyboard meant starting over. It goes to the new channel's line in the list.
- **A new Bluesky channel with no text of its own** showed "0 of 300 characters", which didn't say whether the post fits. With no text of its own, the count is of the text that would be copied, as above.
- **"Longest text" and "Takes formatted text" read oddly.** "Character limit" is the plainer name for the first, which the maintainer agreed to.
- **What only the rough version did:** it ignored the device's dark mode, its own controls took a third of a phone's screen, and Also send to… did nothing.

Left for later:

- Logos, one at a time, as above.
- Saying on the Next line that a channel's text is too long, which would mean counting it for every card of a list.
- An address for each channel, such as the page itself, to open from the app.
- More places on the list, as people ask for them.

The places on the list:

| Place | Icon | Takes | Limit | Why |
|---|---|---|---|---|
| Blog | Newspaper | Formatted text | | The spec's first example, and where a post most often goes first |
| Website | Globe | Formatted text | | Pages that aren't posts. Only a name: whether a website reads it is its own setting |
| Newsletter | Mail | Formatted text | | Sent by email, which takes formatting. Already the dialog's example |
| Bluesky | Speech bubble | Plain text | 300 | Open, and growing. The same limit for everyone |
| Facebook | People | Plain text | | The largest network in most of the world, from Latin America to South Asia and Africa |
| Instagram | Camera | Plain text | | Pictures, used everywhere |
| LINE | Megaphone | Plain text | | Official accounts on the messenger most used in Japan, Taiwan and Thailand |
| LinkedIn | Briefcase | Plain text | | Work news, everywhere. The spec's own example |
| Mastodon | Speech bubble | Plain text | 500 | Open, and well used in Europe and Japan. Most servers take 500, and some more |
| Telegram | Megaphone | Plain text | | Channels, much used in Eastern Europe, the Middle East, Central Asia and India |
| Threads | Speech bubble | Plain text | 500 | Short posts, used widely. Longer text goes in an attachment |
| TikTok | Film | Plain text | | Short videos, used everywhere. The text is a caption |
| WhatsApp | Megaphone | Plain text | | Channels, the main way to reach people in India, Brazil, Mexico, Indonesia and much of Africa and Europe |
| X | Speech bubble | Plain text | 280 | Still much used, notably in Japan. 280 for most accounts |
| YouTube | Film | Plain text | | Videos, everywhere. The text is a description |

Left for when people ask: Pinterest, Reddit, Substack and Medium, which Blog and Newsletter already cover, VK, Weibo, WeChat, KakaoTalk, Naver Blog, note and Xing.

### 4. Connections

Calendar links and files, API tokens with the reference and a command line, channels that websites can read, and webhooks. Each uses the same permissions, and leaves a record of who made or used it. A website only ever sees the shared copy of a send, never a draft, a note or something on hold.

**Done when** every address from outside has its `about()`, its answer, its reach test, a security review and its place in the generated reference.

### 5. Hosted demo and finish

A public demo runs the real PocketOrganizer application in an explicit demo mode. It opens directly to the home screen with no sign-in or setup wizard.

The sample data starts as ordinary Markdown fixtures in the repository. When a visitor arrives, those files are imported through the same importer used by a real install into a short-lived private workspace. The visitor can use the normal screens, edit entries and try the phase journeys.

Each browser gets its own temporary Owner and workspace. The workspace is deleted after a period of inactivity, when the demo restarts, or when the visitor resets it. Nothing written in the demo is treated as durable data.

Demo mode has no credentials, secrets, email, external connections, tokens, webhooks or persistent folder mounts. Disabled actions are refused by the server as well as hidden from the interface. A clear notice says that the workspace is temporary.

**Done when** someone can open the hosted demo without an account, understand that changes are temporary, try the complete journeys on a wide screen and phone, and see the same entry, list, collection and import as a normal install.

## Tests

- **The local edition:** starting, stopping, a fresh app-data folder, a separate chosen collection folder, updating, and being reachable only from that computer.
- **Remote folder sync:** an Electron client connects to one configured server, keeps a chosen local folder in step, catches up after a stop, handles clashes, and cannot expose another local path or server origin.
- **Channels from a list:** the list is only data, an unknown service is refused, older channels keep what they had, and the icons show in their places, wide, on a phone and in dark mode.
- **The hosted demo:** nobody signs in, each browser has a private short-lived workspace, import and collections work as usual, and server-side refusal of disabled capabilities.
- **The API:** every new address has strict shapes, steady errors, permissions and its place in the reference.
- **Journeys:** run it on one's own computer, connect a folder, keep a local folder in step with a remote server, make a calendar link, a token, a webhook and a channel a website reads, and open the demo.

## Final check

Phase 4 is finished when someone can:

1. Run PocketOrganizer in its own window on their computer with no hosting, and connect a chosen folder.
2. Connect the same desktop app to a remote server, and keep a chosen local folder in step with a collection there.
3. Add channels from the list, and tell each apart by its name and icon wherever channels show.
4. Make a calendar link, an API token, a webhook and a channel a website can read, each with the right permissions.
5. Open the hosted demo without an account, try its journeys, and understand what is kept and what is wiped.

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

On 25 December 2026, about channels from a list:

| Question | Decision |
|---|---|
| Is this planned at all, and here? | Yes, as step 3 of this phase, before Connections and the demo, for the reasons given in it. Decided by the maintainer |
| Logos, or the app's own drawings? | The app's own drawings, with the name always beside them, because the owners' rules don't allow their logos here without permission. Decided by the maintainer |
| Phase 2 said "Channels have no icon: their name is enough in a grid." May they have one now? | Yes, beside the name and never in its place, so the name is still enough. Decided by the maintainer |
| Which places, in what order? | Blog, Website and Newsletter, then Bluesky, Facebook, Instagram, LINE, LinkedIn, Mastodon, Telegram, Threads, TikTok, WhatsApp, X and YouTube. Why each is there is in step 3. Decided by the maintainer |
| A character limit? | Yes, as a setting of any channel, filled in for X (280), Bluesky (300), Mastodon (500) and Threads (500), and a warning, never a stop. Other places' limits are far above a post, or differ from account to account. Decided by the maintainer |
| Channels made before this step? | One line in the settings, for those named exactly like a place on the list, giving them their icons at once with Undo. Nothing is changed without that. Decided by the maintainer |
| What is kept, and what is it called? | `service`, a key or none, rather than `provider` and `custom`. The spec already uses "provider" for sign-in and for folders, and "custom" would be a word for something that is simply a channel. Decided by the maintainer |
| May a channel's icon be chosen? | Yes, from the drawings types have, so that a channel not on the list, such as a radio show, is no less than one that is. Decided by the maintainer |
| What is the limit called? | "Character limit", which the tester of the rough version found plainer than "Longest text". Decided by the maintainer |

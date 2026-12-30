# Phase 2 plan: dates, sending and the working interface

**Started 17 December 2026, and finished 24 December 2026.** Every step is done. [Phase 3](phase-3.md) comes next.

This turns the parts of [SPEC.md](../SPEC.md) about languages, sending and dates into steps we can build. Like [phase 1](phase-1.md), it says what comes first, in what order, and how we know each part is finished.

## The goal

Someone who publishes in two languages can see at a glance what went out where, what is planned, and what is still missing. Someone who tracks birthdays or events sees them on a calendar. Someone who needs neither notices nothing new.

**The calendar is one part among others, not the center of the app.** It starts as a small widget on the home screen and opens to a full month. Anyone who lives by their calendar can send the dates to Google, Apple or Outlook in phase 4.

**The board is a view, not a new kind of thing.** It uses the same entries and cards as every other list, with one lane for each value of a single choice field. Moving a card changes that field, so the board works for projects, animals, songs or anything else with stages.

**Each entry feels like one thing, not a form to fill in.** Steps 1 to 6 work, but each added to the entry, and it became a long form: twice as tall, with six dialogs to plan one post. Steps 9 and 10 give every entry a card that looks the same wherever it shows, and one page that grows with it, and make what people do most a click or two. From step 9 on, a step is only done when someone who hasn't seen it has tried it. See [Ease of use](#ease-of-use).

What the approved rough version settled is written down in [How an entry and its card look and work](phase-2-ui.md). Steps 9 to 12 build that, and this page says in what order and how we know each is done.

**Included**

- The three switches for each type: Languages, Sending and Calendar
- Writing one entry in several languages, side by side
- Translations for any other text, such as the names of types, fields and options
- Channels, the grid, planned dates, holds, and text written for one channel
- A record of every send, with an exact copy
- A light calendar, as a widget on the home screen that opens to a full month
- A widget for planned posts, with those that are due at the top
- Filtering by missing languages and by what was sent
- An entry as one thing: its card everywhere, and its page with its face, what is on it and its story
- Adding an entry in one line, from a list or a link
- Duplicating an entry, and changing several at once
- A board view, with the same cards, keyboard rules and mobile layout as the rest of the interface

**Not yet**

| Left out | Arrives in |
|---|---|
| Websites that read from PocketOrganizer, and sends recorded by themselves | Phase 4 |
| Webhooks, so that other tools can post something when it is due | Phase 4 |
| Calendar links for Google, Apple and Outlook, and calendar files | Phase 4 |
| Collections of Markdown files, and keeping a folder in step | Phase 3 |
| Running on your own computer | Phase 4 |
| A list shown as a calendar | Later, if people ask for it |
| Reminders by email | Later |

In phase 2, PocketOrganizer keeps the plan and the record, and **a person does the posting**. When a planned time passes, the cell says it is due. Nothing goes out by itself.

## Keeping it light

Most of this phase adds little to memory or to what people download. The risk is more code to look after, and more on screen. Five rules:

1. **One way to translate.** Every kind of text uses the same code to store, find and show its translations. Separate ways for notes, names and fields would be the heaviest thing we could build here.
2. **A short, fixed set of widgets,** half or full width. No free-form grid, no add-ons, and no settings beyond what each one shows. Each loads by itself.
3. **No package for the calendar or for dates.** Browsers know months, weekdays and time zones in every language.
4. **Measure before building.** Finding one month of dates among 10,000 entries is tried first, on both engines, with dates that repeat every year. If it is too slow, dates get a small table of their own.
5. **The first page stays small.** Its scripts may be up to 285 KB compressed, which a test checks. It was 275 KB until step 7, which raised it, saying why. A widget has to load by itself. Writing in several languages, the grid and the full calendar load only when someone opens them.

What we learned from another app's calendar and home screen is in [Calendar and dashboard](reference/calendar-and-dashboard.md).

## Ease of use

Steps 1 to 6 were each tested and walked through, but one part at a time, so nobody looked at the whole entry. On 18 December 2026 we did. A type like the Blog post template, with nine fields, in English and French, going to three channels, measured this in a browser:

| | Then | Aim |
|---|---|---|
| A post in English, on a screen of 1280 × 900 | About 1,870 px tall, two screens | One screen |
| The same post in French | About 2,000 px, with five fields shown again that can't be translated | Only what can be translated, and one line for the rest |
| The post on a phone, 390 px wide | About 1,900 px | About 1,500 px. It was half until 24 December 2026 |
| A new post, before anything is written | Nine empty boxes | Its name, and the names of what can be added |
| Planning it on three channels in two languages | Six dialogs, each opened, filled in, saved and closed | Under ten clicks |
| Adding ten posts with only a name | Ten pages | Ten lines in the list, without leaving it |
| The type, with French names | About 3,150 px, ending with 13 empty boxes | One line that says how many are done |

What was in the way:

- **Every field was an open box of the same weight.** The title looked like the slug, and an empty post was all "Nothing chosen", "yyyy-mm-dd" and "Choose a file".
- **It read like a form, not like the thing.** Nothing at the top said what the post was, how it stood or what it needed. That was spread over the tabs, the grid, the log and "Still empty" beside each field.
- **In French, the five fields that every language shares were shown again** at full width, each saying "The same in every language".
- **Each cell of the grid was a dialog** with about nine controls and a Save button of its own, the only part of the entry that didn't save as it went.
- **Everything was always open:** the full editor of the log, adding a field to this entry with a hint under it, and the short name.
- **Hints explained buttons** that could have said it themselves, such as "For something that the others don't need".

How it is done from now on:

- **The rules are in the spec:** "Each thing is one thing" and "Ease of use" in section 9, and principle 14.
- **Each step names its journeys** before it is built. A journey says who someone is, what they want and what they have, and never where to click. Someone who hasn't seen the code tries it: a person, or an AI assistant with only a browser and the journey. They note what they tried, what they expected and what happened. A separate check through the API confirms the result, because their word isn't proof. A journey passes, passes with friction, or fails, and friction is fixed or written in the step with why it stays.
- **Each step measures the table above again,** and one that makes a number worse says why.
- **A rough version comes first** for a new or changed screen, tried in a browser, wide and on a phone, light and dark. The layouts that were turned down are written in the step, with why. Once approved, what it settled is written down, as in [How an entry and its card look and work](phase-2-ui.md).
- **Pull requests show the screens** that changed, wide and on a phone.

What we learned from another app that reworked its forms the same way is in [Admin interface](reference/admin-interface.md).

## What is ready

| Part | Today |
|---|---|
| Values | Those that vary by language are already stored apart from those that don't, with a marker for each language |
| Fields | Each already knows whether it varies by language. The setting isn't shown yet |
| Formatted text, search text, links, file uses and earlier versions | Each row already names its language |
| The brand | Already has a time zone and a default language |
| Dates | A date with a time keeps its own time zone. A plain day never shifts |

All reading and writing still uses one language, called `main`. Changing that touches saving, lists, search and history, so it is the riskiest part, and comes first.

**History is ready for this.** Each version names its language, and holds every value by the ID of its field, wherever that value is stored. Nothing that was kept before has to be rebuilt. Step 1 says how the languages share it.

## Gaps in the spec, and what we suggest

### Languages

- **Switching Languages on** turns the text that exists into the default language. Switching it off shows only the default language and keeps the rest. Nothing is ever deleted by a switch.
- **Which title a list shows.** The one in the default language. If that is missing, the first language that has one, with its name beside it. A list can be switched to another language.
- **Search looks in every language,** and says which one it found.
- **Any text can have translations, and none has to.** Where one is missing, the default language is shown.

  | Text | How it is translated |
  |---|---|
  | Fields of an entry, including extra ones | Each field has a setting. Formatted and long text start with it on |
  | Names and help of types, fields and options | Beside the original, in the type builder |
  | Names of channels and views | Beside the original |
  | What a file shows, and its name | Beside the original |
  | Notes, remarks and running values | A translation can be added to any of them |
  | Tags | Set the field to vary by language, and each language has its own |

- **Names can be translated as soon as there is a second language,** also for types that have Languages switched off.
- **Choices are stored by ID already,** so translating "News" touches no entry.
- **Starting a translation.** A new language starts empty, with the other text beside it. One button copies that text over to write on top of.
- **Removing a language** hides it and keeps its text, as with fields. Deleting it for good is a second step.
- **Changing the default language** moves no text. It only changes what is shown first.

### The label in a cell

The spec says it is worked out, but not how. The first line that applies wins:

| Label | When |
|---|---|
| Not going | Someone said so, and it was never sent |
| Due since 16 Dec | The planned time has passed |
| Planned 16 Dec | The planned time is ahead |
| Changed since sent | What would go out differs from the last copy |
| Sent 12 Dec | It was sent. "Sent twice, last 13 Dec" after more than one |
| No text yet | The entry has nothing in this language |
| Not planned | Everything else |

- **A hold is added to the label,** as in "Planned 18 Dec, on hold". Something on hold is never called due.
- **Marking something as sent clears its planned time.** Undo brings it back.
- **A plan is a day.** A time can be added, but nobody has to choose one.
- **A missing required field is a warning, not a stop.** It says what is missing, and can be passed, because the record should say what really went out. The send remembers what was missing.

### What an exact copy holds

- All fields of that entry marked as **Shared**, in that language, with the channel's own text if it has one.
- For entries it links to, such as an author, their name and shared fields as they were that day.
- Its files. They stay for as long as the send does.

**Changed since sent** compares exactly that. Changing a private remark, or the log, doesn't set it off.

The setting is called "Shared with websites" in the spec. We suggest **Shared**, because it also decides what is copied, and what someone sees of a linked entry they can't open.

### Who can send

Planning, holding and recording need the permission for it, and the View level for that type. Someone can therefore post things without being able to rewrite them. Text for a channel is writing, so it needs the Edit level.

### The calendar

Light on purpose, in two sizes of the same thing:

- **On the home screen,** a widget with a small month. Days with something on them are marked, and choosing one shows what is on it. Below the month is what comes next.
- **Opened to its full size,** a month with the names of things in it, colored by type, and a list of days beside it. On a phone it is only the list, because a month of small squares can't be read there.

What it shows:

- Each type with Calendar switched on says which of its dates count. Each can have an end and a place, and can repeat every year.
- Planned posts and past sends as well. Anything can be hidden.
- A birthday on 29 February shows on 28 February in other years.
- Plain days stay where they are. A time is shown as the reader's clock has it, and names its own time zone if that is different.
- Only what you can see, as everywhere else. Hidden entries aren't counted either.

A full day says "+3 more", and one request covers about two months at most.

What it leaves to calendar apps: weeks divided into hours, dragging things to another day, invitations and reminders. Choosing something opens its entry, where its date can be changed.

### Several at once

Changing a field, moving to the trash, and marking as sent can be done for up to 100 chosen entries. It checks each entry's permission and version marker, then says which ones didn't change and why. Only fields that every chosen entry has can be changed.

## Database

| Table | Change |
|---|---|
| `languages` | New. Name, code, order, removed |
| `channels` | New. Name, the languages it takes, formatted or plain text, removed. The icon and order planned here were left out in step 4, and each type orders its own channels |
| `types` | The three switches, usual channels, and which of its dates count |
| `releases` | New. Entry, language, channel, going or not, planned day and perhaps a time, hold, the channel's own text, marker |
| `sends` | New. Release, when, who, link, note, the exact copy |
| `send_files` | New. The files in each copy |
| `types`, `channels`, `views`, `files`, `log` | Translations of their text, beside the original |

- **The label is never stored.** Lists work it out in the query, so it can't be out of date.
- **A fingerprint of what would go out** is stored with each language and release. Comparing it with that of the last send shows what changed without reading any text.
- **Channels that have sends can be removed, but not deleted for good,** because the record needs their name.

## Build order

### 1. Languages (done)

The list of languages in the settings, the switch for each type, and the setting for each field, extra ones included. Saving, links, files, search text and history for each language. The first speed test with two languages.

**Done when** switching Languages on and off again leaves every entry exactly as it was, and two people can save different languages of one entry at the same time.

How it works:

- **Each type is written in one language first.** For the types there are now, that is the install's default language, English unless it is changed. Their text stays exactly where it is. Other languages are kept beside it, each on its own.
- **So switching Languages on or off moves nothing.** Switching on shows the other languages, and switching off hides them again. Changing the default language moves nothing either: it decides what is shown first, and which language new types start in.
- **The language a type is written in first can be changed,** as long as it has no text in that other language yet. Someone who has written in French all along, in an install that says English, corrects it once.
- **Changing whether a field varies by language loses nothing.** The first language keeps what it says. What the other languages said is kept, hidden, when the setting is switched off, and comes back when it is switched on again. The title always varies, and a field that keeps every value never does, because its log belongs to the whole entry.
- **Each language has its own history.** The first language keeps its history as it is, together with what all languages share: changing a date while writing French is a change there. A version of another language holds only that language's own text, and going back to it changes nothing else.
- **Each language has its own marker.** Someone writing French and someone writing English don't get in each other's way, unless one of them changes what both share.
- **Languages are a list in the settings,** for people who may change types. The list only shows once there is a second language, or a type uses Languages. Before that, someone adds one from the type, where they switch Languages on.
- **A language is known by its code,** such as `fr` or `pt-BR`. Its name comes from the browser, in the words of the interface, so nothing has to be translated by hand.
- **One language is written at a time in this step.** An entry of such a type shows its languages above its fields, and the one chosen is the one saved. Writing two side by side comes in step 2.
- **The API names the language** with `language`, as in `GET /entries/{id}?language=fr`. Without it, the first language is meant. This is lighter than the separate addresses that the spec planned, and does the same.

**Result:** both hold, on both engines. A test turns Languages on and off around entries with every kind of field, links and files, before and after French was written, and every entry and list reads exactly as before. Two people saved the English and the French of one entry at the same moment, in the tests and in a real browser, and both kept what they wrote. On both engines, 1,281 tests of the rules pass, and they pass on a real PostgreSQL 18 and on Node 24 too. 134 tests pass in a real browser, and 9 of the container. Each new rule was broken on purpose, a few of them two at a time, and the tests noticed every time. The tests found one fault in the rules, a hidden French value that could be searched, and one on the screens, where two languages looked chosen at once. Both are fixed. What the first visit downloads grew from 219.6 KB to 220.3 KB.

Measured on 17 December 2026, on the same laptop, with a French version beside every one of the 10,000 entries. PostgreSQL here is the one built into the tests:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 87 ms | 103 ms | 150 ms |
| Opening an entry in French | 1 ms | 4 ms | 150 ms |
| Slowest search | 170 ms | 203 ms | 600 ms |
| Searching a French word | 158 ms | 150 ms | 600 ms |

Decisions made along the way:

- **A language that nothing was written in yet has no row of its own.** Its part of the marker is 0, and the first save in it makes the row. So adding a language costs nothing until someone writes in it.
- **What a language keeps for a field that stopped varying stays hidden everywhere.** It isn't shown, searched or used for links and files until the field varies again. Deleting the field for good, or changing its kind, reaches these hidden values too.
- **The first language's title decides the entry's address.** Renaming an entry in French leaves its address alone. Renaming it in the first language changes the address, which all languages share, so someone writing French at the same time is asked to look again, as for any shared value.
- **A title may be empty in another language.** The entry is then called by the title of the first language, on its page and in lists.
- **Adding a language from a type adds it for the whole install at once,** because a language belongs to the install, not to one type. The form says so, and the language can be removed in the settings.
- **The language a type is written in first can't be removed from the list,** and the list says which types keep it there.
- **Saving a shared value while writing French goes into the history of the first language,** because that is where everyone else sees it.

Left for later steps:

- **Step 2:** extra fields of a single entry are shared by every language for now. They keep their values inside the entry, and letting them vary touches saving, search, history and adding a field to the whole type, which suits the step that writes two languages side by side.
- **Step 2:** search finds an entry by its French words, but shows it under the title of the first language, without saying that French matched.
- **Step 3:** lists, titles in lists and the names of links stay in the first language.
- **Themes:** a theme can't yet tell fields that look like plain text apart from ordinary ones.

### 2. Writing in two languages (done)

Side by side on a wide screen, one at a time on a phone. Starting a translation, and seeing which languages are missing. Translating everything else in the table above.

**Done when** someone can translate a post without leaving the page, every field shows whether all languages share it, and an entry reads well in both languages, down to its options. Lists follow in step 3, where a list gets its language.

How it works:

- **Every other text is translated in one way,** as rule 1 asks. Whatever has a name or a text keeps `translations` beside it, by language and then by part, such as `{ "fr": { "name": "Chanson" } }`. Types, views, files and notes have a column for it, and fields and options keep theirs with the type's fields. The same code merges, checks and shows them.
- **Sending translations adds to those that are there.** A language that isn't sent stays as it was, also one that was removed from the list, and an empty part takes its translation away. A translation is only refused for a language the place doesn't have.
- **Names are written in the default language,** and translated into the others. Where one is missing, the original is shown.
- **Writing another language shows the first one beside it** on a wide screen, for each field that varies. Fields that all languages share stay as they are, across the page. With three languages or more, any of the others can be the one beside it. A phone shows one at a time, as before.
- **A language that has nothing yet is marked** above the entry, and offers one button that copies the other language's text into every field that is still empty, so that someone writes over it. It saves at once, like any change.
- **An entry says which languages it has text in,** as `translated`. Only text of its own counts: a value that a language kept for a field that no longer varies doesn't.
- **A text field of an entry's own is translated like a name,** beside its value, because it belongs to that one entry. Writing it in another language writes the translation, and the original stays. Other fields of its own are the same in every language. Letting them vary like the type's fields would have touched saving, search, history and adding a field to the whole type, for fields that are never published.
- **A note's translation can only link to what the note does.** Earlier versions of a note keep their translations, like their text.

**Result:** it holds. In a real browser, someone opened an entry in French, saw the English beside each field, started from it and wrote over it, on a wide screen and on a phone. The type, its fields and their options read in French on the entry, and so do a view, a file and a note in their own places. Four new tests in the browser do the same. On both engines, 1,329 tests of the rules pass, on Node 26 and on Node 24, and 1,332 on a real PostgreSQL 18. 138 tests pass in a real browser, and 9 of the container. Each new rule was broken on purpose, 18 of them, and a test noticed every time. The tests found three faults, all fixed: the answer for an entry's own fields left out their translations, a language and its "Not written yet" mark were read out as one word, and an entry could open on an old copy after it was deleted or a version was brought back. What the first visit downloads grew from 220.3 KB to 220.4 KB, because writing beside another language loads only for those who do it.

Measured on 18 December 2026, on the same laptop, with a French version beside every one of the 10,000 entries. PostgreSQL here is the one built into the tests:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 94 ms | 97 ms | 150 ms |
| Opening an entry in French | 1 ms | 4 ms | 150 ms |
| Slowest search | 172 ms | 213 ms | 600 ms |
| Searching a French word | 161 ms | 157 ms | 600 ms |

Decisions made along the way:

- **The button to start from the other language only shows while a language has nothing yet.** Once something is written, copying the rest over it would mix two starts, so each field is copied by hand from beside it.
- **A file's translated name keeps the file's ending,** as its own name does, so `Plage` on `beach.jpg` becomes `Plage.jpg`.
- **A text field of an entry's own shows nothing in a language it wasn't translated into,** like a field that varies. The original is shown under it while writing, as "In English: …".
- **What a translation of a name is checked against is the install's list of languages,** not the type's, because views, files and notes don't belong to one type.

Left for later steps:

- **Step 3:** lists, views and links show names in the default language. A view's translated name is kept, but not yet shown.
- **Step 3:** search doesn't look in translations of names and notes, and still doesn't say which language matched.
- **Step 3:** the history of a translated text field of an entry's own is kept with the first language, with the rest of its own fields.

### 3. Lists and search in several languages (done)

Choosing the language of a list, titles that fall back, filtering by a missing language, and search across all of them.

**Done when** "posts without French" is right, and lists stay within the same time limits as before.

How it works:

- **A list has languages above it,** like an entry, for types written in several. The first is the one the type is written in first, and has none in the address. Another is `?language=fr`, also in the API: `GET /entries?type=…&language=fr`.
- **A list in French reads the French.** Fields that vary show, filter, sort and group by their French values, and an empty one is empty there. Fields that all languages share are the same. Text that an entry has for itself shows its translation.
- **A title falls back.** An entry without a French title yet is called by that of its first language, which the list names beside it, as "in English". The answer says so with `titleIn`. Sorting and filtering by the title go by what is shown.
- **Everything else is called by its French name,** where someone translated it: the type, its fields and options, and its views. Linked entries are called by their French titles, where their type is written in French too.
- **"Written in" is a condition** of such a list, as "Written in is none of French". An entry is written in a language once it has text of its own there, in a field that varies, or in a field it has for itself. This is the same as the tabs of an entry say. The first language always counts.
- **Search looks through every language,** as before, and now also through the translations of notes and the translated names of options. When the words are only in another language, the result quotes that language, names it, and opens the entry in it.
- **The search copies of notes are made again** at the next start, so that notes translated before this step can be found too.

**Result:** it holds. In a real browser, someone read a list in French on a wide screen and on a phone, and by keyboard. They found the songs still without French with "Written in is none of French", sorted and grouped them, and searched for French words. Seven new tests in the browser do the same. On both engines, 1,376 tests of the rules pass, on Node 26 and on Node 24, and 1,379 on a real PostgreSQL 18. 144 tests pass in a real browser, and 9 of the container. Each new rule was broken on purpose. Three breaks went unnoticed at first, hidden by the faults below or by another rule that does the same. After the fixes, five were broken again, and a test noticed each one. The tests found four faults, all fixed: a field of links that varies was sorted and grouped by the links of the first language, an option found by its French name missed entries that had it only in French, a note found by its translation was shown without a quote, and on a phone "in English" was cut off with a long title. A browser test that pressed Enter before a menu appeared, and so failed now and then on GitHub, now waits for it. What the first visit downloads grew from 220.4 KB to 220.6 KB, and with the home screen from 269.5 KB to 269.8 KB.

Measured on 18 December 2026, on the same laptop, with a French version beside every one of the 10,000 entries. PostgreSQL here is the one built into the tests:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 85 ms | 99 ms | 150 ms |
| A list in French, by its title | 28 ms | 28 ms | 150 ms |
| Not written in French | 17 ms | 13 ms | 150 ms |
| Written in French | 25 ms | 27 ms | 150 ms |
| Slowest search | 193 ms | 202 ms | 600 ms |
| Searching a French word | 193 ms | 186 ms | 600 ms |

Decisions made along the way:

- **A list's language is in its address,** not kept for the person, so a link to a French list opens in French for whoever follows it, and the back button goes back to the language before.
- **Only a title falls back.** Other fields that vary stay empty in French until someone writes them, because filling them from English would hide what is still to translate. The title can't be empty, or the row would have nothing to open it by.
- **What French kept for a field that stopped varying doesn't count** towards "Written in", as on the tabs of an entry. It is kept, so that it comes back if the field varies again, but it isn't shown.
- **A field of links that varies sorts and groups by what is linked in the list's language,** and by the titles of those entries in that language where their type has it.
- **An option found by its French name** finds the entries that have it in any language of the place, not only in French, because the name is the same option everywhere.
- **The note under a title in another language sits on a line of its own,** because on a phone a long title is cut short and the note was cut with it.
- **The query file of lists was split in two** before it grew past 600 lines: the parts of a condition and a column now stand alone in `data/find-parts.ts`.

Left for later steps:

- **Later:** a search result is named by its title in the first language, even when it matched in another one. The words it matched are quoted in that language.
- **Later:** translations of a text field of an entry's own can't be searched yet. They show in lists and on the entry.
- **Later:** the history of a translated text field of an entry's own is still kept with the first language, with the rest of its own fields.
- **Later:** the words of the interface, such as the menu and "Last changed", stay in the person's own language in every list. They aren't part of what is written.

### 4. Channels and the grid (done)

Channels in the settings, the usual ones for each type, the grid on an entry, planned days, holds, and text for one channel.

**Done when** every label in the table above appears when it should, and a type without Sending shows none of it.

How it works:

- **Channels are a list of the place,** in the settings, like languages. Each has a name that can be translated, may be limited to some languages, and takes formatted or plain text. The list only shows once a type has Sending, or there is a channel. A channel that is removed keeps everything, hidden, and can be brought back. Channels have no icon: their name is enough in a grid. (Replaced on 25 December 2026: from step 3 of phase 4, a channel has an icon beside its name, never in its place.)
- **A type with Sending has its usual channels,** in the order its grid shows them. Changing them needs the permission to change types, like the rest of a type.
- **A channel added to a type is for entries added from then on,** with an offer to take in the earlier ones too. So 300 old posts don't all become "Not planned" on a new channel. The type remembers from when each channel counts, and the API says so.
- **The grid** is on each entry of such a type: a row for each language, or one row without Languages, and a column for each channel. An entry also shows a channel it has anything for, even one the type no longer has. Another channel can be added to one entry from its grid. A cell for a language its channel doesn't take is left empty.
- **A cell is a release.** It holds whether it goes at all, a planned day with a time if wanted, a hold, and text of its own for that channel. Nothing is stored for a cell until someone changes it. Each saves by itself, at once, with its own marker, so two people can plan two cells at the same time.
- **A plan is a day in the place's time zone,** or a moment when it has a time. A day is due once it starts.
- **The label** is worked out from these, by the table above, in one function that the server and the interface share. "Sent" and "Changed since sent" need sends, which come in step 5. Until then no cell says them.
- **Planning, holding and "Not going"** need the new permission "Plan, hold and record sends", and the View level for that type. The text for a channel is writing, so it needs the Edit level. Owners, Admins and Editors have the new permission, also those who are there already. It is only shown on a person's page once a type has Sending.
- **A restored entry** has its planned days cleared, so nothing goes out by surprise. Deleting an entry for good deletes its releases.
- **Changes are recorded:** channels with the other settings, and releases with the entry they belong to.
- **The API:** `/channels` to read, add and change them, `GET /entries/{id}/releases` for the grid, and `PATCH /entries/{id}/releases/{language}/{channel}` to change one cell. Types say whether they send, and their channels.
- **The grid loads by itself,** only for types with Sending.

**Result:** it holds. In a real browser, someone added channels from the type builder and in the settings, planned, held and canceled cells in two languages, and saw each label appear when it should, on a wide screen, on a phone, in dark mode and by keyboard. A type without Sending showed nothing of it, and neither did a person's page until a type sent. Eight new tests in the browser do the same. On both engines, 1,484 tests of the rules pass, on Node 26 and on Node 24, and 1,487 on a real PostgreSQL 18. 152 tests pass in a real browser, and 9 of the container. Each new rule was broken on purpose, 39 times, and a test noticed each break but two, which changed nothing that can be seen, because the View level is already checked when the entry is opened. The tests found one fault, fixed: saving a type again forgot that a channel was for every entry, and made it count only from that day. A walk through the grid found two things to improve, both done: a cell didn't look like it could be opened, and a name taken by a removed channel was refused without saying why. What the first visit downloads grew from 220.6 KB to 221.6 KB, and with the home screen from 269.8 KB to 270.8 KB, all of it words. The grid itself loads only on entries of a type that sends.

Measured on 18 December 2026, on the same laptop, as in step 3. Lists and search don't read channels yet, so their times are unchanged:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 85 ms | 95 ms | 150 ms |
| Slowest search | 194 ms | 202 ms | 600 ms |

Decisions made along the way:

- **A channel's own text is plain text,** also for a channel that takes formatted text. It is usually short, and formatted text could hold pictures, whose use this text doesn't keep track of. A formatted channel takes the entry's own formatted text when it has none.
- **"Not going" clears the plan,** so that nothing that isn't going can be due.
- **Text of a channel's own counts as text,** so such a cell says "Not planned" even in a language the entry isn't written in yet.
- **The Blog post template leaves Sending off,** as it leaves Languages off. A new type has no channels yet, so its grid would be empty.
- **A cell looks like a button,** with an edge, and "Due" is in bold, because the first walk through the grid didn't show that a cell can be opened.
- **A channel whose name is taken by a removed one** is refused with words that say it can be brought back, rather than made twice.

Left for later steps:

- **Step 5:** "Sent" and "Changed since sent", which need sends.
- **Step 6:** the grid in lists, and filtering by it.
- **Later:** formatting and files in a channel's own text. Its text has no history, and search doesn't look in it.
- **Later:** a planned time keeps the day it fell on in the place's time zone when it was planned. If the place moves to another time zone, that day isn't worked out again.

### 5. Sends (done)

Mark as sent, with undo. The exact copy with its files, sending again, correcting and removing. Copy for posting. The Shared setting.

**Done when** an old send still shows exactly what went out, after the entry, its pictures and its author have all changed.

How it works:

- **Each field can be Shared.** That decides what goes out with a send. A new field of a type with Sending starts shared, apart from email and phone, and one of any other type doesn't. Switching Sending on shares the fields of a type that shares none yet. The setting is only shown once a type of the place sends.
- **Mark sent** adds a send for right now, from the cell's dialog. It can say another time, a link to the post and a note. It clears the cell's plan, and the send remembers that plan.
- **A missing required field is a warning.** Marking sent says which ones are empty in that language, and can then be done anyway. The send remembers what was missing.
- **The exact copy** holds the shared fields of the entry in that language, as they were, with their names and the options they used. It holds the channel's own text if it has one, the title and shared fields of the entries it links to, and what is known about its files. A linked entry whose type shares nothing is only "a private entry".
- **Its files are kept** for as long as the send is, even after they leave the entry. Someone who can delete for good can still remove one, and the copy then says it was removed.
- **"Changed since sent"** compares a fingerprint of the entry's own shared values in that language, with the channel's own text, to the one the last send stored. What linked entries say isn't part of it, so changing an author doesn't change 300 posts. Renaming an option or a file doesn't either.
- **The label** gains "Sent 12 Dec", "Sent twice, last 13 Dec" and "Changed since sent", in the order of the table above. Something that isn't going but was sent says when it was sent.
- **The cell's dialog** shows every send, the newest first, with what went out. Those who may plan can correct when, the link and the note of each, or remove it. Undo, just after marking sent, removes it, and removing brings back the plan it cleared if the cell has none since. Those who can only look see the sends too.
- **Copy for posting** copies the channel's own text, or else the shared title, long and formatted texts of that language. A formatted channel gets formatting, and a plain one plain text.
- **Recording, correcting and removing** need the permission to plan, like planning. Each is in the activity log, with the entry.
- **The API:** `GET` and `POST /entries/{id}/releases/{language}/{channel}/sends` read and record sends, `PATCH` and `DELETE /sends/{id}` correct and remove one, and `GET /entries/{id}/releases/{language}/{channel}/post` gives the text to copy. Fields say whether they are shared.

**Result:** it holds. In a real browser, someone marked a post sent, with a picture in its text, a picture field and an author, then changed the text, replaced the picture and renamed the author: "What went out" still showed the old text, both old pictures and the author's old name, and nothing that wasn't shared. They marked sent with a required field empty, undid a send, sent again, corrected the time, link and note of one and removed another, copied with and without formatting, and looked as someone who can only view, on a phone, in dark mode and by keyboard. Ten new tests in the browser do the same. On both engines, 1,567 tests of the rules pass, 83 of them new, on Node 26 and on Node 24, and 1,570 on a real PostgreSQL 18. 162 tests pass in a real browser, and 9 of the container. Each new rule was broken on purpose, ten times, and a test noticed each break. The tests found no fault in the rules. The walk through the dialog found three things, all fixed: the focus was lost after Mark sent by keyboard, the times of sends were shown by another clock than the times typed in, and the sends were below the whole plan. What the first visit downloads grew from 221.6 KB to 222.0 KB, and with the home screen from 270.8 KB to 271.1 KB, all of it words. The rest loads with the grid.

Measured on 18 December 2026, on the same laptop, as in step 3. Lists and search don't read sends yet, so their times are as before:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 90 ms | 98 ms | 150 ms |
| Slowest search | 201 ms | 220 ms | 600 ms |

Decisions made along the way:

- **Undo stays in the cell's dialog:** Mark sent becomes Undo, on the same button, so the focus stays on it. A notice at the bottom of the screen would have been a new part to look after, and harder to reach by keyboard. The dialog stays open, so there is time. On a cell that went out before, the button says "Mark sent again".
- **The sends come right after Mark sent,** above the plan, because the first walk through the dialog had to scroll to find them.
- **Times of sends are shown by the place's clock,** like plans and like the times typed in, so that one moment doesn't read two ways in the same dialog.
- **A file that only a removed send kept** is let go of after the usual wait, like any file that nothing uses any more.
- **Removing a send deletes it.** It was a mistake, so nothing of it is kept but the line in the activity log. Correcting keeps it, with who corrected it and when.
- **Something can't have gone out later than now,** give or take five minutes for clocks that are a little fast. A send in the future would be a plan.
- **Marking sent doesn't change "Goes here".** Something that wasn't going and was sent after all says when it was sent.
- **Those who can only look open a cell that was sent,** to see what went out. Other cells stay plain text for them, as before.
- **A field's Shared setting is only shown once a type of the place sends,** because it is about sending. A type of people has it too then, for what its entries bring along to posts.
- **The copy shows a file as it is described now,** with its picture as it was. What it was called and said then is in the copy, for the API.

Left for later steps:

- **Step 6:** "Sent" and "Changed since sent" in lists, which may need the fingerprint stored with each cell, so that a list doesn't have to work it out for each entry.
- **Step 7:** `/sends`, everything sent across the place by date, which the calendar needs for past sends.
- **Phase 4:** pictures in copied text point to PocketOrganizer, which only those signed in can open. Public addresses for files that went out come with websites that read from it.
- **Later:** the Shared setting deciding what someone sees of a linked entry they can't open. They still see that it is private, as before.

### 6. Sending in lists (done)

The grid in each row, and filtering, sorting and grouping by it.

**Done when** "planned this week on LinkedIn, in French" takes a few clicks, and can be saved as a view.

How it works:

- **Each cell of the grid can be a column.** A list of a type that sends starts with a column for each of its channels, in the language the list is shown in, and each says what that cell says in the grid. The columns of other languages can be chosen too. An entry whose grid doesn't have the channel, because it is older than the channel, says nothing there.
- **A cell is called by its channel and language,** such as "LinkedIn, French", or only "LinkedIn" in a place with one language.
- **Filtering by a cell** asks what it says, with the words of the grid (Due, Planned, Changed since sent, Sent, Not planned, No text yet, Not going), or when it is planned: on, before, after or between days, in the next or the last days, or whether anything is planned. "Planned this week on LinkedIn, in French" is "LinkedIn, French is planned in the next 7 days".
- **Sorting by a cell** puts the soonest plan first. A day without a time comes before the times of that day, and nothing planned comes last.
- **Grouping by a cell** puts together what says the same, in the order of the label, with the entries whose grid doesn't have the channel last.
- **Each cell keeps what its sends come to:** how many, when the last went out, and a fingerprint of what it would send now beside that of the last send. That is worked out again when an entry is saved, a running field gets a value, a field of an entry's own joins its type, a channel's own text changes, or which fields are shared changes. Lists and the grid both read it, so they never disagree, and a list doesn't work it out for each entry.
- **The API:** a shape takes a cell as `channel:<channel ID>:<language code>`, and each entry of a list of a type that sends has its grid.

**Result:** it holds. In a real browser, someone opened a list of posts in French and found what goes out on LinkedIn in French in the next 7 days, in seven clicks and one number, then saved it as a view. They did the same by keyboard, and sorted and grouped by a channel on a wide screen, on a phone and in dark mode. Four new tests in the browser do the same. On both engines, 15 new tests of the rules pass. One checks, for every state, that a list finds what the grid says, and one counts queries: a list of 32 entries takes as many as a list of 2. GitHub runs every test, on Node 24 and 26, on a real PostgreSQL 18, in a browser and in the container, before this reaches `main`. Each new rule was broken on purpose, 14 times, and a test noticed each break. The tests found no fault in the rules. The walk through the lists found four things, all fixed: saving a view went back to the first language, "is planned in the next" was cut off, on a phone a state didn't say which channel it was about, and grouping by a channel offered "First option first". It also found the focus lost after saving a view, and a group called "Doesn't go to Newsletter, English", both fixed. Two browser tests of channels failed when the new ones ran before them, because a channel can only be removed, never deleted. The new tests are now in a file that runs after them. Measured the same way on `main` and on this step, the first visit grew from 227.3 KB to 227.5 KB, and the home screen stays at 274.0 KB of its 275 KB limit. Those figures are higher than the ones given for step 5, which were measured another way and can't be compared with them.

Measured on 18 December 2026, on the same laptop, as in step 3. The 10,000 songs now go to two channels, in English and French:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 87 ms | 101 ms | 150 ms |
| Slowest list by a channel | 39 ms | 40 ms | 150 ms |
| Slowest search | 195 ms | 205 ms | 600 ms |

Decisions made along the way:

- **A cell names its language,** rather than taking the one the list is shown in, so that a view keeps "in French" whatever language it is opened in. The columns a list starts with do follow the language it is shown in.
- **"This week" is "in the next 7 days",** with the tests every day has, rather than a new test for calendar weeks.
- **What a cell says is one filter,** with the same words and order as the grid, rather than one for going, one for planned and one for sent. Something on hold says "Planned", as in the grid.
- **"Changed since sent" is kept with the cell,** as step 5 thought it might need to be. A change that happens elsewhere, such as a linked entry or a file deleted for good, isn't a change until the entry is saved again. The grid reads the same, so it says the same as the list.
- **Sends recorded before this step are counted once,** when the app is updated, and say they haven't changed since.
- **Reading the channels has a file of its own,** apart from the dialog that adds one, so that lists don't load that dialog. That kept the first screen under its limit.
- **On a phone, each state names its channel,** as in "LinkedIn, French: Not planned", because a phone shows no column heads. Other fields say what they are only to screen readers, since their values speak for themselves.
- **Grouped by a cell, the order is "Due first" or "Not going first",** the order of the grid's words, rather than the "First option first" of a field with options.
- **Saving a view keeps the language the list is shown in,** and moves the focus to the view's tab, so that someone using the keyboard goes on from there.
- **The home screen's lists start without the cells,** because there is little room. A view chosen for the home screen can have them, and then each state names its channel there too.

Left for later steps:

- **Step 7:** everything sent across the place by date, which also answers "what went out last week".
- **Later:** filtering by when something was sent, and by what is on hold.
- **Phase 4:** the shorter addresses of the spec, such as `/entries?type=blog-post&language=fr&channel=linkedin&state=to-do`, with those for fields. Until then the API takes the same as a shape.

### 7. Calendar (done)

The speed of finding dates comes first, as in rule 4 of [Keeping it light](#keeping-it-light). Then the switch, choosing dates with an end and a place, dates that repeat every year, the widget and its full size, and the widget for planned posts.

**Done when** a birthday, an event of three days and a planned post show on the right days in both sizes, also for someone in another time zone.

How it works:

- **A type says which of its dates show,** with **On the calendar** beside Languages and Sending. Each date is a field with a day, or a day and time. It can last until another field of the same kind, say where it is with a field of short text, and come back every year. A type has up to 10. They are kept while the calendar is off, and the date of a removed field comes back with it.
- **One address gives what falls on up to 62 days:** the dates, what is planned to go out, and what went out. Past 1,000 things it stops at a whole day, and says which. Times come with two days to spare at each end, because the clock of whoever reads them decides their day.
- **Dates are found where they are kept,** in the values of entries, with one query for every type, rather than in a table of their own. Every-year dates are found by their month and day, then worked out exactly.
- **On the home screen,** the calendar is a small month with a dot on each day that has something. The chosen day shows what is on it, and below that comes what is next, two a day at most. It works by keyboard, and opens to the whole month.
- **The whole month** has the names in each day, in the color of their type, with "+3 more" when a day is full, and a list of the days beside it. On a phone it is only the list. Buttons above it hide a type, what is planned, or what was sent.
- **To send** lists the cells that are planned, with what is due at the top.
- **A new home screen** starts with the calendar when a type is on it, and with To send when a type sends. The menu has a Calendar link once either is so.

**Result:** it holds. In a real browser, a birthday, an event of three days and a planned post were on their days in the widget and the whole month, on a wide screen and a phone, for readers in Paris, Tokyo and Los Angeles. Plain days stayed where they were, and a time moved to the reader's day. A birthday on 29 February was on 28 February 2027 and 29 February 2028. Weeks started on Sunday for American English and Monday for British English. It was used by keyboard alone and in dark mode. 16 new tests in the browser do the same. On both engines, 10 new tests of the rules pass. 12 more check how days are worked out, the dates the builder sends, and what a new home screen starts with. One more counts queries: the calendar and To send take as many for 32 entries as for 2. GitHub runs every test before this reaches `main`. Each new rule was broken on purpose, 21 times in all, and a test noticed each break. The tests found one fault: something every year that lasts longer than a year only showed the time that started last, and now shows each time that is still going. The walk through it found these, all fixed:

- A month that doesn't exist in the address made the screen fail.
- The date of a removed field was lost once the type was saved.
- **Add another date** picked a field that was already where another date ends.
- On a phone, names were squeezed by what was said beside them.
- One full day filled what comes next.
- The year was given for some days and not others.

Removing the field that says where something is took the whole date off the calendar; now only the place goes. Two tests of older installs failed on GitHub, because they didn't undo the calendar's update; they do now. To send first took 140 ms on PostgreSQL, because it worked out the day for each of 3,334 cells; it works it out once now.

The security review found no flaw. It noted two smaller things, both fixed. Someone who may not change types could see, in a type's dates, the ID of a field that was removed, and so learn that there was one. To send counted only the first 1,000 plans before leaving out the ones a person can't see, so it could show too few.

Measured on 19 December 2026, on the same laptop, as in step 3. The 10,000 songs now each have a day that comes every year, and the 20,000 places a day that comes once:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| A month of the calendar | 49 ms | 46 ms | 150 ms |
| Six weeks of the calendar, years ago | 51 ms | 44 ms | 150 ms |
| To send, among 3,334 planned cells | 7 ms | 22 ms | 150 ms |
| Slowest list | 92 ms | 107 ms | 150 ms |
| Slowest search | 200 ms | 213 ms | 600 ms |

Measured the same way on `main` and on this step, the first visit grew from 227.5 KB to 228.4 KB, mostly the new words, which come with the first page. The home screen grew by 0.4 KB. The calendar and To send load by themselves, about 5 KB, only for those who have them. The limit was 275 KB and the home screen was at 274.0 KB, so it is now 285 KB, as the spec says.

Decisions made along the way:

- **No table for dates.** A month among 30,000 entries takes under 90 ms read from where the values are kept, so a table that would have to follow every save isn't needed.
- **Something every year that lasts** is as long each year as the first time. One that lasts longer than a year shows each time that is still going.
- **A time keeps its own clock.** A meeting at 9:00 in Paris every year is at 9:00 in Paris, also after the clocks change. Which day it is on is the reader's, so the server gives two days to spare, and the browser decides.
- **No address for every send by date,** which step 4 planned for the calendar. The calendar's own address gives the sends with the rest, in one request.
- **A removed field keeps its date** with its type, off the calendar until the field is back. A removed end or place leaves the date on the calendar without it.
- **To send and the calendar only count the cells the grid shows:** the languages a channel takes, and channels that weren't removed.
- **A type that only sends** starts the home screen with To send, not the calendar. Arrange can add the calendar, which then shows what is planned and sent.
- **The small month is a table of buttons** with one stop for Tab and arrow keys between days. The whole month's names aren't stops of their own, because the list beside it has the same links, and "+3 more" leads there.
- **What comes next shows two a day,** and says how many more, so that one full day doesn't hide the days after it.
- **The limit of the first page is 285 KB,** because the words of every part come with it. They are a few hundred bytes for each part.

Left for later:

- **Step 11:** templates with the calendar on, for people and events.
- **Phase 4:** links and files for Google, Apple and Outlook calendars.
- **Later, if people ask:** a list shown as a calendar, remembering what the whole month hides, and hiding one channel rather than everything planned.

### 8. Several at once (done)

Duplicating an entry, and changing several from a list. A copy has no log, no history and no sends.

**Done when** changing 100 entries either works or says exactly which ones didn't.

How it works:

- **A list has a box to choose each entry,** and one at the top for all of them that are shown. Shift chooses everything between two. Up to 100 can be chosen.
- **A bar at the bottom** then offers **Change**, **Mark sent** for types that send, **Duplicate** when one is chosen, and **Delete**.
- **Change** sets a field or empties it. Tags, choices and links can also have something added or taken out, which leaves the rest of each entry's list alone.
- **Mark sent** records the same cell of each, such as "LinkedIn, French", each with an exact copy of its own.
- **Afterwards the bar says** how many changed, and names each one that stayed as it was, with why, such as "Someone changed it after the list was shown." The focus goes there. **Undo** follows Delete, and **Mark these sent anyway** follows entries with empty required fields.
- **Duplicate,** on an entry's page or in the bar, opens the copy, which says what it is a copy of for as long as it stays open.
- **The API** has `/entries/{id}/duplicate`, and `/several/change`, `/several/trash`, `/several/restore` and `/several/sent`. Each answers with the entries that changed and, for each one that didn't, the problems it would have had alone.

**Result:** it holds. In a real browser, 100 entries were chosen, three were changed by someone else meanwhile, and a field was then set for all of them: 97 changed, and the bar named exactly the other three, with why. 8 new tests in the browser do this, and also choosing with Shift, adding and taking out a tag, Delete and Undo, Mark sent with an empty required field, Duplicate, everything by keyboard alone, and a phone. On both engines, 11 new tests of the rules pass, among them changing 100 at once. Each new rule was broken on purpose, 21 times in all. One break went unnoticed at first, an answer for entries that all failed for different reasons, and a test now notices it too. The walk through it found these, all fixed:

- Closing a dialog without doing anything put the focus on the empty message, instead of back on the button.
- On a phone, the box that chooses all shown was a stop for Tab that couldn't be seen. The bar has the same button.
- "Recorded 1 as sent" now says "Marked 1 entry as sent".

Two older tests in the browser counted the columns of a list from the start, and now count one further, since the box comes first.

The security review found no flaw. Hidden and missing entries get the same answer, also among the ones that stayed as they were. As a second safeguard, a copy now also checks the place of every row it copies.

Measured on 19 December 2026, on the same laptop, as in step 3:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Changing 100 entries among 10,000 | 50 ms | 190 ms | 1,000 ms |
| Slowest list | 94 ms | 109 ms | 150 ms |
| Slowest search | 202 ms | 202 ms | 600 ms |

The first visit grew from 228.4 KB to 229.0 KB, all of it the new words. The rest loads with the list.

Decisions made along the way:

- **Each entry is saved on its own,** not all or none. Someone who changes 100 shouldn't lose 99 because of one that changed meanwhile, and the answer says which one that was.
- **When none could change, all for the same reason,** the answer is that reason, as for one entry alone. Someone who may only look is told once that they may not, and a wrong value is named once rather than 100 times.
- **Each is changed with the same rules as one alone,** with its history, its log and its marker. Nothing is checked differently for several.
- **Tags are taken out whatever their capitals and accents,** as lists group them. Links to entries the person can't see stay, as they do in one entry.
- **The name, formatted text, files and running fields can't be changed for several.** Every name would be the same, long text isn't written for many at once, and running fields take each value with its date.
- **Mark sent for several takes no link,** since each post has its own.
- **Restoring several takes no marker.** Nothing in the trash can change, and moving to the trash changes the marker, so Undo could not work otherwise.
- **A copy is made inside the database,** from the rows of every language, its texts, words, links and files. Its key is made from its name, such as `hello-2`. Its running fields start from what they say now, as a new entry's do, and the activity says it was added.
- **What stays chosen:** after Change and Mark sent, everything, so another change can follow. After Delete, only what stayed.

Left for later:

- **Phase 4:** a webhook event for each entry that changed, as the spec says.
- **Later, if people ask:** Undo after changing a field or marking several sent (the history keeps each change, and each send can be removed), choosing in the trash to restore or delete several for good, and changing entries of several types at once from search.

### 9. A thing, not a form (done)

Every entry gets its card, and its page becomes the card opened: its face, what is on it and its story, as [SPEC.md](../SPEC.md) says under "Each thing is one thing". This is the biggest change of the phase to what people see. Little that is stored changes: a view keeps its layout, and a single choice field can show as steps. Neither needs an update of the database.

The sizes, states and behavior are in [How an entry and its card look and work](phase-2-ui.md). The items below give the order, and what must hold for the step to be done.

This step and the next were added on 18 December 2026, while step 7 was being built, and come after step 8, which was planned before them. What steps 7 and 8 added is made to fit here: the calendar's dates in the entry and the type builder, and the boxes, the bar and Duplicate of several at once.

In this order:

1. **A rough version** (done). It was made on 18 December 2026, with a post in two languages going to three channels, a goat with a photo and a running weight, and a contact with only short fields, wide and on a phone, light and dark. It was approved on 19 December, and settled these:
   - **The fields are lines under the face,** for every type. A column of them beside the text was tried too. It only helps on a wide screen with a long main text, and it would be a second layout to keep, so it was left out.
   - **Cards are tight:** about 160 px wide, two to a row on a phone, with a picture 3 by 2, the name, one line of summary and one Next line, each cut short with "…" rather than wrapped. A card without a picture shows its type's icon on its color, at the same height as one with a picture.
2. **The card,** one part for the whole app, in three sizes: a row, a tile and the face. Search, links, the lists on the home screen and the calendar's items from step 7 show it. Hovering a link shows the whole card. Every list switches between **Table** and **Cards** above it. Cards are tiles in a grid, with the picture, the summary and the Next line, and they open into the page as rows do. The view's columns make their summary line, and grouping gives each group a heading. The choice is part of a list's shape, so a view and the address keep it. Views saved before are tables. A list that isn't a view remembers the last choice for its type in the browser. On a phone, a table keeps its rows as now, and cards are two to a row. In cards, the box from step 8 that chooses an entry sits on its picture.
3. **One page** to add, read and change an entry. The form for writing and the page for reading become one, and so does the page of something in the trash. A new entry is the same page, empty, with the cursor in its name.
4. **The face,** with the stage and the **Next** line, worked out from what the page already loads.
5. **What is on it:** lines instead of boxes, the names of empty fields to add, and **Add…** for any name. For a type with Sending, a line for each channel with a short menu: Plan…, Mark sent, On hold, Not going, and More. The name of a language plans all its channels at once. A cell's dialog keeps only the channel's own text and its sends, and saves as it goes. Mark sent says what is missing in its notice, beside Undo, instead of asking first as step 5 does, because the Next line has said so all along. The send still remembers what was missing. **Linked from** becomes a line.
6. **The story:** the log, with sends, plans, changes of stage and who changed it when, newest first, and narrowed to one of them as the log is now. A note starts as one line. If this needs a new address that reads them together, it follows the rules for a new address, and reads each kind once per page, never once per item.
7. **Another language:** the same page, with each field that varies beside the first language, and what all languages share in one line. "Start from English" moves into the heading of the column it fills.
8. **The "⋯" menu,** with the history, the short name, Duplicate from step 8, and Delete. Delete moves it to the trash at once.
9. **Undo in a notice,** one part for the whole app, for Delete, Mark sent and removing a field from one entry. Step 5 kept Undo inside the cell's dialog because a notice is harder to reach by keyboard. So the notice has to be as easy to reach as the button that did the work, and a browser test uses it by keyboard alone. The bar of step 8 already says what happened, with Undo after Delete. The notice uses the same words, and is reached the same way.
10. **Themes:** the card and its tile, the face, the lines and the story get names in [themes.md](themes.md). Every name that themes use now is kept, or says what replaces it. This also lets a theme tell fields that look like plain text apart from others, which was left from step 1.

**Done when** a post, a goat and a contact each read as one thing, on one page that is built up without meeting an empty box nobody asked for. The entry reaches its aims in [Ease of use](#ease-of-use): one screen for the post in English, only what can be translated in French, about 1,500 px on a phone, a name and the names of what can be added for a new one, and planning in under ten clicks. These journeys pass:

1. *You run a small animal sanctuary. A goat called Juniper arrived today. She weighs 13.1 kg and limps on her front left leg. Keep track of her.*
2. *You translate for a small museum. The English post "Spring opening hours" is finished. Write its French and leave everything else as it is. The French title is "Horaires de printemps", and its text is "À partir du 1er avril, nous ouvrons à huit heures."*
3. *You look after a museum's social media. Write a short post about the new café, and plan it for LinkedIn tomorrow and for the newsletter on Friday.*
4. *On your phone, you see that Ada's phone number is wrong. It is 020 7946 0018. Fix it.*
5. *You help at an animal sanctuary on Saturdays, and know the animals by sight better than by name. Find the hen and add today's weight: 2.2 kg.* The animals have photos.

#### Opening the home screen with cards (20 December 2026)

The first visit with all four widgets went over the 285 KiB limit when the cards arrived. A home list already has its summary from the columns, so it now looks up only the picture. The widgets still load independently. Arrange loads when pressed. A link starts loading its preview on hover or keyboard focus, and shows the name it already knows while it waits. Even if the preview fails, the link opens.

On a slow connection, replacing Arrange with a message left the keyboard at the top of the page. The button now keeps focus until the controls arrive. Tab moves through the controls and Done brings focus back. If the download fails, the widgets stay usable.

Chrome checked the built app twice with cold caches. The test counts scripts until the network is idle and compresses each with gzip the same way each time. Both visits now fit under 285 KiB.

| Home | With cards before this change | Now |
|---|---:|---:|
| Ordinary first visit | 281.89 KiB | 275.25 KiB |
| A list with an entry, Recent changes, Calendar and To send | 285.62 KiB | 279.83 KiB |

We tried Home, the preview and Arrange at 1280 and 390 px in light and dark. Browser tests cover the first hover and Tab, Escape, the order of the controls, Done, and slow or failed downloads.

The same change, #11, also brought the switch between Table and Cards, the story's address, the Undo notice, and the short menu for each channel. That left the one page for an entry, with its face, its lines and Add…, two languages side by side, the "⋯" menu, the names of parts for themes, how lists start, and the journeys above.

#### Done so far, checked on 22 December 2026

#11 was merged without a security review written down, and its description says no address was added, though it adds two: `GET /entries/{id}/story` and `PATCH /entries/{id}/releases`. Both were read afterwards. The story uses the same rules as the entry, its log and its history, for hidden fields, hidden types and who may open it. Planning several cells together asks for the same permission as planning one, refuses a cell that someone changed meanwhile, and does it all in one transaction. Nothing was found.

#### Result, on 23 December 2026

The rest of the step was built in four parts, in #15, which now holds step 10 too. Everything below works and has tests. The five journeys were tried and [Ease of use](#ease-of-use) was measured again on 23 December, as written below. The full runs on both engines and in the browser passed, and `/security-review` found nothing. A post on a phone was not half as tall, as written below, so the step waited for the maintainer, who made the aim about 1,500 px and marked the step done on 24 December 2026.

What it does now:

- **One page** adds, reads and changes an entry, and shows one in the trash, with Restore at the top. A new entry is the same page, empty, with the cursor in its name. Left with nothing written, it is gone. Left with something written and no name, it asks first, in the app, and "Give it a name" goes back to the name. Leaving with anything not saved yet asks in the app too.
- **The face** has the picture, 104 px wide and 72 px on a phone, the name changed in place, the summary, and the steps of a field marked "Show as steps", which save when pressed. Clicking the picture opens its description. The **Next** band does what each item says: it opens the field that is needed or the date coming soon, opens the menu of the channel that is due, or goes to the language that isn't written yet. A language shows there only when the entry is planned for a channel that takes it. The type's advice is a quiet line under the face, only on a new or empty entry, and only for those who can write.
- **The lines** are up to three columns wide, and one on a phone. A value is text until someone clicks it or presses Enter on it. Enter or leaving saves it, Escape puts it back, and a choice, a date or a toggle saves when it is picked. An empty required field is a line marked **Needed**. An empty optional one is a button, such as **+ Arrived**. **Add…** offers the type's other empty fields by name, and a field for this entry only, marked "only here", whose kind is guessed from the first value typed and can be changed. A field that keeps every value shows its newest one with its day. Links are chips, and their search offers "New person: Ada" even when something else matches, unless one is called exactly that. Choosing it adds Ada at once, with Undo. Long texts follow the lines with their names, and the main text, which has none, is always there for those who can write.
- **Where it goes** has a line for each channel, with a button that says how it stands. It opens a short menu: Today, Tomorrow, the next Friday and Monday, Another day or time…, Mark sent, On hold, Not going, and "Text and what went out…". The name of a language plans all its channels at once, and **All languages** shows the whole grid, where each row and column plans its cells too. Mark sent happens at once, and its notice names the empty fields beside Undo.
- **Another language** sits beside the first on a wide screen, which stays muted to read. "Start from English" is in the heading, until the language has been started. Fields that every language shares are one sentence, such as "Born is the same in every language.", with a link to change them in English. On a phone each pair stacks, the language being written first, with "In English: …" under it.
- **The story** is one timeline, newest first, with the day, a colored mark for each kind, and who did it. It narrows to All, Notes, each field that keeps every value, Where it went and Changes. Changes by the same person on the same day, one after another, are one item, such as "Changed Enclosure and Vet". It says when the entry was added. The note box starts as one line: Enter adds the note, and Shift and Enter start a new line. The "Added by" and "Changed by" lines at the foot are gone.
- **The "⋯" menu** has the earlier versions, the short name, Duplicate and Delete. Delete moves it to the trash at once and goes back to the list, and the notice says if anything links to it, with Undo. Download as a file waits for phase 3, as [How an entry and its card look and work](phase-2-ui.md) says.
- **Undo** is in the one notice: after Delete, Mark sent, planning several channels, Not going, removing a field of one entry, and adding "New person: Ada". The notice takes the focus, unless someone is writing. Ctrl or Cmd and Z also undoes, except in something being written, where it belongs to the text.
- **Looking only** gives the same page and card, with no editors, no "+ Name", no Add… and no note box. Steps can't be pressed, Next is plain text, and how each channel stands is words, apart from a channel that was sent, which still opens what went out.
- **Themes** can name the face, the lines, Add…, where it goes, the pairs and the story. They are in [themes.md](themes.md), and no name that themes used was removed. Those that changed say what replaces them, such as the notice, which was a `bar` panel.
- **A list starts as Cards** when one of its type's fields shown in lists holds pictures or files, and as a Table otherwise, then each device keeps the last choice for that type. Saved views keep their layout. In the templates, Person's photo and Event's cover are now shown in lists, so those lists start as cards. Blog post's cover isn't, because posts are compared by channel, which a table does better.

What was checked:

- **New tests:** in the browser, the page itself (9 tests, among them typing straight after Add… while the page is slow and the first save is under way), the story, where it goes, sends, the pairs, how lists start, and the grip of the main text. Tests of the rules cover guessing a field's kind, the days the menu offers, grouping the story, and, on both engines, the story's new filters.
- **Breaking the rules on purpose:** 39 times in all. 30 of them were breaks of the page, its lines, Undo, looking only, where it goes, the pairs, the story and how lists start, run one at a time on 23 December. Three needed a new test first: Ctrl or Cmd and Z in a box being written, the Needed mark, and the grip of the text at rest. Two went unnoticed alone, because each guards the same thing as the other: Shift and Enter in a note is kept from adding it both by the editor and by the note box. Broken together, the test noticed. Every other break was noticed.
- **Text typed straight after Add… was lost on a busy page,** about four runs in six under load. A search opens a frame after its button is pressed, and a closed line gives the focus back a frame later. When frames come late, as while a new entry is first saved, a fast typist had moved on by then, and their next keys went elsewhere. Neither may take the focus now once someone has moved on, and the test that slows the page down fails without either fix.

Decisions made along the way:

- **The main formatted text** is the type's first visible one, with no name above it. It is always there for those who can write, without an edge and with a quiet placeholder. For those who may only look, an empty one doesn't show.
- **A toggle flips when it is clicked,** and saves at once, as a choice does.
- **A line that was emptied stays a line** until the page is left, so nothing jumps away while someone works.
- **A link, a web address, an email and a phone number change through a small button of their own,** named for the field, such as "Change Vet", because clicking the value itself follows it.
- **Leaving the name saves it,** like every other value.
- **Leaving with something unsaved asks in the app,** rather than with the browser's own question, which only closing the tab still uses.
- **Removing a field of one entry that keeps every value asks first** when it has values, because they leave the story with it and Undo couldn't bring them back. Without values it goes at once, with Undo. One that holds links always asks, since some may lead to what this person can't see.
- **Mark sent records it at once,** at the moment it was marked. Another time, a link and a note are added afterwards with Correct, in the channel's own window, so the usual case takes one click.
- **Planning or holding one channel has no notice.** The button's words show the change, and the same menu changes it back.
- **On hold is offered** only when a channel is planned or on hold already, because holding something unplanned changes nothing.
- **Planning every channel at once leaves alone** what was sent already or isn't going, and its notice says so, such as "Blog was sent already."
- **The channel's window keeps the text to copy,** beside its own text and what went out, because it is about what goes out. The plan's "More" became "Text and what went out…", which says where it leads. On 23 December, the word review renamed "Copy for posting" to "Text to copy".
- **The first language is always the one beside.** The chooser for which one sits beside is gone, as [How an entry and its card look and work](phase-2-ui.md) says.
- **Sends and plans in the story go by the place's clock,** as the grid does since step 5, and so do Today and Yesterday beside them. The story showed a send a day apart from the grid before.
- **The story's address takes `went` and `changes`,** each of which covers two kinds, so the filters need no address of their own.
- **Changes are joined into one item in the browser,** from what the page has loaded.
- **What is planned stays at the top of the story,** at its planned day, so what is coming is seen first.
- **The grip that moves parts of the main text** shows only while the text is pointed at or written in, so a text at rest reads as text.

**The journeys,** tried on 23 December by an AI assistant with only a browser and the journey, each on a copy of the app of its own, and checked afterwards through the API. All five passed, with friction:

1. Juniper arrives: about 12 clicks and 55 keys.
2. The French of a post: about 6 clicks.
3. A post about the new café: about 7 clicks, 3 of them on parts that do nothing.
4. Ada's phone number, on a phone: about 9 taps and 40 keys.
5. The hen, by sight: 5 clicks.

What they found, now fixed:

- **A one-line value that opened selected nothing,** so what was typed went after the old value, and a phone has no quick way to select it all. A one-line value, the name too, now selects its whole text when it opens for changing.
- **"Saved" showed before anything was changed.** It now shows only after something was saved on this visit, and then fades.
- **"Added" moved above the note and the weight** once the day she arrived was set, because a change soon after adding is part of the same version, and the story took the time it ended. The story now says the entry was added when it was.
- **Older readings said "written down today"** under their own days. The story now says when a reading was written down only when that was another day, such as "Robin Hale wrote it down on 23 Dec".
- **"+ Photo" opened a line with "Choose a file",** one more click, and the lines below jumped as it opened. It now opens the file picker at once, and the line arrives with the file. The description that follows says it is optional: "What it shows, if you like".
- **The language switch moved,** so French stood in another place on each side and a second click missed. On a wide screen it now stays in the middle. The ring beside a language that isn't written yet had no words. It fills as far as the language is written, and says so to screen readers and when pointed at, such as "French: 2 of 4 written".
- **A copy of a newsletter that went out said "Out".** A copy now goes back to the first step, as decided on 23 December.
- **"Add as empty" in a reading's form was unclear.** It is now "Clear Medication", or whatever the field is called.
- **Home's Recent changes were cut short on a phone,** as "Robin Hale adde…". They wrap now.
- **A list with nothing changed offered "Undo changes" and "Save as a new view",** because the choice between Table and Cards counted as a change. Outside a view, that choice is what the device keeps, so it doesn't count any more.

Found by the tests and the walks of step 10 at the same time, now fixed:

- **What was typed while a new entry was first saved could be lost,** about one run in three. Since step 10, going to an entry's address fetches it before its page shows, so that a row can grow into it. A new entry goes to its own address when it is first saved, so its page was fetched and drawn again, and what was typed meanwhile went with the old one. A new entry's page now stays as it is, and a test that slows the fetch fails without the fix.
- **A day being changed was too narrow** for its box and Today side by side, on a wide screen. Its line took the whole row while it was changed, as a date with a time already did, which moved the lines after it to another row. Then it stayed in its column, where its day, time and zone each took a row of their own, and the lines below moved down as they came. Since 24 December, a date being changed lies over the lines beside it, as wide as its day, time and zone on one row, and holds its place and height, so nothing moves.
- **The story said "Yesterday" for what went out two days before,** in the evening for someone west of the place. The day of a send goes by the place's clock, but today and yesterday went by the reader's. Both go by the place's now, and the test fixes the reader's clock in the evening, so that it holds at any hour.

**Ease of use,** measured again on 23 December, with a post as the Blog post template makes it, in English and French, going to three channels:

| | 18 December | 23 December | Aim |
|---|---|---|---|
| A post in English, on a screen of 1280 × 900 | About 1,870 px | 1,049 px. Everything above the story ends at about 770 px | One screen: met |
| The same post in French | About 2,000 px | 1,031 px. The six shared fields are one sentence: "Slug, Category, Tags, Author, Date, and Cover image are the same in every language." | Met |
| The post on a phone, 390 px wide | About 1,900 px | 1,496 px, or 79%. 1,575 px in French | Half: not met, see below. About 1,500 px since 24 December |
| A new post, before anything is written | Nine empty boxes | The title, the main text, and the names Slug, Category, Tags, Author, Date, Cover image, Summary and Add… | Met |
| Planning it on three channels in two languages | Six dialogs | 5 clicks: English, Tomorrow, All languages, French, Tomorrow | Met |
| Adding ten posts with only a name | Ten pages | One click on the line, then each name and Enter, without leaving the list | Met |
| The type, with French names | About 3,150 px | 1,527 px, ending in one line, "Names in French: 0 of 14" | Met |

**A list of 50 photo cards,** each a photo of 2000 × 1500 of about 878 KB, loads pictures only as they come near. On a phone the first visit loaded 20 of them, 16.2 MB, and the other 30 only when scrolled to. On a wide screen it loaded all 50, 44.9 MB, because the whole list is about 2,200 px tall, and Chrome loads a picture once it is within about 1,250 to 2,500 px of the screen. Cards show the photo itself, because smaller copies are not part of this phase, as [How an entry and its card look and work](phase-2-ui.md) says.

What still gets in the way:

- **The limp had no field,** so writing it as a note was a guess, though a good one. The type was made that way for the journey. A note is where something said once goes, and Add… makes a field of this entry only for anything that should be kept.
- **A new animal says "Enclosure is needed" at once,** in Next and as a line marked Needed, which reads as a task nobody set. Enclosure is required in that type, so this is on purpose: a required field says it is missing from the start, rather than once it is too late.
- **The Next band pushes Where it goes down** by about 68 px when it first appears, after the first plan, so the next click there can miss. Next is about the whole entry, so it stays at the top, and keeping room for it would be an empty box on every entry with nothing to do.
- **In Cards, the preview of a card covers the next row** while the pointer rests on it. It is the same preview as for a link everywhere, and it goes as soon as the pointer moves on, or with Escape.
- **On a phone, the post is 79% as tall, not half,** which is why the aim became about 1,500 px on 24 December 2026. What is left is what it holds: nine short values, one under another, its text, about 330 px, and its story, about 220 px. Two values to a row would cut most of them short, and hiding some would go against a page that grows as the thing does.

Left for later:

- **A change made within 30 minutes of adding** shows as part of "Added", not as a change of its own, because one version is kept for each sitting, as [SPEC.md](../SPEC.md) and [phase 1](phase-1.md) say.
- **Smaller copies of pictures** for cards and the face, so that a list of photos loads less: 50 cards loaded 44.9 MB on a wide screen. [How an entry and its card look and work](phase-2-ui.md) leaves them out of this phase. This is a suggestion for phase 3, for the maintainer to decide.
- **The server could keep a field's values when it is removed from one entry,** so that Undo works there too. Until then it asks first, as above. It would change what is stored, so it waits.
- **Someone who may only look sees only the name** of an empty pair in another language.
- **When two people change a field of one entry in a pair at once,** the question which to keep shows the value as it is stored, not as the field shows it.
- **Changes are joined only within a page of the story,** so two on either side of "Show more" stay apart.
- **The full moment of an item in the story** shows only when it is pointed at, not by keyboard.
- **Escape on an End that began from its Start** saves nothing, but leaves an empty End line on the page until it is left, as every line that was seen stays.

### 10. Fewer steps (done)

Lists, the home screen and the type builder, the same way as the entry.

These keep the one card and the one page of step 9, as [How an entry and its card look and work](phase-2-ui.md) says, rather than adding other designs for lists or entries.

- **One line to add,** at the top of every list and every list on the home screen: a name and Enter add the entry, and the line is ready for the next. In a link, typing a name that doesn't exist yet offers to add it, as "New person: Ada". The Add button stays, for someone who wants the whole page.
- **The same thing when it moves.** Choosing a row grows it into the page, and going back shrinks it into the row, with the browser's own view transitions and no package. Space on a row shows its card. Nothing moves for those whose device asks for less movement.
- **Changing one value where it shows.** A choice, a toggle, a date or a cell of the grid can be changed in a list without opening the entry. It saves with the entry's version marker, as on the page.
- **Throwing things at it.** A picture, a file or a web address dropped or pasted on the page goes where it fits, and asks when there is more than one place.
- **The type builder** keeps its fields first. The switches are lines that say how they stand when closed, such as "English and French" or "Blog, LinkedIn, Newsletter". Names in other languages are one line, such as "Names in French: 0 of 13", that opens their list. Delete is in a "⋯" menu, and a button shows the page of an empty entry.

**Done when** ten entries with only a name take ten lines in their list, and these journeys pass:

1. *You just copied 20 houseplants from a notebook into a list. Add them, then mark the five on the kitchen windowsill as needing a bigger pot. Your plants already have a "Needs a bigger pot" field.*
2. *Last week's newsletter is a good start for this week's. Make this week's, called "Winter hours", and plan it for the newsletter on Friday.*
3. *You took a photo of Juniper the goat this morning. Put it on her page.*
4. *Every post of this week goes out on LinkedIn on Thursday, in English and in French. Plan them all.*

#### Result, on 23 December 2026

Step 10 was built beside step 9, on a branch of its own, and joined it in #15 on 23 December, so the two are checked and finished together. Everything below works and has tests. The four journeys were tried, [Ease of use](#ease-of-use) was measured again, the full runs passed, and `/security-review` read the new addresses and found nothing. The houseplants journey kept rooms in the names, as written below, so the step waited for the maintainer, who marked it done on 24 December 2026, with a line that understands a name and a choice left for later.

What it does now:

- **One line to add** sits at the top of every list and every list on the home screen, as "New song…". Add shows once something is typed. Enter adds the entry, and the line is ready for the next. The Add button stays, for the whole page.
- **The same thing when it moves.** Choosing a row or a card grows it into the face of the entry's page, and going back shrinks it into its row again, with the browser's own view transitions and no package. Nothing moves for those whose device asks for less movement. Coming back to a list, it is where it was from the first moment, with the focus on the entry that was opened.
- **Space on a row or a card** shows its card at once, and Space again closes it.
- **Changing a value where it shows.** A choice, a toggle, a date, or a date with a time, is text in a list until someone reaches for it, then saves with the entry's version marker, as on the page. Fields that keep every value, and entries in the trash, don't change there. A channel's cell is text too, and opens the same short menu as on the entry's page, for those who may plan.
- **Throwing things at it.** A picture, a file or a web address dropped or pasted on an entry's page goes to the field it fits. It asks where when more than one fits, and gets a field of this entry's own when none does. The notice says where it went, with Undo, once it has arrived.
- **Several at once:** **Plan…** in the bar gives the same channel and language of each chosen entry a day, and a time if you like. Mark sent for several happens at once, says which had empty fields, and can be undone. The API has `POST /several/plan` and `POST /several/unsend` for this.
- **The type builder** keeps its fields first. Each other part is one line that says how it stands, such as "English and French" or "Blog, LinkedIn, Newsletter", and opens by itself when something in it is missing. Names in other languages are one line, such as "Names in French: 0 of 13". Delete is in the type's "⋯" menu, which shows only to those who may change the type. It says why it can't be done yet while the type still has entries, and when they are only in the trash. Before a type is saved, **Preview** shows how an entry will look. Once it is saved, **New post**, or whatever it is called, opens a new entry, which is kept only once it has a name. The button was "Try the form" until 23 December 2026.
- **On a phone,** a yes-or-no value in a list says what it is, such as "Live: Yes".
- **The first page** may load up to 290 KB of scripts, up from 285 KB. [SPEC.md](../SPEC.md) says why under "Size budgets": the words of step 10 come with the first page, and so does what lets a row grow into its page.

Decisions made along the way:

- **A toggle flips with one click,** in a list as on the page, and another click puts it back.
- **Planning several is Plan… in the bar,** beside Change, Mark sent and Delete.
- **A field's note in the builder says only what differs from the default,** with the setting's own word, "Shared" or "Not shared".
- **Planning several leaves alone** entries in the trash, those someone changed meanwhile and those that aren't going there, and the bar says why for each.

What still gets in the way, after the walkers tried the four journeys on 23 December:

- **Twenty plants copied from a notebook kept their rooms in their names,** such as "Monstera, living room", because the line to add takes a name alone. That is on purpose: it is the quickest way to make many entries, and a room is filled in afterwards by choosing the plants of one room and changing them together.
- **The bar still says "5 chosen" after a change,** on purpose, so that a second change can follow without choosing again. What happened is said above it, and **Choose none** ends it.
- **Mark sent stands beside Plan…,** where it is easy to press by mistake. It stays there, because marking several as sent can be undone at once from the bar.

Left for later:

- **Undo after changing a field of several,** as step 8 left it. Undo after marking several sent came with this step.
- **Changing where a date starts on several entries at once** leaves where they end as it was. Those that would then end before they start aren't changed, and the bar says which.
- **Names for themes** for the line that adds entries, a value being changed in a list, and the parts of the builder. Until then a theme reaches them through the names around them, such as `table` and `line`.
- **A line to add that understands a name and a choice,** such as "Monstera, living room", as the notebook in the houseplants journey had. Until then the line takes a name alone.

### 11. Boards (done)

A board is another layout of a saved view, made of the same card and the same actions on entries. It doesn't keep statuses of its own. Its type chooses the single choice field that gives the lanes, a saved view may choose another, and the order of its options is the order of the lanes. The order of the cards is kept for everyone.

It follows [How an entry and its card look and work](phase-2-ui.md): it has no card, status or summary of its own, and a move saves the field the usual way, with history, activity, the warning when someone else changed it, and Undo.

In this order:

1. **A rough version** comes first, with enough entries to show several lanes, an empty value and a long card. It is tried wide and on a phone, in light and dark, by pointer and keyboard.
2. **The board uses the card from step 9.** It never grows a second card or a board-only summary. Choosing a card opens the same entry page, and the view's filters and search still apply.
3. **Moving a card changes its lane field.** Dragging and the keyboard choose the next or previous lane, and a spot in it. The save uses the entry's version marker, writes history and activity, and offers Undo in the same notice as the rest of the app. A move within a lane only arranges the cards, for everyone.
4. **The lanes are quiet when empty.** The option's name is the heading, and entries without one are in **Unassigned**. A card is in one lane only. There are no rules for one lane, no limits on how many it holds, and no special fields.
5. **The board works everywhere the list does.** It respects access, hidden entries, sharing, dark mode, reduced motion, phone width and screen readers. A wide board scrolls by lane without using left or right in names or messages.
6. **A Boards page and a widget, as the calendar has.** The Boards page in the menu gathers every board someone can see, of every type, and shows once there is one. A board can be a widget on the home screen, small, that opens to its full size. Neither has a card or a count of its own, and neither gives away what is hidden.

**Done when** someone can make a board from a type that has a choice field, move entries between stages by pointer and keyboard, open the same entry from a card, and see the change in the entry's story, then find the board on the Boards page and put it on the home screen. These journeys pass:

1. *You are taking three craft projects from an idea to finished. Make a board with Idea, Making and Done, then move each project to the stage it is in.*
2. *You work at an animal sanctuary. On your phone, move Juniper from Needs care to Vet booked with the keyboard, then Undo it.*
3. *You can see a team's projects but not its clients, and some projects are in the trash. Open their board and make sure no client, no project in the trash and no count gives any of them away.* Version 1 can't hide single entries, so this checks what can be hidden: a type someone can't see, and the trash.

The tests check a board with filters, a shared view, an empty lane, a conflict and 10,000 entries without one query per item. Browser journeys cover pointer, keyboard, phone, dark mode, reduced motion and a screen reader's names.

#### Result, on 24 December 2026

The rough version was approved on 24 December. Everything below works and has tests. The three journeys were tried in the real app, wide and on a phone, and [Ease of use](#ease-of-use) was measured again. The full runs pass: 1,878 tests of the rules on both engines, and 275 in a browser. The complete `/security-review` of the pull request found no vulnerabilities, and the five small problems it found are fixed with tests. The maintainer agreed to the choices made while building it on 24 December, and the step was finished that day.

What it does now:

- **The server keeps boards.** `GET /board` gives the first 20 cards of each lane and how many each holds, in one go, and more of one lane on asking. It follows the view's filters, words and language, and its sort, or else the order people arranged. It counts only what the person may see. `POST /types/{id}/boards` makes a board, and `DELETE /types/{id}/boards/{view}` takes it back.
- **The cards keep their order.** `PUT /entries/{id}/place` puts a card after another of its type, or first, and `PATCH /entries/{id}` can take the same `place` with a move to another lane, in one change. Whoever may change the entry may move it. A move within a lane makes no version, story or activity.
- **The type chooses the lanes.** The type builder has a **Boards** line when a type has more than one single choice field, and `lanes` on a type keeps it. Make a board sets its new field there, and its Undo puts the one before back.
- **Board is beside Table and Cards** above the list. When a type has more than one single choice field, **Lanes** shows another for that list, as Filter does, and **Save as a new view** keeps it. **Sort** says **As arranged** on a board without one.
- **A card moves** by dragging it, by holding it on a phone, or by keyboard: Space picks it up, Left and Right choose the lane, Up and Down the spot, Space drops it and Escape puts it back. Shift and an arrow move it at once. A line shows where a dragged card would go. The focus stays on the card, and a screen reader hears where it is, such as "2 of 5 in Needs care". On a board with a sort, Up and Down say that the sort chooses the spot.
- **One notice for the last move,** with Undo, which puts back the card's lane and its spot. A move takes the place of any notice shown, so that Undo is always about the last move, and moving a card back where it started closes it. Ctrl or Cmd and Z do the same, and the notice shows those keys whenever a key did the work, also on a phone.
- **Lanes share the width,** and narrow to 11rem before the board scrolls, so five fit on a wide screen. A long line is cut short rather than widening its lane. On a phone, a card dropped on a lane's name goes there, while the board stays on the lane it came from.
- **When someone else moved it meanwhile,** the card asks which to keep, as a value in a list does.
- **Someone who may only look** sees the board without boxes to choose cards, and Space shows a card.
- **Make a board** shows on Board for a type without a single choice field, to someone who may change the type. It adds the field, saves the board as a view and opens it, with Undo.
- **The Boards page** is in the menu after Calendar, once there is a board someone can see. It shows one board at a time, with a tab for each when there are more, and its address says which. **Add to home** puts it on the home screen, with Undo, and then it says "On your home screen". **New board** chooses a type and opens its list on Board.
- **A board on the home screen** shows up to 3 cards a lane, and how many more there are. Unassigned shows only when it holds a card. Space on a card opens the full board with it picked up, and Shift and an arrow open it with the card already moved. Dragging a card, or holding it on a phone, opens the full board with it picked up, and choosing a lane or its name puts it there. This changed on 25 December 2026, below.
- **The first page** may load up to 300 KB of scripts, up from 290 KB, when a board is on the home screen. [SPEC.md](../SPEC.md) says why under "Size budgets".

**On 25 December 2026,** after the phase, the maintainer decided that cards move on the home screen's board too. What changed:

- **A card on the home screen moves as on the full board,** by dragging, by holding it on a phone, and by keyboard, with the same notice and Undo, and the same question when someone else moved it meanwhile. Someone who may only look still moves nothing, and Space shows a card. A board with a sort of its own follows it there too. The code is the full board's, smaller, rather than a second copy.
- **Open,** in the widget's corner as on the calendar, goes to the full board. The board's name is no longer a link, so that there is one way there, as on the calendar. The keys that move a card show beside Open.
- **A card put below the last card a lane shows,** when the lane holds more, comes right after that card, and stays in sight there once the board is loaded again. Any card moved there stays in sight after the cards the lane shows, until the home screen is opened again. A board on its page does the same past the cards it shows.
- **On a phone,** one lane shows at a time, so while a card is dragged the names of the lanes show over the name of the board, and a card dropped on one goes first in that lane, as on the full board. A card picked up by keyboard shows its keys there too, rather than pushing Open off the screen.
- **A move shows wherever the board does:** another board of the type on the same screen at once, and the full board in another tab when someone goes back to it, as every list does.
- **The full board no longer waits** for a lane to be chosen with "Put it back", since nothing picks a card up for it any more. A click or a tap elsewhere still puts back a card picked up by keyboard, but no longer drops it in the lane clicked, which only that wait needed.
- **The first page** may load up to 310 KB of scripts, up from 300 KB. With every widget it went from 297.6 KB to 305.2 KB, because what moves and saves a card now comes with the board on the home screen. Without a board, it stays at 284.1 KB.

How the decisions were carried out:

- **One Undo takes both back** when it comes within an hour, on your own board: the view goes, and the field too, unless an entry holds a value in it, or ever did, in any language, in the trash or in an earlier version. Then the field is hidden, with its values and its history kept, so nothing written is lost.
- **The type gets back the lanes it had** with that Undo, if that field still shows as a single choice. If it was hidden or deleted meanwhile, the type goes back to its default lanes, so the Undo still works.
- **A saved board whose field was hidden or deleted** takes the lanes of the type until the field is back, so it still opens, for everyone who kept it. Lanes someone sends, to save a view or show a list, are still checked, and a field that doesn't show is refused.
- **Deleting the field of a type's lanes** gives the type its default lanes again, in the same save.
- **An option taken away** puts its cards in Unassigned, and the card still shows the old value.
- **The field that Make a board adds** shows in lists, like any other field.
- **A lane shows 20 cards,** and Show more brings 20 more. The home screen shows 3.
- **A spot is the card it comes after,** or first. Each entry has a place, and a move writes only its own, with a key that sorts between its neighbors' on both engines, so nothing is renumbered and no existing entry needed one. An entry without a place sorts by its ID, which grows with time, so new entries come first.
- **A board still takes the same number of queries** however many cards it has, and the speed test with 10,000 entries passes.

The choices made while building it, which the maintainer agreed to on 24 December 2026, are in the decisions at the end.

**The journeys,** tried on 24 December by AI assistants with only a browser and the journey, each on an install of its own, and checked afterwards through the API:

1. Three craft projects, wide: passed, with 3 clicks and the 3 lanes typed to make the board, and a drag for each project. On a phone in dark mode: passed with friction, with about 11 taps and keys to make the board and a hold and a drag for each project, after 4 taps lost first, as below.
2. Juniper to the vet and back, on a phone with a keyboard: failed at first, because Undo couldn't be reached by keyboard. After the fix below, passed in dark mode: 6 Tabs to Juniper on the home screen, then Space, Right, Space, and ⌘Z.
3. The team's projects, as someone who may only look, wide and on a phone in dark mode: passed with friction, in about 20 clicks and keys each. The lanes held 1, 2, 1, 1 and 1, and every count agreed. No client and no project in the trash was in any answer Kim got, the board, the list or a search. Both walkers noticed "Something you can't see" where a client would be, which step 12 takes away.

What they found, now fixed:

- **Undo couldn't be reached by keyboard on a phone.** The focus stays on a moved card, the notice comes after every card, and it showed its keys only where there is a mouse. It now shows them whenever a key did the work.
- **A move waited behind the notice of Make a board,** so the first two moves said nothing, and Undo would have taken back the board. A move now takes the place of the notice shown.
- **The keys on a phone ran off the screen,** as "Space d…". They take two lines there now.
- **The card shown on pointing or by keyboard kept the lane from before a move,** for up to 30 seconds. Saving a value where it shows now refreshes it, in lists too. It also no longer opens over a card that was just dropped.
- **Lanes grew with a long line,** so only three of five fit on a wide screen, and the others hid at its edge. They share the width now.
- **On a phone, the board followed each card to the lane it was dropped on,** so the next card of the same lane took a tap back. It stays now, as the maintainer agreed.

What still gets in the way:

- **On a phone, nothing says that a card can be held.** One walker chose a card and tried Change first. A hold is how phones move things, and the rough version had no hint for it either, so none was added.
- **Space on the home screen opens the Boards page,** which surprised both walkers of the second journey, though the keys shown there made the next step clear. That is as the maintainer decided on 24 December. Since 25 December, it picks the card up there.
- **The card shown by keyboard covers the cards below it** a moment after a move by keys. Every list shows a card that way since step 9, and on a board Space picks up instead, so the focus is the only way for keys to show one.
- **The counts on the lanes' names stay as they were while a card is held,** and change once it is dropped, because until then nothing has moved.
- **Seen on the way, not part of boards:** "Undo changes" in a list looks like text rather than a button, the Filter panel opens with an empty row, and Change for several says "Any that someone else changed since the list was shown stay as they are", which a walker found clumsy.

**Ease of use,** measured again on 24 December. Step 11's own tasks:

| | Takes |
|---|---|
| Making a board, for a type without a single choice field | 3 clicks, Board, the lanes and Make the board, with each lane's name and Enter |
| Moving a card to another lane | A drag. By keyboard, Space, an arrow and Space, or Shift and an arrow. On a phone, a hold and a drag to a lane's name |
| Moving one from the home screen | The same keys, which open the full board. On a phone, a hold, then a tap on a lane. Since 25 December, the same as on the full board, without leaving the home screen |
| Taking a move back | One click on Undo, or Ctrl or Cmd and Z |

The table above, with the same post: 1,039 px in English on a wide screen, 1,065 px in French, 1,486 px on a phone and 1,600 px in French, a new post with its title, its main text and the names of the rest, planning in 5 clicks, ten posts from one click on the line, and the type at 1,527 px. Boards change none of these screens. The French page is 34 px taller than on 23 December, and on a phone 25 px, because it now shows English beside French, which came to `main` after step 10.

**The first page** loads 284.5 KB of scripts, and 298.1 KB with every widget, of the 300 KB allowed.

Left for later:

- **Links to entries someone can't see** show "Something you can't see" on cards, until step 12 shows nothing there, as decided. Done in step 12.
- **Places that grow long.** A card's place grows by a character about every sixth time a card is put right after the same one. Nothing shortens places yet, which only matters after hundreds of moves into one spot.
- **Names for themes** for the form of Make a board and the Boards page's tabs. Until then a theme reaches them through the parts they are made of, such as `panel` and `chip`.

### 12. Finish (done)

Templates with the new switches, what [How an entry and its card look and work](phase-2-ui.md) asks for, phone layout, boards, keyboard and screen reader checks, the guide, and updating an install from phase 1. Every journey of this phase is tried once more on the finished app, by someone who hasn't seen any of it, and the table in [Ease of use](#ease-of-use) is measured again.

**Also in this step,** decided by the maintainer on 24 December 2026: a link to an entry someone can't see shows nothing, like an empty value, wherever links show, instead of "Private entry", even when some of its fields are Shared. Saving an entry keeps such a link even though the person saving it can't see it, so nothing anyone wrote is lost.

**Still to do,** as of 24 December 2026, once steps 9 to 11 were merged:

- **Links to entries someone can't see** show nothing, as decided above. Done, as below.
- **What the walkers of step 11 met outside boards:** "Undo changes" in a list looks like text rather than a button, the Filter panel opens with an empty row, and a sentence in Change for several reads clumsily. Done, as below.
- **The tests this phase lists that aren't there yet,** such as the browser test of [Ease of use](#ease-of-use) and the two that go all the way through. Done, as below.
- **Keyboard, screen reader, phone and dark mode** on every screen, against [How an entry and its card look and work](phase-2-ui.md). Done, as below.
- **Every journey of the phase,** tried again on the finished app, then the final check from goals alone, wide and on a phone, and the table in [Ease of use](#ease-of-use) measured again. Done, as below.
- **The guide and the README.** Done, as below.

**Done when** the final check below passes.

#### Links to what someone can't see, and three small fixes, on 24 December 2026

What it does now:

- **A link to an entry someone can't see shows nothing,** as if the field were empty, also when the entry has Shared fields. That holds on the entry's page, its lines and its card, in lists and their cells, in search, the hover card, the calendar, boards and the story, in a note's links, in earlier versions and what they changed, and in every answer of the API. Nothing says that it is there: no "Something you can't see", no lock, and no count.
- **Lists treat it as empty too.** "is empty" finds an entry whose only link is hidden, sorting puts it with the empty ones, and grouping puts it under "No Client", or whatever the field is called. Otherwise an order or a filter could tell that something is there.
- **Saving keeps it.** Whatever someone sends for a field, the links in it they can't see stay where they were, each after the link it came after. That holds for changing one entry, changing several at once, adding and taking out, emptying the field, and correcting a note. `other`, which stood for them before, is refused now as a link to something that isn't there.
- **Going back to an earlier version** brings back exactly what it had, also links that the person can't see, and drops those it didn't have.
- **A send's record still shows what went out,** as Shared decides. A linked entry whose type shares nothing reads "A private entry" there, as section 5 of [SPEC.md](../SPEC.md) calls it, rather than "Something you can't see".
- **"Undo changes"** above a list is a button like those beside it.
- **The Filter panel** opens with only a field to choose. Remove and Add a condition show once a field is chosen, and taking the last condition away leaves the field to choose again.
- **Change and Plan for several** say "Entries that someone else changed after you opened this list are left as they are."

Answers that changed: every answer that holds an entry, a note or a version leaves out links to what someone can't see, where it said `other` before. That is `GET /entries`, `GET /entries/{id}`, `GET /board`, `GET /search`, the log, story and history of an entry with each version, and the answers of the addresses that add, change, copy or bring back an entry or a note. Lists that filter, sort or group by a link go by what someone can see. What `PATCH` and `PUT /entries/{id}`, `POST /several/change` and the addresses that add or correct a note keep is above. No address was added.

What was checked: tests of the rules on both engines for what each answer shows, what saving keeps, its order, a field of one link, several at once, notes, going back, and filters, sorting and grouping. In the browser, someone who may only look finds nothing of the link on the page or in the list, someone who may change the entry keeps it when saving, and the Filter panel opens with only a field. The rules were broken on purpose 8 times, and every break was noticed. The screens were looked at wide and on a phone, and in dark mode.

What was suggested while building it, and what was left as it was, the maintainer decided on 24 December 2026, as the table under [Decided](#decided) says. The only change that came of it is in a file's details, below.

#### What the phase still asked for, on 24 December 2026

What it does now:

- **A link field that can only point at types someone can't see** isn't offered to them. They have no "+ Client", Add… doesn't find it, Change for several and the Filter don't list it, and it never says why. Where it shows, it reads as empty. The review of the first part asked for this.
- **The dialog of a channel has one clock.** Its plan, each send, when it was corrected and when it was last changed all go by the place's clock, as step 9 decided for sends. For someone whose own clock is another, each of those times names the zone, such as "Dec 24, 2026, 4:48 PM (Paris time)", and so do the boxes where a time is typed, with "Paris time" beside them. "Last changed" went by the reader's clock before, without saying so.
- **Actions that read as text are buttons now:** Correct and Remove on a send, Change, Remove and Bring back on a channel, Make default and Remove on a language, Cancel the link of a member who forgot their password, and Show more in a lane. A plain button beside a filled one, such as Cancel beside Save, stays plain, because it reads as the lesser choice there.
- **What [How an entry and its card look and work](phase-2-ui.md) asks for and was a little off:** the corners of a card are 11 px and its icon 30 px, cards on a phone are 8 px apart, and a card on a board with nothing to say has no empty line. Two words nobody used any more are gone.

New tests, all in a real browser:

- **Ease of use,** in `whole-way.spec.ts`, makes a post as the Blog post template does, in English and French, going to three channels, and fails once one of its numbers passes its aim. Everything above the story fits one screen of 1280 × 900, in English and in French, French shows the shared fields as one sentence, the phone is under 1,650 px, and planning it on three channels in two languages takes at most 9 clicks. It measured 716 px and 783 px above the story, 1,486 px on a phone and 5 clicks.
- **Two that go all the way through,** in the same file. Someone adds a post from its list, gives it a picture, sees French marked as not written, writes it, plans both channels, holds one, marks the other sent, changes the text, sees that channel changed since it was sent, and finds what went out with the old text and the picture. Someone adds Ada from her list, gives her a birthday, finds it on the calendar of the home screen, opens the month and goes back to her. Each is checked through the API.
- **The access sweep** now covers the screens of this phase too, in `sent-access.spec.ts`: the calendar, the grid, its menu, planning another day, what went out while it is corrected, an entry in French, a list as cards and in French, the hover card, changing and marking several, and the settings and the type with languages and channels. None has a fault, in light or dark, and none scrolls sideways at 320 px. Boards join the check at 320 px.
- **The one clock,** read from Halifax and from Paris, and **a link field that can't be filled,** which nothing offers.

Answers that changed: none. No address was added.

What was checked: in a real browser, the new tests and those of the parts that changed. What is offered for a link field that can't be filled, and the clock of the dialog, were broken on purpose 5 times, and a test noticed each break.

What was suggested while building it, the clock, the aim for the phone and whether every notice takes the place of the one shown, the maintainer decided on 24 December 2026, as below.

[How an entry and its card look and work](phase-2-ui.md) now says that **Unassigned** stays on a board until someone leaves it, as the approved rough version settled and the code does. It said "only while it holds something".

#### What the maintainer decided, on 24 December 2026

The open points of the parts above were decided on 24 December 2026, as the table under [Decided](#decided) says. What changed with them:

- **A new notice takes the place of the one shown,** so that Undo, and Ctrl or Cmd and Z, are always about the last thing done. A notice waited for the one shown before, unless it was a move on a board. Right after a plan, Mark sent's notice now shows at once, and its Undo takes back the send.
- **A file's details name and count only the entries someone can see that use it.** "It is also used somewhere you can't see" is gone. Someone who sees none of them reads what they would read if nothing used it.
- **Plans and sends go by the place's clock,** as the part above built it, which section 20 of [SPEC.md](../SPEC.md) now says too.
- **The aim for a post on a phone is about 1,500 px,** in [Ease of use](#ease-of-use). The browser test still fails past 1,650 px.
- **Steps 9 and 10 are done.** A line that understands a name and a choice, as "Monstera, living room", is left for later in step 10.

New tests: in a real browser, a post planned with "Plan every channel" and marked sent right after. The notice of the send shows within a moment, in place of the plan's, and Undo takes back the send and leaves the plan, once by its button and once by Ctrl or Cmd and Z. Of the rules, on both engines: a file that someone uses where another person can't see reads to that person exactly as it did before.

Answers that changed: `GET /files/{id}` and `PATCH /files/{id}` no longer have `elsewhere`, so the test that updates an install from phase 1 leaves it out of the answers it recorded, as one of the differences made on purpose. No address was added.

#### Every journey again, and the final check, on 24 December 2026

Each journey was tried on a fresh install of the finished app by an AI assistant with only a browser and the journey, and checked through the API afterwards. That is the 12 in `test/journeys/`, those of step 11 on a phone as well, in dark mode, and three that were written only in this plan, for steps 1, 3 to 6 and 8. The browser was a headless Chrome, which never shows the list of a select in a picture, so the walkers were told its options in words, as they would see them.

| Journey | Result | What it took, and what got in the way |
|---|---|---|
| 9.1 Juniper arrives | Passed | About 7 clicks |
| 9.2 The French of a post | Passed | About 12 actions |
| 9.3 A post about the café | Passed with friction | The Next band pushed Where it goes down, and a click missed |
| 9.4 Ada's phone number, on a phone | Passed | 3 taps |
| 9.5 The hen, by sight | Passed | About 5 clicks |
| 10.1 Twenty houseplants | Failed | "Snake plant, bedroom" kept its room in the name, as step 10 leaves for later. A click on an empty Room cell opened the plant, fixed below |
| 10.2 This week's newsletter | Passed | Renaming took longer, because the walker was given the keys of another computer to select everything |
| 10.3 Juniper's photo | Passed | 3 clicks |
| 10.4 LinkedIn on Thursday | Passed with friction | About 22 clicks. "English ▾" plans every channel, which reads as if it only chose a language |
| 11.1 Three craft projects, wide and on a phone | Passed | About 10 clicks, and 20 taps. On a phone nothing says that a card is held, then dragged onto a lane's name, and the walker guessed it |
| 11.2 Juniper to the vet, on a phone with a keyboard | Passed | 14 keys |
| 11.3 The team's projects, wide and on a phone | Passed | Nothing showed a client or what is in the trash |
| French put away and brought back (step 1) | Passed with friction | Nothing said that the French was kept when the switch was turned off, or which languages were on when it was turned on again. Fixed below |
| Two lists to keep (steps 3 to 6) | Failed, then passed | A condition went back to "Choose a field" once its value was chosen. Fixed below, then about 16 clicks |
| Everything from the store room (step 8) | Passed | About 55 clicks around the same fault, then about 14. "Choose all shown" chooses the 50 shown, so 78 need Show more first |

The final check, from goals alone, by walkers who hadn't seen the app, each point checked through the API:

| Point | Wide | On a phone | What got in the way |
|---|---|---|---|
| 1. French is missing until it is written | Passed | Passed | Back in English after writing French, the ring said French wasn't written yet. Fixed below |
| 2. Two channels, one held and one sent | Passed | Passed | Both planned the English side only, which the goal allows |
| 3. Which channels have the older text | Passed | Passed | |
| 4. What went out, picture included | Passed | Passed | |
| 5. The calendar on the home screen, then the month | Passed | Passed, in dark mode | Nothing calls the birthday a birthday. Both knew it from the person |
| 6. A type that uses none of this | Passed | Passed, in dark mode | |
| 7. A goat in one line, then built up | Passed | Passed | On the phone, "Clover goat" became her name |
| 8. One card in four places, opened from each | Passed | Passed, in dark mode | Both saw four shapes: a row of the table, a row of search, a link's chip and the calendar's |
| 9. English and French on two channels, in under ten clicks | 11 clicks and 36 keys | About 17 taps and keys | The day was Thursday 31 December, which isn't one of the quick days, so each of the four took "Another day or time…" and a date. With **All languages**, "Plan Blog in every language" does it in 5 clicks and two dates, but neither walker found it |
| 10. A board, a move by keyboard, the card opened, Undo | Passed | Passed | Wide, the card's page still said Vet booked after Undo. Fixed below. A card's box comes before its name, so the first Space chose the card |

Fixed:

- **A condition stays while someone takes their time over it.** Choosing a field, then its value a moment later, took the condition back to "Choose a field" and left the list as it was, whenever the page was drawn again in between, as a click does. It had been so since cards came in step 10. The tests chose both at once, so none noticed.
- **The page of an entry follows Undo of a move on a board.** The notice stays when the card is opened, and its Undo now shows on that page at once. It went on showing the lane it was moved to.
- **Coming back to a language opens on the entry as it is now,** rather than on the copy that was beside the other language, which still said French wasn't written.
- **Turning off Written in several languages says that what is written in French is kept,** and shows again when it is turned on. Turned on, it says which languages entries are written in, beside Add a language, which adds one for every type.
- **An empty value in a list takes its whole cell,** so a click anywhere in it adds a value rather than opening the entry.

What stays, and why:

- **The Next band still pushes Where it goes down** when it first comes, as step 9 says. Four walkers of the final check met it, wide and on a phone. Suggested: when it comes while someone works below it, the page moves with it, so that what is under the pointer stays put.
- **Planning some of the channels for a day that isn't offered** takes, for each, the menu, "Another day or time…" and the date. Suggested: the menu also offers the day the entry is planned for already, so that the other cells take two clicks each.
- **A card on a board on a phone** gives no sign that it can be held and moved. Opening it to change its field works too.
- **On a board, a card's box comes before its name** for the keyboard, as it does on the screen. Space on the box chooses the card, and the hint that Space picks it up shows only on the name.
- **"Choose all shown" chooses what is shown,** 50 at a time. Suggested: when a list holds more, up to the 100 that can be changed at once, it offers to choose them all.
- **Search shows the card as a row,** with no Next line, and a link is a chip that shows the card when pointed at, as [How an entry and its card look and work](phase-2-ui.md) says.
- **A number in a card's summary stands alone,** such as "6" for Serves 6. Suggested: a number without a unit says what it is, as a date does.
- **The calendar names an entry and its day,** not which of its dates it is.

Measured again, with the same post: 1,039 px in English on a wide screen and 1,065 px in French, 1,486 px on a phone and 1,600 px in French, a new post with its title, its main text and the names of the rest, planning on three channels in two languages in 5 clicks, ten posts from one click on the line, and the type at 1,527 px. Nothing changed since step 11.

New tests, in a real browser: a condition chosen at a person's pace, a card moved on a board and undone on its own page, English opened after writing French, the switch of languages turned off and on again, and an empty value clicked anywhere in its cell. Each of the four that fix something wrong failed on the build before its fix, or with its fix broken on purpose.

Answers that changed: the details of a file, `GET /files/{id}` and `PATCH /files/{id}`, which no longer have `elsewhere`, as the maintainer's decisions above say. Nothing else changed in this part, and no address was added.

#### The guide, the README and the screens, on 24 December 2026

- **The guide** says what step 12 changed for people: a link to an entry they can't see shows nothing, Undo always takes back the last thing done, plans and sends go by the place's clock and name it when it isn't theirs, turning languages off keeps what was written in them, and Undo of a move works on the card's page too.
- **The README** already says what phase 2 can do, and step 12 adds nothing it would list.
- **The screens** that changed, wide and on a phone, in light and dark, are kept outside the repository, in `step-12-screens`: a filter with Undo changes, Change for several, a type with languages turned off and on, a post, and what went out by the place's clock.

The full run of the browser tests passed, 286 of them. **The first page** loads 284.5 KB of scripts, and 298.0 KB with every widget, as before.

#### What the full security review found, on 24 December 2026

The complete review of the pull request found nothing that it added. It found older ways round to entries someone can't see, which are this step's subject, and they were fixed here:

- **What is put aside keeps nothing that was refused.** A field sent twice in one change, once by its key and once by its ID, could slip a link to a hidden entry into what was put aside, and going back to it then saved that link unchecked. Now nothing of a field or a field of its own given twice is used, and a link that is refused is never kept, whatever else is fine.
- **The log of a running link field** leaves out a value that leads only to entries someone can't see, as the history does, so its date and who wrote it don't show either. A value that was emptied still shows.
- **Restore is offered only when going back would change what the person can see.** A version that differs from now only in links they can't see reads as what it says now.
- **A note may link to 50 entries,** counted from those that are sent, so the links someone can't see that it keeps never count against them.
- **A file that nothing someone can see uses** says "Nothing you can see uses it. A file that nothing uses is deleted after 30 days.", which holds whether or not something hidden uses it, where it promised before that this file would be deleted.

Answers that changed: `GET /entries/{id}/log` and `GET /entries/{id}/story` leave out such a value of a running link field. `GET /entries/{id}/history/{version}` says `isNow` and `mayRestore` by what the person can see. The addresses that add or change entries refuse a field of its own given twice at `extra.N.id`. The addresses that add or correct a note count only the links sent, and a value of a running link field with more links than that is refused at `value`, where it said `links`. No address was added.

What was checked: a test of each rule on both engines, in `test/server/unseen.test.ts`, and each fix broken on purpose, 7 times in all, with every break noticed. The test that updates an install from phase 1 leaves `elsewhere` out of a file's details, as one more difference made on purpose.

**Done early,** on 19 December 2026, while step 9 began: the parts that steps 9 and 10 don't change. The access sweeps, the two journeys through the whole app, the final check, the guide and the README come after step 12.

- **Templates switch on what suits them.** Person is on the calendar, with the birthday every year. Event is on the calendar, from its start until its end, at its location. Blog post is sent to every channel the place has, in their order, with its fields Shared. It is written in several languages only once the place has a second one, so nobody meets languages they don't use, and its calendar stays off, because planned and sent posts are on the calendar anyway. What each template starts with loads only when someone adds a type.
- **An entry of a type that sends to nowhere** says so, and someone who may change types gets a button, "Choose channels for Blog posts", that leads to the builder.
- **Updating from phase 1** is tested from what phase 1 really stored. Its own code made an install with made-up data and recorded what its API answered, in `test/server/phase-1/`, which says how to make it again. On both engines, the test runs every update of phase 2 on it and compares 42 answers.

**Result so far:** an install made by phase 1 opens after the update with every value, note, link, file and earlier version as it was, on both engines. The only difference is on purpose: owners may also plan, hold and record sends. Since 24 December 2026 there is a second: a link to something someone can't see shows nothing, where phase 1 said `other`. Nothing of phase 2 is switched on, and languages, sending and the calendar work on it straight away. The same was done with real containers, from the image of phase 1 to this one: the update saved a copy of the database first, and nothing was lost. A planned day is due from the first moment of that day where the place is, also on a day whose midnight doesn't exist (Santiago, 6 September 2026) and on a day of 25 hours (Paris, 25 October 2026). 4 new browser tests, 7 tests of the templates, the test of updating and one of the clocks pass. Rules were broken on purpose 15 times, and 14 were noticed. The other, skipping the new search copies, changes nothing that a phase 1 install can hold, and is tested where it was added, in step 3.

Measured on 19 December 2026, on the same laptop, as in step 3. The 10,000 songs, in English and French, now go to four channels:

| | SQLite | PostgreSQL | Limit |
|---|---|---|---|
| Slowest list | 86 ms | 97 ms | 150 ms |
| Slowest list by a channel | 46 ms | 41 ms | 150 ms |
| A month of the calendar | 48 ms | 43 ms | 150 ms |
| To send | 9 ms | 30 ms | 150 ms |
| Slowest search | 196 ms | 199 ms | 600 ms |
| Changing 100 entries | 52 ms | 193 ms | 1,000 ms |

The first visit went from 229.0 KB to 226.4 KB, and with the home screen from 281.6 KB to 279.3 KB, because the templates load only when someone adds a type.

Decisions made along the way:

- **The Blog post template sends.** Step 4 left Sending off, because a new type has no channels yet. The builder now has "Add a channel" right below the switch, and an entry with nowhere to go says how to choose some.
- **The Person template is on the calendar,** with the birthday every year, as step 7 planned. The spec had it off.
- **An update is tested from what the old version stored,** recorded once by its own code, rather than rebuilt by today's code with its tables removed, which can't show whether today's code reads what phase 1 wrote.
- **Asking which fields to share,** when a send links to a type that shares nothing, comes in phase 4 with websites. Until then, such a link goes out as "a private entry", as step 5 decided.
- **No setup wizard.** The spec planned languages and channels as steps of the first run. Setup ends on the home screen, which points to adding a type, and the builder asks for languages and channels where a type needs them. The spec now says so. The first run may still change with the ease of use of steps 9 and 10.

Known limits, chosen on 24 December 2026 by the assistant, as the maintainer left these fixes to it:

- **Changing a file used only where someone can't see** is refused, while whoever added a file may still change it when nothing uses it yet. So they can tell their file is used somewhere hidden. Refusing both would break describing a picture before a new entry has its name, and the words given would be lost.
- **Deleting a file for good is refused when something someone can't see uses it,** with "This is used in something that you can't change.", so that nobody loses what they wrote where the person deleting can't see. That tells them the file is used somewhere hidden. Only people who may "Delete for good" and can't see a private type meet it, and only for a file they can open: one they added, one they were the last to take out, or one used where they can see.
- **Taking out the last link someone can see** from a value of a running link field that also links to an entry they can't see shows them the value empty, and then the value leaves their log, while a value they emptied completely stays there. The hidden link stays, so that nothing anyone wrote is lost.

Left for later:

- **A link inside a text to an entry someone can't see** keeps only its words in what the app gives them, and the link is put back on save while its words are still there. Decided by the maintainer on 24 December 2026, and built in step 1 of [phase 3](phase-3.md) rather than here: what the app gives for a text still holds the hidden entry's ID, and the files of that step need the same fix.

## Tests

As in phase 1, with these added:

- **Updating:** an install from phase 1 opens with every value, note, link and earlier version unchanged.
- **API reference:** every new address is in it, with its shapes.
- **Leaks:** hidden types stay hidden in the calendar, the grid, sends and their files.
- **Time:** days with a change of clocks, 29 February, and people in different time zones.
- **Speed:** 10,000 posts in two languages with four channels. Lists under 150 ms, and a month of the calendar under 150 ms.
- **Browser:** two more tests that go all the way through. Translate, plan, hold and send a post; find a birthday on the calendar.
- **Board:** a saved board moves a card by pointer and keyboard, saves the choice field, records the story, respects access and works on a phone in dark mode.
- **Ease of use:** a browser test measures the post of [Ease of use](#ease-of-use): how tall it is, wide and on a phone, and how many clicks planning it takes. It fails when one goes past its aim, with a margin, as the test of size does.
- **Journeys:** the journeys of each step are kept in `test/journeys/`, one file each, with who someone is, what they want and have, and how to check through the API that it worked. People or assistants try them. The checks on GitHub don't run them.

## Final check

Phase 2 is finished when someone can do all of this using only the interface:

1. Write a post in English and French, and see that French is missing until it is written.
2. Plan it for two channels, put one on hold, and mark the other as sent.
3. Change the text, and see which channels have the older one.
4. Open the send and find exactly what went out, picture included.
5. See a birthday, an event and a planned post in the calendar on the home screen, and open it to a full month.
6. Open a type that uses none of this, and find nothing new in the way.
7. Add a goat from its list in one line, then give it a photo, a weight and a note, on a page that grows as she does.
8. See the same post as the same card in its list, in search, in a link and on the calendar, and open it from each.
9. Plan a post in English and French on two channels in under ten clicks.
10. Make a board from a choice field, move a card to another lane by keyboard, open it, and undo the move.

Someone who hasn't seen the app does all of this from goals alone, wide and on a phone, without being told where to click. What got in their way is fixed, or written in step 12 with why it stays.

## Decided

On 16 December 2026:

| Question | Decision |
|---|---|
| Languages and sending first, or dates? | Languages first |
| Does a missing required field stop a send? | No. It is a warning |
| Can option names and other text be translated? | Yes, any text, from the start of this phase. Names stopped being translated on 25 December 2026, as the end of this page says |
| How do you see what is due? | On the home screen, the calendar and the grid. No reminders by email |
| A calendar screen? | Yes, a light one. It is a widget on the home screen that opens to a full month |
| What is the home screen? | Widgets: lists of your things, the calendar, and whatever else is useful. It starts in step 11 of phase 1 |

On 18 December 2026:

| Question | Decision |
|---|---|
| Does phase 2 stop to make entries easier? | Yes. Steps 9 and 10, after the calendar and several at once, which were planned before them |
| What is an entry? | One thing: a card wherever it shows, and one page to add, read and change it, with its face, what is on it and its story |
| What about empty fields? | They are names to add, not empty boxes. A required one stays a line, and says it is needed |
| How do we know it is easy? | Journeys tried by someone who hasn't seen the code, and numbers that may only grow with a reason |
| Undo, or "Are you sure?" | Undo, in a notice, for whatever can be taken back. It comes back in step 9, after step 5 left it out |

On 19 December 2026:

| Question | Decision |
|---|---|
| Can a list show cards? | Yes, beside the table, with a switch above every list. It comes in step 9, where the card is made, rather than later as the spec first said |
| Where do an entry's fields go? | Lines under the face, for every type. A column beside the text was tried in the rough version and left out |
| How big are cards? | Tight: about 160 px wide, two to a row on a phone, one line each for the summary and what comes next |
| How is the approved rough version carried into the build? | It is written down in [How an entry and its card look and work](phase-2-ui.md): the face, the Next line, the lines, the story, two languages, where it goes, looking only, the sizes of cards and the switch above lists |
| Which choice shows as steps? | A single choice field marked **Show as steps**, which is off at first. A type has one at most, and the order of its options is the order of the steps |

On 22 December 2026:

| Question | Decision |
|---|---|
| Does the board wait for a later phase? | No. It is step 11 of phase 2, after the rest of the new interface and before the phase's final check |
| What makes a lane? | One single choice field. Its options give the order of the lanes, and entries without one are in Unassigned |
| Does a board have its own card or statuses? | No. It uses the one card, and changes the chosen field the usual way, with history, activity and Undo |
| How does a list start? | It switches freely between Table and Cards. A list that isn't a saved view starts as Cards when one of its type's fields shown in lists holds pictures or files, and as a Table otherwise. Each device then remembers the last choice for each type. This replaces "lists start as tables", written earlier in the day |
| What happens when someone leaves a new entry without a name? | If nothing was written, it is gone. If something was written, PocketOrganizer asks first |
| In what order does phase 3 do Markdown? | Managing a collection in the app comes first, then keeping a folder in step, then the local edition. See [phase 3](phase-3.md). The local edition moved to [phase 4](phase-4.md) on 24 December 2026 |

On 23 December 2026, after the maintainer tried an event and asked for a day without a time:

| Question | Decision |
|---|---|
| Can a date and time be a day without a time? | Yes. A day alone is the whole day. It is kept as a date is, has no time zone, and comes before the times of that day. No update of the database is needed |
| How is a date and time filled in? | A day first, then Add time. Only once there is a time do its box and its time zone show. The zone is a chip that names it, such as "Paris time", and opens the list of time zones. Changing it keeps the clock as it was written, and saves at once. Taking the time away takes the zone with it |
| Does a one-day event need its day twice? | No. An empty End stays a name to add. Once added, it starts at the day of its Start, and its time if it has one. Moving the Start moves the End with it, so that it lasts as long |
| Can an End come before its Start? | No. The server refuses it, going by the type's pairs of dates, and only when one of the two is changed, so older entries can still be changed |
| What does a card say while an event goes on? | That it is under way, and until when, from its End. What is coming reads as a fact, such as "Start is today", rather than an instruction |
| In a list, where does the editor of a date and time go? | In its cell, which grows with it, rather than over the next row or cut off by the table |

On 23 December 2026, while finishing step 9:

| Question | Decision |
|---|---|
| Where does a picture or a file go when it is dropped on an entry and no empty field takes it? | Into a field of that entry only, called Picture or Files, as Add… would make one. The spec said a note, but a note can't be a picture on the face or a file in a list. Agreed by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| How does an entry in the trash look? | The same page, with Restore at the top, and not faded, because faded words are harder to read and Restore already says where it is. Agreed by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| Where does a copy start in a field shown as steps? | At the first step, because a copy hasn't been through them. A copy of a newsletter that went out said "Out" before. Every other value is copied as it was. Chosen by the assistant that leads the work, and a suggestion until the maintainer agrees |

On 23 December 2026, from the last pictures of steps 9 and 10:

| Question | Decision |
|---|---|
| What does the story show in another language? | Its own changes, and also changes to what every language shares, such as "Stage changed from Idea to Writing", and when the entry was added. Notes and sends were there already. What the first language changed of its own stays in its own story. Agreed by the maintainer |
| What does a channel with no plan say? | "Not planned". "To do" read like a task. The API and themes still call it `to_do`. Agreed by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| What is the setting called that sends a field along with its entry? | **Shared**, with "Shared" or "Not shared" in a field's note in the builder. "Sent along" was tried on 23 December 2026, because "Not shared" beside "Varies by language" could read as something about languages, and the maintainer kept Shared on 24 December 2026 |
| Where else do boards show? | On a Boards page in the menu, which gathers every board someone can see, of every type, and as a widget on the home screen that opens to its full size, as the calendar does. A board across several types was not chosen, because a board's lanes are the options of one field of one type. Agreed by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |

On 24 December 2026:

| Question | Decision |
|---|---|
| Which spelling? | American, in the interface, the code and these pages, such as "color" and "canceled". British spelling had been used from the start without being decided. What older versions stored as "cancelled" is renamed when an install is updated. Decided by the maintainer |
| Is the rough version of boards right? | Yes. It was tried by three journeys and approved by the maintainer, with the Boards page and the home widget. It is kept in `rough-version-board`, outside the repository, and [How an entry and its card look and work](phase-2-ui.md) says how a board looks |
| What does the home screen's board do when someone tries to move a card? | It opens the full board with that card picked up, as the calendar's month opens to its full size. Two of three testers on a phone tried to move cards on the home screen first, so it has to be quick to get from one to the other. Decided by the maintainer (replaced on 25 December 2026) |
| What does Space do on a board? | It picks a card up, then an arrow chooses the lane and Space drops it, as on other boards. In tables and card lists it shows the whole card, and so it does on a board for someone who may only look. Decided by the maintainer |
| How does a type with no choice field get a board? | Board offers "Make a board", which adds the field and saves the board as a view at once, so it is on the Boards page. One Undo takes both back. For a type that has such a field, Board is a layout like Table and Cards until it is saved as a view. Agreed by the maintainer with the rough version |
| What does a link to an entry someone can't see show? | Nothing, like an empty value, rather than "Private entry", which two testers read as a trace of something hidden. It is a fix of its own, for every place a link shows, not part of boards. Decided by the maintainer |
| Does such a link still show the entry's Shared fields? | No, nothing at all. This replaces the earlier rule of [SPEC.md](../SPEC.md), which showed them, so that nothing hidden is revealed and hidden and missing get the same answer. Shared still decides what goes out when an entry is sent. Decided by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| Is the order of the cards on a board kept? | Yes, one order for each type, shared by everyone and every board of the type. A card dropped at a spot in a lane stays there, and a board's filters only hide cards. Decided by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| Which field gives a board its lanes? | A setting of the type, in the type builder. Every board of the type uses it, unless a saved board chose another field. Nothing about boards is kept on a device. Decided by the maintainer |
| What happens to that order on a board with a sort of its own? | The sort wins. A moved card goes where the sort puts it, and cards don't move within a lane. Without a sort, a board shows the order people arranged. Decided by the maintainer |
| Where do cards that nobody moved go? | **Cards nobody moved stay among the moved ones,** by when they were added, rather than all of them before the moved ones. That way, a card dropped between two that were never moved writes one row, not every card above it. New entries still come first. Suggested while building it, and agreed by the maintainer |
| Where does a card go when it is put first in a lane? | **"First" is just above the first card,** rather than above everything that could ever come, so that entries added later still come before it. Suggested while building it, and agreed by the maintainer |
| When does the type builder show its Boards line? | **The Boards line in the type builder** shows only when a type has two single choice fields or more, because with one there is nothing to choose. Suggested while building it, and agreed by the maintainer |
| Who sees New board? | **New board** shows to someone who may change entries of a type that has a single choice field, or who may change types. Someone who may only look doesn't see it, as in the rough version. Suggested while building it, and agreed by the maintainer |
| What happens to a card picked up by pointer on the home screen? | **A card picked up by pointer on the home screen** waits on the full board for a lane to be chosen, with "Put it back" beside it, because the press that began on the home screen has ended by then. Suggested while building it, and agreed by the maintainer (replaced on 25 December 2026) |
| How wide is a board on the home screen? | **A board on the home screen is as wide as the screen,** because lanes side by side are too narrow in half of it. Suggested while building it, and agreed by the maintainer |
| What happens to the notice shown when a card moves? | **A move takes the place of the notice shown,** while other notices still wait for the one before them. Suggested while building it, and agreed by the maintainer |
| Where is a phone's board after a card is dropped on another lane's name? | **On a phone, the board stays on the lane a card came from** when it is dropped on another lane's name, so that sorting a lane takes one gesture a card. The notice and the count on the name say where it went. Suggested while building it, and agreed by the maintainer |
| A field that holds one link holds one someone can't see. What does choosing another do? | It takes the one chosen. Refusing would say that something is there, and keeping both doesn't fit the field. The earlier version keeps the one before. Decided by the maintainer |
| Does going back to a version keep links someone can't see that were added since? | No. Going back is exact, also for links someone can't see, as it is for everything else. The version before keeps them. Decided by the maintainer |
| Does removing a field of one entry take links someone can't see? | Yes, with the rest of its values, as removing a field always did. Undo brings them back. Decided by the maintainer |
| Is a required link someone can't see Needed? | Yes, to them, as an empty one is, though Mark sent doesn't count it as missing. Decided by the maintainer |
| What does a view say whose filter names something someone can't see? | What it says for something deleted, as section 7 of [SPEC.md](../SPEC.md) asks. Decided by the maintainer |
| Does a file's details say that it is used somewhere someone can't see? | No. They name and count only the entries someone can see. "It is also used somewhere you can't see" revealed that something hidden exists, and the hint beside the description already says that everyone who uses the file sees a change. Decided by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| Which clock do plans and sends go by? | The place's, so that one moment reads the same in the grid, the dialog and the story. For someone whose own clock is another, each names the place's zone, such as "Paris time". Decided by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| Does every new notice take the place of the one shown? | Yes, not only a move on a board, so that Undo, and Ctrl or Cmd and Z, are always about the last thing done. Right after a plan, Mark sent's notice waited up to eight seconds, and Undo meanwhile took back the plan. This replaces the row above about a move. Decided by the maintainer, and in section 20 of [SPEC.md](../SPEC.md) |
| How tall should a post be on a phone? | About 1,500 px, rather than half of the 1,900 px it was, because half would cut its values short or hide some. It measured 1,486 px. The browser test still fails past 1,650 px. Decided by the maintainer |
| Are steps 9 and 10 done? | Yes, as they are. A line that understands a name and a choice, such as "Monstera, living room", is left for later. Decided by the maintainer |
| Are step 12 and phase 2 done? | Yes, as they are, though point 9 of the final check took 11 clicks rather than under ten. The testers' suggestions stay suggestions, for a round of polish after the phase. Decided by the maintainer |

On 25 December 2026, after the phase:

| Question | Decision |
|---|---|
| Which text can be translated? | Only what entries, notes and files say, as section 5 of [SPEC.md](../SPEC.md) says. Types, fields, choices, views and channels have one name. The builder's names in other languages are gone, and so is the name in other languages of a view and of a channel. Decided by the maintainer |
| What happens to names that were translated? | They stay in the database, unread. An update moves those of fields and choices into their type's, because saving a type writes its fields again. Copies of what was sent keep them as they went out. Chosen by the assistant, as the maintainer left the corrections to it, and in section 20 of [SPEC.md](../SPEC.md) |
| Can cards move on the home screen's board? | Yes, by pointer, finger and keyboard, the same as on the full board, with Undo. An Open link in the widget's corner goes to the full board, as on the calendar. This replaces the decision of 24 December 2026 that trying to move a card there opens the full board. Decided by the maintainer |
| Is the name of the home screen's board still a link? | **No, only Open is,** as on the calendar, so that there is one way to the full board and one stop for the keyboard. Suggested while building it, and agreed by the maintainer on 25 December 2026 |
| How does a card reach a lane out of sight on a phone? | **The names of the lanes show over the name of the board while a card is dragged,** and take it, as the names above the full board do. They show only then, so that the home screen stays as it was. Suggested while building it, and agreed by the maintainer on 25 December 2026 |
| Where does a card go when it is dropped below the 3 cards a lane shows? | **Right after the last one,** where the line showed it, and it stays in sight there once the board is loaded again, though the lane shows its first 3 cards. Suggested while building it, and agreed by the maintainer on 25 December 2026 |

On 26 December 2026, after the phase:

| Question | Decision |
|---|---|
| When a field whose kind changed is removed and brought back, does its "(before)" field come back too? | **No, it stays removed** with its values, until someone brings it back from Removed fields itself. Nothing is lost either way, as step 4 of [phase 1](phase-1.md) asks, and only the field someone chose shows. Suggested by the assistant that fixed it, and agreed by the maintainer on 29 December 2026 |
| Does a removed field come back when a change to its type leaves out `hidden`? | **No, a field that is there already stays as it was,** shown or removed, and a new one shows. Before, leaving it out brought a removed field back. The builder always sends it, so only other programs that use the API notice. Suggested by the assistant that fixed it, and agreed by the maintainer on 29 December 2026 |

Left for phase 3:

- **Putting back a change of kind.** Bringing back "Category (before)" adds a second field beside Category, as happened on 25 December 2026, when someone only wanted the old values back. The maintainer decided on 26 December 2026 that more words beside it wouldn't solve that: a type gets a history, where a change of kind is put back together with the values it changed. It is planned on a page of its own.

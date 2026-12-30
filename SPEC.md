# PocketOrganizer specification

Status: draft 8, 22 December 2026. The first version is being built, in the order set out in [docs/phase-1.md](docs/phase-1.md), [docs/phase-2.md](docs/phase-2.md), [docs/phase-3.md](docs/phase-3.md) and [docs/phase-4.md](docs/phase-4.md). Decisions are in section 20.

## 1. What it is

PocketOrganizer is one tidy home for whatever you need to keep track of. You define the kinds of things that exist and what to record about each. They could be contacts, events, blog posts, craft projects, songs or the animals in a sanctuary. It is small, runs on your own server, and has its own lightweight backend built in.

Every kind of thing gets fields, running notes, running fields that remember every past value, links to other things, files, history, search and saved views. Some need more, so these are switched on per type:

- **Languages**, for things written in more than one
- **Sending**, for things that go out to a website or social channel, with a record of each time
- **Calendar**, for things with dates. They show on a light calendar, and can go to the one you already use

The database, sign-in, permissions, file storage, API and webhooks all come in one app that runs as a single container with nothing else to set up, or later on your own computer with no hosting at all. It is MIT licensed and can be fully rebranded. It feels like a tool made for one brand, and can hold several for those who need it.

### The same few parts for everything

No kind of thing is built in. These are examples of what someone might define, not features or templates. Each is made from the same parts: fields, running notes and fields, links, files, views and three switches.

| | Fields | Running notes and fields | Links | Switched on |
|---|---|---|---|---|
| **Contact** | Name, phone, photo | "Owes me a photo" | Events they spoke at | |
| **Craft project** | Stage, due date, photos, pattern | "Ran out of blue yarn" | Who it's for | Calendar |
| **Song** | Key, tempo, lyrics, recording | "Second verse still weak" | Co-writers, album | Sending, once it's released |
| **Sanctuary animal** | Species, arrival date, enclosure | Weight each month, vet visits | Its keeper, its mother | Calendar, for check-ups |
| **Blog post** | Title, body, category | "Waiting on a quote" | Author | Languages, Sending |

That is also what keeps it light. A new kind of thing adds a few rows to the database, never code.

### What makes it different

- **It isn't only for content.** Most CMSes assume everything is heading for a page. Here a contact can simply be a contact, beside the events they spoke at and the posts they wrote.
- **It remembers what went out.** For things you do send, it answers "has the French version gone out on LinkedIn yet, and when?", with a record of every time.
- **It remembers how things change.** Notes and fields can run over time, on anything.
- **It accepts mess.** Any single entry can have its own extra fields without changing the type.
- **Each thing feels like one thing.** It has one card that looks the same wherever it shows, and opening it gives its whole page: its face, what is written on it, and its story. You build it up as you go, instead of filling in a form.

### Not in version 1

- Built-in posting to LinkedIn, Facebook or anywhere else. You, or a tool using the API or webhooks, do the posting; PocketOrganizer records it.
- A full calendar app. Its own calendar is a light one, for seeing what is when.
- Two-way calendar sync. PocketOrganizer feeds your calendar, and changes made there don't come back.
- PostgreSQL, Vercel and managed AWS. They come next, and version 1 is built to allow them.
- A custom domain for each brand.
- Running user-written code or edge functions. The API and webhooks cover this from outside the app.
- Rendering a public website.
- Letting files decide over the database. A folder kept in step with a collection is a copy.
- Real-time collaborative editing.
- High traffic.

## 2. Principles

1. **Tracking comes first.** An entry is something you keep track of. Sending it somewhere is optional.
2. **No feature for just one kind of thing.** If animals need something, it has to be a general part that songs and contacts could use too. Otherwise it stays out.
3. **Only show what's in use.** A type without Sending or Languages shows no trace of them.
4. **Private until shared.** Nothing leaves PocketOrganizer unless someone chose to send or share it.
5. **One app is enough.** Everything lives in one data folder. Outside services are options, never requirements.
6. **No tie to a vendor.** Outside services are reached through common standards: PostgreSQL, S3 storage, SMTP email, iCalendar.
7. **Types are data, not code.** Adding a type or field never needs a developer, a migration or a restart.
8. **Markdown is there for those who want it.** Nobody has to see or type it in the app. A collection can show entries as ordinary Markdown files, for people and AI agents who prefer to work that way.
9. **Nothing lost on the way out.** Exporting and re-importing gives you the same content back.
10. **One brand until you add another.** Nobody with a single brand should notice that more are possible.
11. **No hardcoded brand.** The product name appears only as a default setting.
12. **The admin has no private powers.** It uses the same API everyone else gets, so any content task you can do by clicking, a script can do too.
13. **No tracking of you.** The app contacts nothing outside itself unless you set it up to.
14. **A thing, not a form.** Each entry is one thing, with one card wherever it shows and one page to add, read and change it. It is built up as you go, and keeping track of one more thing takes seconds. Every screen is checked by someone trying to use it (section 9).

## 3. The built-in backend

| Part | Version 1 | Later options |
|---|---|---|
| Database | SQLite, one file | Any PostgreSQL database, by connection URL |
| Files | A folder on disk | S3-compatible storage or Vercel Blob |
| Sign-in and permissions | Included, stored in the same database | Google and single sign-on |
| API and webhooks | Included | |
| Scheduled jobs | A timer inside the app | Any scheduler that can call a protected address |
| Email | Not needed; invitations are links you copy. Any SMTP server can be added | |

### Built to swap databases

Version 1 offers only SQLite. PostgreSQL follows, and people must be able to move in both directions, so these rules apply from the first day:

- Every query is written once, through a library that speaks both engines.
- Nothing depends on a feature only one engine has. Where they behave differently, the app does the work itself. Search, for example, uses a plain copy of the text with accents and capitals removed, so "ete" finds "Été" on either.
- The automated tests run on both engines, even before PostgreSQL is offered.
- Backups don't depend on the engine. Swapping means: back up, change the setting, restore.
- Connections to PostgreSQL switch off its JIT, which compiles long queries before running them. Here that takes longer than the query itself: searching everything took 534 ms with it and 176 ms without.
- PostgreSQL runs several saves at once, and SQLite one at a time. Saves that touch the same file wait for each other. One that it gives up, because two waited for each other, is tried again. Before PostgreSQL is offered, the clean-up of files has to wait for saves too.

### Filtering on anything

People can sort and filter by any field, and fields are defined by users, so ordinary database indexes can't be planned in advance. Values are filtered where they are stored. With 10,000 entries of one type, a whole list takes between 5 and 70 ms on either engine, however it is filtered, sorted or grouped. So no extra index is needed and users have nothing to set up.

### One database per install

All brands share one database. Separation is enforced in three ways:

- Every brand-owned row carries its brand, and the code can only reach content through a handle tied to one brand.
- Database constraints stop a row in one brand from pointing at a row in another.
- Automated tests try to cross brands on every API endpoint.

### Configuration

Everything has a working default in Docker. These settings change it:

| Setting | Default | Use |
|---|---|---|
| `APP_URL` | Not set. Links then use the address you have open | The public address, used in links and sign-in |
| `DATA_DIR` | `/data` | Where the database, uploads and backups live |
| `PORT` | `3000` | The port the app listens on |
| `APP_SECRET` | Generated and saved in the data folder | Protects sessions and stored keys |
| `SETUP_CODE` | Generated and printed in the log | Claims a new install |
| `TRUSTED_PROXIES` | `0` | How many proxies stand in front, so that limits see each visitor's real address |
| `DATABASE_URL` | Not used in version 1 | Reserved for PostgreSQL |

The names don't include the product name, so a rename or rebrand doesn't break existing installs.

### Backup and moving

One command writes the whole install, database and files, to a single archive, and another restores it. It is also how you move between hosts.

- The archive includes everyone's details, password hashes and the app secret, so it must be kept as safe as a password.
- It includes the server's themes too, so that the new copy looks the same.
- After a restore, webhooks are paused until someone turns them back on. Otherwise the old and new copies could both trigger the same posts.

### Stack

| Part | Choice | Why |
|---|---|---|
| Runtime | Node.js 26 LTS, TypeScript; also tested on 24 | The editor and Markdown conversion are JavaScript, so one language covers everything |
| SQLite driver | Built-in `node:sqlite` | Nothing to compile. Node still labels it a release candidate, so it sits behind a thin layer with `better-sqlite3` as the fallback |
| Queries and migrations | Kysely | One set of queries for both engines. Drizzle was rejected: in testing, a failed save on SQLite left half its changes behind |
| Server | Hono | Small, and isn't tied to running in a container, which keeps Vercel open |
| Admin interface | React, built by Vite to static files | Widest pool of open source contributors |
| Interface components | shadcn/ui and Tailwind | Accessible, kept in our own code, easy to theme |
| Text editor | Tiptap | MIT licensed, and works well with React |
| Markdown | mdast libraries | MIT licensed and exact about where each block starts and ends. Tiptap's own converter changed too much in testing (section 9) |
| Sign-in | Better Auth | Runs inside the app and stores users in the same database |
| Validation | Zod | One schema checks forms, the API and imports, and generates the API reference |

Next.js was considered and left out. The app sits behind a login, so its main strengths don't apply, and webhooks need a process that is always running.

### Size budgets

Targets to be checked in CI. They are not measurements.

- Idle memory under 150 MB, comfortable on a 512 MB server
- Image under 250 MB uncompressed
- Ready to serve within 2 seconds of starting
- The first page loads up to 315 KB of scripts, compressed. Everything else loads when it is needed, and a theme doesn't count. It was 275 KB until the calendar: the words for every part, the calendar's among them, come with the first page, and so does the home screen. It was 285 KB until step 10 of phase 2, whose words come with them, and so does what lets a row grow into the page of its entry. It was 290 KB until step 11 of phase 2, when a board can be on the home screen: its cards come with the first visit. It was 300 KB until 25 December 2026, when cards move on the home screen's board: what moves them and saves the move comes with the first visit too. It was 310 KB until step 2 of phase 3, since the words for bringing files in and taking them out come with the first page

## 4. Concepts

Everything uses these:

| Concept | Meaning | Example |
|---|---|---|
| **Type** | A kind of thing you track, with its fields | Person, event, blog post |
| **Field** | One piece of information | Name, start date, category |
| **Entry** | One item of a type | "Sam Lee" |
| **Running note** | A dated remark on an entry | "12 May: owes me a photo" |
| **Running field** | A field that keeps every past value with its date | Weight: 12.4 kg in November, 13.1 kg in December |
| **Log** | An entry's running notes and fields together, newest first | Everything recorded about one goat |
| **Link** | A connection between two entries | Sam is a speaker at an event |
| **View** | A saved way to look at a type | "Events this spring, by city" |
| **Brand** | A separate set of all the above, with its own people and look | Your studio |

Types with Languages or Sending switched on also use these:

| Concept | Meaning | Example |
|---|---|---|
| **Language** | A language you write in | English, French |
| **Version** | An entry's text in one language | The French text of "Why we moved" |
| **Channel** | A place things are sent | Blog, LinkedIn, Facebook |
| **Release** | One entry, in one language, headed for one channel | "Why we moved", French, LinkedIn |
| **Send** | A record of one time a release went out | 15 Dec at 9:00, with a link |

### Keys and slugs

Every entry has one short key, such as `why-we-moved` or `sam-lee`, used in file names, links and the API. It is made from the title, is unique within its type, and is the same in every language. A second Sam Lee becomes `sam-lee-2`.

A slug is an ordinary field on blog posts that varies by language, because the French page has its own address.

## 5. Types

### What each type can do

| Switch | What it adds | Person | Event | Blog post |
|---|---|---|---|---|
| **Languages** | A version per language, for the fields that vary | Off | Off | On once you write in a second language |
| **Sending** | Channels, the grid and the record of sends (section 8) | Off | Off | On, to the channels you have |
| **Calendar** | Its dates on the calendar, and in your own one (section 7) | On: the birthday, every year | On: from start until end, at its location | Off |

These are the templates' starting points. Any type can use any mix, and switches can change at any time:

- **Turning one on** applies to new entries, with an offer to apply it to existing ones. Languages need no offer: existing text already is the version in the language the type was first written in, which is your default language unless you say otherwise, and the other languages start empty.
- **Turning one off** hides the feature and keeps its data. While Sending is off, nothing of that type is announced as due or given to a website.
- **A language changes what entries say,** not what things are called. An entry's title and fields that vary, the text of its extra fields, its notes and remarks, and its text for a channel can be written in each language, and so can the name and description of a file. Types, fields, choices, views and channels have one name, the same in every language.

### Who can see a type

A type is either **open**, following each person's usual access, or **private**, seen only by Owners and the people you pick. The Person template starts private. Section 16 has the details.

### Field kinds

Short text, long text, rich text, number, toggle, date, date and time, single choice, multiple choice, tags, web address, email, phone, image or file, and link to another entry (an event's speakers are people).

Every type has a name, an icon and a color, and one title field, such as a person's name. The title is the only thing an entry must have.

A single choice can have an order, so it works as a stage: idea, started, finished.

Each field has a label, a key used in files and the API, optional help text, and these settings:

- **Required.** An entry can always be saved unfinished. Missing fields are pointed out on the entry's Next line, and again when something is marked sent, but never stop it
- **Varies by language.** Only for types with Languages. Title and body do. An extra field that holds text is translated beside its value instead, and other extra fields are the same in every language. Date and category usually don't, so they are entered once
- **Shared.** Whether it goes out with what is sent, and whether a website may receive it. On at first for types with Sending, except email and phone. Off for all others. Something sent that links to a type with nothing shared, such as a post's author, brings it along only as "a private entry". Asking which of its fields to share comes in phase 3, with websites
- **Running.** New values are added with a date, and the old ones stay (section 6)
- **Default value**
- **Show in list.** A starting column, which any view can change
- **Show as steps.** For one single choice field on a type, and off at first. Its options show as steps on the entry's face, in their order, and choosing a step changes the field and adds it to the story

Any field can be used to filter, sort and group, and there is nothing to set up for that. Only long and formatted text can't be grouped by, since it hardly ever repeats.

A date and time field holds a day, and a time if it has one. A day alone is the whole day, and like a plain date, such as a birthday, it has no time zone and never shifts. A time uses the time zone in the settings unless another is chosen, so an event in Paris keeps Paris time.

Where a date ends, as the type's dates pair them, begins at its start when it is added, moves along when the start moves, so that it lasts as long, and can't come before the start.

### Changing a type later

Fields have a permanent internal ID, so renaming one never loses data. Removing a field hides it and keeps its values until someone deletes them for good. Changing a field's kind shows which entries won't convert before anything is saved.

A type keeps one history of its changes, shown for each field, and one change can be put back at a time, with Undo. A change of kind keeps the values it changed with it, so putting it back gives them back too, except on entries changed since. Planned in phase 3: [docs/phase-3-history.md](docs/phase-3-history.md) says how it works.

### Starter templates

Most types start from Blank: name it, add fields, done. A few templates save time on common ones. Using one creates an ordinary type that you can change or delete like any other.

| Template | Fields |
|---|---|
| Blank | Title |
| Person (private) | Name, organization, role, email, phone, photo, bio, website, birthday |
| Event | Name, description, start, end, location, website, speakers (people), cover image |
| Blog post | Title, slug, summary, body, category, tags, author (person), date, cover image |

Templates are ordinary type files (section 10), so people can share their own without touching the code.

## 6. What every entry has

### Running notes

Any entry can have dated notes, like a logbook: "12 May: met at the conference, owes me a photo."

- Each has a date, who wrote it, and text. The date starts as now and can be changed, for something that happened last week.
- A note can link to other entries, and then shows up on them too. One note about a meeting appears on both people who were there. Nobody sees a note that was written in something they can't see.
- Notes have simple formatting and can include files.

### Files

A file belongs to the entries that use it, in a field, a text or a note. There is no library to look after.

- **Who can open it.** Anyone who can see an entry that uses it. If only an earlier version does, people who can edit that entry. Until something does, only the person who added it.
- **What it shows.** Each file has a description, for people who can't see or hear it. A picture in a text has its own words, because the same picture can mean something else there.
- **Where it is used.** Every file lists that, and says so before it is deleted for good.
- **Cleaning up.** A file that nothing uses any more is deleted after 30 days, so taking one out by mistake can be undone.
- **What is refused.** Programs, scripts, web pages, SVG and documents with macros, and any file whose content doesn't fit its name. Kinds that PocketOrganizer doesn't know can be kept, but only downloaded.

### Running fields

A field can be **running**. Each new value is added with its date instead of replacing the last one:

| Date | Weight | By |
|---|---|---|
| 1 Dec | 13.1 kg | Alex |
| 1 Nov | 12.4 kg | Alex |
| 3 Oct | 11.8 kg | Jo |

- It can be part of the type, so every animal has a running weight, or added to a single entry, so one goat has a running medication field.
- The entry shows the newest value, which is also what lists sort and filter by.
- A value can have a note beside it, such as "after worming", and a mistake can be corrected.
- Any kind of field can run, except long and formatted text. It suits weight, stage, condition, price or progress photos.
- An ordinary field can become a running one later. Its current value is the first in the record. Switching it off again keeps the record.
- A value that belongs to an earlier date never replaces a newer one.

### The log

Running notes and fields appear together in the entry's story, newest first, and can be narrowed to just one of them. The story also shows sends, plans and changes, which are kept elsewhere (section 9). The log is never given to a website.

- It says what has been, so nothing in it can have a date that is still to come.
- Nothing is added while someone is still typing, unlike in the rest of an entry. Pressing **Add** does that.
- Correcting something keeps what it said before, with who corrected it and when.
- What is removed can be put back. Until someone deletes it for good, people who can edit the entry still see that it was there.

### Extra fields

Any entry can have fields of its own, without changing the type. **Add…**, after its fields, takes a name that the type doesn't have, then a kind, guessed from the first value, and whether it runs. One person can have "Shirt size" and nobody else needs it.

- If the same extra field turns up on several entries, PocketOrganizer offers to add it to the whole type and moves the values across, with everything in their logs. Entries that count in another unit keep their own, because 5 kg isn't 5 lb. Text that was translated comes along in each language, and the field then varies by language.
- Extra fields can be searched and filtered like any other.
- They are never given to a website. Adding the field to the type makes that possible.

### Links

Links work in both directions. An event lists its speakers, and each speaker's page lists their events in a **Linked from** line, among their fields, with nothing to set up. Moving an entry to the trash says what links to it, beside Undo.

### History

Changes are saved as you go. Everything one person writes until they stop for 30 minutes, or until someone else goes on with it, is one version. What a file changes, by itself or in an import, is always a version of its own, so what it replaces is kept.

- **The list** says who made each version, when, and what changed in plain words: "Changed Status from “To do” to “Done”".
- **Opening one** shows everything the entry said then, with what was added and taken out marked in its texts.
- **Going back to one** is a change like any other. What the entry said until then stays as a version too, so it can be undone.
- **What wasn't chosen** when two people changed the same thing is there as well, for those who can edit the entry.
- **Pictures and other files** stay for as long as a version has them. Someone who can only view the entry can't open those that it no longer uses.

The newest 50 versions of each entry are kept, counted separately for each language. A setting changes the number, from 10 to 200. Running notes, running fields and the copies kept with sends don't count towards it and are never trimmed.

## 7. Views and the calendar

### Filtering, sorting and grouping

Every type has a list that can be shaped as you need it, by anything:

- Any field, including extra fields
- Links, such as events where Sam Lee is a speaker
- The log, such as people with no note in the last six months, or animals not weighed this month
- When it was added or changed, and by whom
- For types that use them: a missing language, or the state of a release

Conditions can be combined as "all of these" or "any of these". Dates can be relative, such as "in the next 30 days". Dates are grouped by month. An entry with two tags, choices or links is in both groups.

Search looks through everything you can see: fields, formatted text, extra fields and the log. It finds entries that have all the words, whatever their capitals and accents, and shows where they were found. Removed fields and the trash are left out.

### Several at once

Up to 100 entries of a list can be chosen, and then changed together:

- **A field** is set or emptied. Tags, choices and links can also have something added or taken out, which leaves the rest of each entry's list as it was.
- **The same cell** of each is marked sent, each with an exact copy of its own.
- **Deleting** puts them in the trash, with Undo right after.

Each is changed as if on its own, with the same rules and history. One that someone changed after the list was shown stays as it is, and so does one the person may not change. Afterwards the list names every one that stayed as it was, and why.

Any entry can also be duplicated, to start another like it. The copy has every language, link and file, and none of the log, history or sends.

### Saved views

A view keeps the filters, sorting, grouping, columns and layout under a name, such as "Speakers we haven't contacted". The layout is a table, cards or a board, switched above every list. A table is for comparing values, such as weights, dates or where each post went. Cards show each entry's card larger, with its picture, its summary and its Next line, for things people know by sight, such as animals, people or posts with a cover. In cards, the columns make the summary line, and grouping gives each group a heading. A board has one lane for each option of a single choice field, so entries can move through stages without a feature for one kind of thing. A list that isn't a saved view starts as cards when one of its type's fields shown in lists holds pictures or files, and as a table otherwise. After that it keeps the layout last chosen for its type, on that device.

Views are yours alone until you share them. A shared view only ever shows each person what they are allowed to see.

- Anyone can keep views of their own. Sharing one takes the Edit level for its type.
- A shared view can be changed by whoever made it, and by people who can change types. Everyone else can adjust it for themselves, and keep that as a view of their own.
- Shared views stay when whoever made them leaves.
- If a view looks for something that was deleted, or that you can't see, it says so. An empty list would be misleading.

#### Boards

A board is a saved view shown as **Board**. Its lanes are the options of one single choice field, in their order, with **Unassigned** for entries without one. A card is in one lane only.

- Which field gives the lanes is a setting of the type, in the type builder, where it has more than one. Every board of the type uses it, unless a saved board chose another field.
- Moving a card to another lane changes that field, with the same version marker, permissions, history and activity as changing it on the entry's page.
- The cards keep the order people put them in, one order for each type, shared by everyone and every board of the type. A card dropped at a spot in a lane stays there, and a board's filters only hide cards. Moving a card within its lane changes nothing in its entry, so it makes no version and no story, and the last move counts. New entries come first, until someone moves them.
- A board with a sort of its own follows it. A moved card goes where the sort puts it, and cards don't move within a lane.
- A card can be moved by keyboard as well as by dragging. After a move, the focus stays on the card, and a short notice offers Undo, which puts back both its lane and its spot. Undo is always about the last move, and Ctrl or Cmd and Z reach it from the card.
- The board uses the same card as every other screen. Choosing a card opens the same page, and filters and search still limit what shows.
- A board works on a phone, in dark mode and with a screen reader. A wide board scrolls a lane at a time, and the keyboard moves between lanes.
- A board has no limit on how many a lane holds, and needs no special kind of field. Any type with a single choice field can have one. Its lanes and its order are kept on the server, never on a device.
- Every board someone can see is gathered on the Boards page, as the calendar gathers dates, and any board can be a widget on the home screen. Both show only what that person can see.

### Calendar

A type with Calendar switched on names which of its dates to show. Each can have an end and a place, and can repeat every year, for birthdays.

The calendar is light on purpose. On the home screen it is a small month, with what comes next below it. Opened to its full size, it shows the names of things on each day, colored by type, along with planned releases and past sends. Weeks divided into hours, moving things by dragging, invitations and reminders are left to calendar apps.

### Getting dates into your own calendar

- **Subscribe.** Any view with dates can have a private link that Google Calendar, Apple Calendar and Outlook can follow. New and changed entries appear by themselves, and removed ones disappear.
- **Download.** Any single entry with a date can be saved as a calendar file and opened or emailed.

This goes one way only. Details:

- Each calendar service decides how often to check, which can take several hours.
- Online services such as Google Calendar check from their own servers, so PocketOrganizer needs a public address for them. Calendar apps on your own network can follow it without one.
- Anyone with the link can read it. You choose which fields it includes, and only the title, dates and place are included at first.
- A link can be replaced at any time, and stops working if the person who made it loses access.

## 8. Sending and the record

This section applies only to types with Sending switched on. Other types show none of it.

### The grid

Each type says which channels it normally goes to, and each entry has a grid. A type without Languages has a single row. The entry's page shows the row of the language it is read in, as a line for each channel, and the whole grid is a click away.

| | Blog | LinkedIn | Facebook |
|---|---|---|---|
| **English** | Sent 12 Dec | Sent twice, last 13 Dec | Planned 16 Dec |
| **French** | Planned 18 Dec, on hold | Not planned | Not going |

Each cell is a release. It can hold:

- A planned day, with a time if you want one
- A hold
- Optional text written for that channel. Without it, the channel uses the main text
- Its sends

The label is worked out from those, so nobody maintains a separate status.

Planning, holding and marking sent are a choice in the short menu of a cell, where it shows, and not a form to fill in. A whole language, or a whole channel, can be planned at once.

### The record

Sending is never just a tick. Each time something goes out, a send is added with:

- When it went out
- Who or what recorded it
- A link to the live post, and a note, if you add them
- An exact copy of what was sent

One click on **Mark sent** adds a send for right now, with a few seconds to undo. Opening a cell shows its full history. A release can be planned and sent again, for example as a LinkedIn repost.

If the text changes after the last send, the cell shows **Changed since sent**. Mistaken sends can be corrected or removed, and the activity log keeps track of that.

### Files in a send

An exact copy needs its images too.

- A file used in a send is kept for as long as the send is, even after it is removed from the entry.
- Replacing an image stores a new file, so earlier sends keep the original.
- Someone who can delete for good can still remove such a file, for privacy or copyright. The send then says "File removed".

### Hold

A hold stops a release from our side, whatever its dates say. While it is on:

- `release.due` isn't sent, so automations don't post it
- Websites reading from PocketOrganizer don't receive it, even if it was sent before

### Channels read by a website

A channel can be marked **A website reads this from PocketOrganizer**. Then:

- When a planned time arrives, PocketOrganizer records the send itself, unless the release is on hold.
- The site receives the copy saved with the latest send, so half-finished edits never appear. **Send update** gives it the newer text.
- It receives only fields marked as shared. Entries it links to, such as the author, come along with their shared fields only. The log and extra fields are never included.
- What the site shows, and when, is up to the site. It can also ask for upcoming releases and handle the timing itself.

### Details

- A channel can be limited to some languages, such as a French-only Facebook page.
- A cell exists before its text does, so a missing French version shows as work to do.
- Adding a channel later affects new entries only, with an offer to apply it to existing ones. A language that is added is there for every entry at once, with its text still to be written.
- **Text to copy** copies the channel's text, as formatted or plain text depending on the channel.
- Times are stored in UTC. Plans and sends go by the place's clock, so that one moment reads the same in the grid, the dialog and the story, and they name its zone, such as "Paris time", for someone whose own clock is another.

### Channels from a list

Planned for step 3 of [phase 4](docs/phase-4.md), as the maintainer decided on 25 December 2026.

A channel can be chosen from a short list of places, such as LinkedIn, Bluesky or a newsletter, or be given any other name. The list only fills in a new channel. PocketOrganizer still connects to nothing, posts nothing and fetches nothing from those places.

- **What the list decides.** Each place on it has a short key, such as `linkedin`, and suggests a name, an icon, whether it takes formatted text, and its character limit. Nothing else. Each can still be changed, and no code treats one place differently from another.
- **What a channel keeps.** Its name, its icon, its character limit, and which place on the list it is, if any. One that isn't from the list simply has a name.
- **Its icon** is one of the app's own drawings, in one color, beside its name wherever channels are listed. The name is always written too, so the icon is never the only way to tell. Logos of other companies aren't used, because their owners' rules don't allow them here without permission.
- **Several channels from one place,** such as two LinkedIn pages, are told apart by their names.
- **The character limit** is counted where a channel's text is written and copied. Going past it is a warning, never a stop.
- **Nothing is guessed.** A channel made before the list keeps what it had. The settings offer once to give those named exactly like a place on the list its icon, with Undo.
- **Names of brands aren't translated.** Words such as Blog and Newsletter are, and whichever is chosen becomes the channel's one name.

## 9. Interface

The whole product is usable by someone who has never heard of Markdown, frontmatter or an API.

### One brand until you add another

With a single brand:

- The word "brand", the switcher and any brand name in addresses don't appear.
- There is one people list and one look, which also covers the sign-in page.
- The Owner sees install settings, such as email, alongside everything else.

**Add another brand** sits quietly at the end of the settings. Using it turns on the switcher for people who belong to more than one. The first brand keeps its existing addresses and later ones get their own prefix, so old links keep working. The sign-in page then has its own look, starting as a copy of the first brand's. Going back to one brand returns to the simple view.

### Screens

1. **Home:** widgets you choose (see below)
2. **List:** one type, with its views, filters and search, as a table, cards or a board. Each row starts like the entry's card, and types with Sending show the grid condensed into it
3. **Calendar:** the one from the home screen, at its full size
4. **Boards:** every board you can see, of every type, each at its full size. It shows in the menu once there is a board to see
5. **Entry:** the thing itself, on one page to add it, read it and change it (see "Each thing is one thing" below)
6. **Activity:** who did what, for those who manage people or settings
7. **Settings:** types, languages, channels, people, collections, look, API tokens, webhooks, import and export

Types are listed in the sidebar, each with its own icon. Someone who only tracks contacts never sees the words "channel" or "language".

### Home

The home screen is made of widgets. Each person arranges their own.

| Widget | Shows |
|---|---|
| **List** | The first few entries of a type or a saved view, such as "Animals not weighed this month" |
| **Calendar** | A small month and what comes next. Opens to its full size |
| **Board** | A saved board, small, with its lanes and the first cards in each. Opens to its full size |
| **To send** | Planned releases, with those that are due at the top |
| **Recent changes** | What was changed lately, and by whom |

- It starts with widgets that suit what is there, so nobody has to set it up.
- Widgets can be added, removed, moved, and made half or full width. On a phone they are one below the other.
- A widget shows only what you can see. One that can't have anything in it, such as "To send" without Sending, isn't offered.

### Each thing is one thing

A song, a goat or a post should feel like something you hold and add to, not an application you fill in. So every entry looks like itself wherever it shows, and has one page that grows with it.

**Its card** is the short version of it, and the same in a list, a link, search, the calendar and a home widget: the type's icon and color, its first picture, its title, and a summary line made of the fields marked "Show in list". In a list shown as cards, it is larger, with its picture on top and its Next line. Hovering a link to it, or pressing Space on its row, shows the card without leaving the screen. It comes in three sizes, a row, a tile and the face of its page, and no screen has a design of its own. Tiles are tight: a picture 3 by 2, one line each for the title, the summary and Next, and two to a row on a phone. [docs/phase-2-ui.md](docs/phase-2-ui.md) has the sizes.

**Its page** is the card, opened. Choosing a row grows it into the page, and going back shrinks it into its row again, so that it stays the same thing. The page has three parts:

1. **Its face.** The card, larger. A single choice field marked **Show as steps** shows its options as steps under the title. Below that, a **Next** line says in plain words what it needs or what comes next: a required field that is empty, a language not written yet, something due or planned, its next date. Each part of it opens what it names. When nothing is needed, there is no line.
2. **What is on it.** Fields are short lines, the name at the start and the value at the end, written on the page rather than in boxes. Long and formatted text run the full width, and the main text comes last, as the body of the page. A type with Sending has a line for each channel, in the language being read. What links to it is a line too, **Linked from**, which is only read there.
3. **Its story.** Everything that happened to it, newest first: notes, running values, sends, plans, changes of stage, and who changed it when. It can be narrowed to one of those. Writing a note starts as one line.

**Built up, not filled in:**

- A thing starts with a name, from anywhere: the line at the top of a list or a list widget, or a new name typed into a link, such as "New person: Ada". It is saved at once.
- Fields that are still empty are a row of their names. Choosing one adds its line, so the page grows as the thing does. A required field that is empty stays a line, and says it is needed.
- **Add…** takes any name. One the type has adds that field, and a new one becomes a field of this thing only, with its kind guessed from its first value.
- A picture or a file dropped on the page goes where it fits: its first empty field of that kind, or else a field of this thing only. A web address that is pasted goes to an empty web address field the same way. Where there is more than one place, it asks which.
- A value has no box until someone reaches for it. Clicking anything changes it, and it saves as it goes.
- Someone who can only look sees the same page, without the names to add or anything that changes it. Something in the trash is the same page, with Restore at the top.
- What is rarely needed is in one "⋯" menu: its history, its short name, Duplicate and Delete. Deleting moves it to the trash at once, with Undo.

**Another language** is the same thing in other words: the same page, with each field that varies written beside the first language on a wide screen. What every language shares stays with the first language and is one line here.

**Nothing new is stored.** The card, the Next line and the story are worked out from the fields, the log, the sends and the history. So the page and the entry's Markdown file still say the same, both ways (section 10).

**No type is special.** The picture, the summary, the stage and the dates come from the kind of each field and the settings it already has. The animal, the song and the contact all get the same page.

### Ease of use

These hold for every screen, and every step of the plan is checked against them.

- **What someone writes comes first.** Settings look quieter than what they set, and the most important text, such as a title, looks it.
- **The fewest steps.** What people do often is a click or two where it shows, not a dialog. A dialog is for what takes thought. What can be done to one row of a list can be done to several at once.
- **Out of the way until it is needed.** What is rarely used is in a "⋯" menu, and nothing red shows before someone asks to delete. Something with many parts starts closed, with a line that sums it up. Optional parts stay out of sight (principle 3), and once they are used, they show only where they matter.
- **Few words.** A hint is for what can't be seen any other way. A button that needs one gets a better name instead.
- **Undo rather than asking.** What can be taken back is done at once, with Undo in a short notice that the keyboard reaches as easily as the button that did it. A new notice takes the place of the one shown, so that Undo, and Ctrl or Cmd and Z, are always about the last thing done. Only what can't be taken back asks first, such as deleting for good.
- **It saves as it goes,** in dialogs too. Only the log has an Add button, because a note says that something happened.
- **It moves like one thing.** What opens grows out of what was chosen, and closes back into it. Movement is short, and stays still for those who ask their device for less of it.
- **Checked by trying it.** Each part has a few journeys: who someone is, what they want and what they have, without saying where to click. Someone who hasn't seen the code tries each one, a person or an AI assistant with only a browser. A journey passes, passes with friction, or fails. Friction is fixed, or written down with why it stays.
- **Counted.** What the common tasks take is measured, such as how tall a page is and how many clicks something needs. A change that makes one grow says why.
- **Seen before it is built.** A new or changed screen is tried as a rough version in a browser first, wide and on a phone. The layouts that were turned down are written down, with why. Each pull request shows the screens it changed.

### Writing

- Formatted text as you type, with a toolbar and a "/" menu for adding things
- Headings, bold, italic, links, lists, checklists, quotes, images, tables, code and dividers
- Drag to reorder blocks, drop images and other files straight in. The editor asks what each picture shows, for people who can't see it
- Paste from Google Docs or Word without the mess
- Link words to an address or to another entry, which then shows where it is linked from. In the database such a link holds the entry's permanent ID, so renaming the entry never breaks it
- Notes in the log have simple formatting too
- Everything works with the keyboard, including moving blocks
- Saves as you go

The editor offers only formatting that survives export. Text colors, font sizes and multi-column layouts are left out for that reason.

### Protecting imported content

In testing, the editor's standard converter silently dropped embeds, HTML, comments and linked images, and damaged footnotes. PocketOrganizer uses its own instead, with these protections:

- Each block is checked when it is opened. One the editor can't reproduce becomes a locked block, which can be moved or deleted but not damaged.
- HTML or a footnote marker inside a sentence locks only that piece. The words around it can be edited.
- Blocks nobody edits are written back exactly as they were.
- Opening an entry never changes it.

### Two people at once

Languages save separately, so an author and a translator don't collide. If someone else has the same entry open, you see who, and what they save appears on your screen too. If you both change different fields, both changes are kept. If you both change the same one, the second person chooses, and the other version stays in the history.

### Deleting

Deleted entries go to a trash for 30 days, including those deleted through the API. While there, nothing about them is sent, announced as due or given to a website. Restoring one brings back its text, log and history but clears its planned times, so it can't go out by surprise.

**Delete for good**, in the trash, skips the wait. It removes the entry with its log, history, sends and any files nothing else uses. The activity log keeps only that something was deleted. This is how you honor someone's request to be forgotten, and PocketOrganizer points out what it can't reach: earlier backups, and details that already went out with something else, such as an author's name on a post.

### Building types

Adding a field is picking a kind from a menu and naming it. Fields are dragged into order, and the page of an entry can be tried out at any time before saving. Switches are lines that say how they stand, such as "English and French", and open when chosen.

### Everywhere

Works on a phone, by keyboard and with a screen reader, in light and dark.

### Themes

A theme changes how everything looks, and can add fonts, pictures and sounds. It is a folder with a stylesheet, not code, which whoever runs the server puts in the data folder. Each person chooses one for their own device. Without any, nothing about them shows. [docs/themes.md](docs/themes.md) says how to make one.

## 10. Markdown files and collections

The database is the source of truth. Markdown is the way in and out, and the way to work with a collection as files.

### Collections

A collection is a named set of entries, usually one type or one saved view, kept as a folder of files for a person or an AI agent to read and change. It isn't a new kind of entry, and it doesn't replace a type or a view. Its folder is kept tidy:

```text
goats/
  juniper.md
  marigold.md
  pip.md
  .pocketorganizer/
    collection.json
```

- The folder holds one Markdown file for each entry. A collection of several types names the type in each file.
- A folder the app makes keeps each entry's permanent `id` in its file. The file's name is only for reading, and changing it doesn't make a second entry.
- A folder someone brings keeps its files as they are. The app adds nothing to them, and remembers which file is which entry in its own `.pocketorganizer` folder.
- Each collection has a shape: how its files are named and laid out, which names are which fields, and how languages, links and dates are written. A folder someone brings gets its shape suggested from its files, and the app writes back in that shape. A file is written again only when its entry changed, or when a file it links to was renamed or moved, and then only that link's address changes. The rest of it stays as it was.
- The files hold the fields and text the collection shows. History, permissions, activity and the exact copies of sends stay in the app.
- The `.pocketorganizer` folder belongs to the app. It may hold the collection's identity and last matching point, but never keys or passwords, and can be made again if it is damaged or removed.
- A change from a file goes through the same checks as one made in the app or through the API, and gets the usual history and activity.
- If both the file and the entry changed since they last matched, neither wins. Both are kept, and someone chooses.
- Removing a file offers to move its entry to the trash, with Undo. Deleting for good is always done in the app.
- Files that can't be read, or aren't entries, stay in the folder and are reported. They are never quietly dropped.

At first, changes come back through a preview, by dropping the folder or its zip on the collection. Later a collection can be kept in step with a folder by itself while the app runs: one on the server, or one on someone's own computer through the desktop app, even when it is connected to a remote server (section 14). Phase 5 starts with Google Drive as another folder provider, using the same rules.

### Google Drive folders

In phase 5, someone can sign in to Google, choose a Drive folder and connect it to a collection. PocketOrganizer reads and writes only that chosen folder, using the same Markdown layout, entry IDs and small `.pocketorganizer` state as a local folder. The database stays the source of truth; Drive is a folder kept in step with it, not a second database or a live editing partner.

The first connection follows the existing one-folder model: a collection has one automatic folder connection at a time. Someone can still export a collection to another place by hand, but two automatic folder writers cannot race over the same collection. Google-native Docs, Sheets and Slides are not converted in the first connection; the folder holds PocketOrganizer's Markdown files and the files that its collection includes.

#### Connecting a folder

Someone connects Drive from the collection's settings. They sign in through Google's consent screen, choose an existing folder or make a new one, and see the account and folder before accepting. PocketOrganizer never asks for a Google password. A Drive folder already connected to another collection, or one whose `.pocketorganizer` state names another collection, is refused rather than merged silently.

Only someone who may change every entry in the collection can connect or remove it. The connection uses that person's access, so it cannot export an entry or file they cannot see. If a collection would expose or silently omit entries outside that person's access, the connection is refused. If that person's access is reduced later, the connection stops before exporting anything newly hidden and reports the problem. Sharing the folder in Google Drive can still show its files to people outside PocketOrganizer, so the app warns that Drive's sharing rules are separate from PocketOrganizer's permissions.

The provider account, folder identity, connection state and last matching point are kept with the collection. Provider tokens are encrypted in the app's database, never in Markdown, `.pocketorganizer` or logs. The app asks for the narrowest access Google allows, does not search unrelated Drive folders, and can disconnect the account. Disconnecting stops future work; it does not delete the Drive folder or the PocketOrganizer collection.

#### The first catch-up

An empty folder offers to receive the collection. A folder with files is read first, and a preview shows the cards of what would be added, changed, moved to the trash or left alone. Nothing is changed until someone accepts the first catch-up. Files that are not entries, cannot be read or name a type the person cannot use stay in Drive and are reported without saying whether a hidden type exists.

The permanent entry ID in each Markdown file is the identity of an entry. A Drive file ID, name, revision or path is only provider information. Renaming or moving a file therefore does not make a second entry, while a copied file with an existing entry ID is reported as a clash. Files linked from the collection are handled through the same visibility, size and safety rules as files in a local folder.

#### Keeping it in step

Changes made in PocketOrganizer are saved to the database first, with their history and activity. A bounded job then writes the matching Markdown or file to Drive. A failed Drive write never undoes the saved PocketOrganizer change; it leaves the connection behind, says why, and retries safely without making a second entry or losing the earlier version.

Changes made in Drive are found while the connection runs and when it catches up after a stop. Each one goes through the same checks, permissions, history, activity and clash rules as a change from a local or server folder. The connection uses the app's job store, so a restart does not depend on state that was only in memory. A connection that cannot reach Google remains usable for work in PocketOrganizer and reports that Drive is behind.

If both Drive and the entry changed since their last matching point, neither wins. Both versions are kept and the person chooses, as with every other folder. A missing file offers to move the entry to the trash with Undo. Deleting for good is still done in PocketOrganizer, and never happens just because a Drive request was repeated or a temporary connection failed.

Live co-editing and offline-first ownership are not part of this first connection. Google Drive is not a backup: the normal PocketOrganizer backup still contains the database, files, themes and secrets. Other cloud folders can use the same provider and collection rules later.

**Done when** someone can connect a collection to a Drive folder, see and accept its first preview, change an entry on either side, catch up after a stop or failed request, resolve a clash without losing either version, disconnect without deleting data, and prove that hidden entries, unrelated Drive folders and provider tokens remain out of reach.

### Layout

```
settings.md                      languages, channels, time zone
types/blog-post.md               a type definition
content/person/sam-lee.md        an entry of a type without languages
content/blog-post/why-we-moved/  an entry with one file per language
  en.md
  fr.md
content/recipe/oat-bread.md      an entry with every language in one file
files/cover.jpg
```

### An entry

Frontmatter holds the fields. The text below it fills the type's main rich text field, if it has one.

The page of an entry (section 9) and its file say the same. Whatever someone can change on the page has a place in the file, and what the page adds, such as its card, its Next line and its story, is worked out from what the file holds.

```markdown
---
type: blog-post
id: 01KCH8Z5W3
key: why-we-moved
language: en
title: Why we moved
category: Behind the scenes
author: person/sam-lee
date: 2026-12-15
releases:
  Blog:
    sent:
      - { at: 2026-12-15 09:00, by: Sam Lee, link: https://example.com/why-we-moved }
  LinkedIn:
    planned: 2026-12-16 12:00
    hold: true
    text: We finally moved. Here is what we learned.
_version: 3f9a1c07
---

We had outgrown the old setup...
```

- A type with Languages says how its entries are written: one file for each language, the Default, or every language in one file, with the first language first and each other one after it. Downloading an entry written one file for each language gives the language being read, such as `why-we-moved.fr.md`.
- With every language in one file, the top holds the first language as in a file of its own. Each other language follows under its code, with only the fields that differ in it and its `releases`. Its text comes after the first one's, below a line that names it:

  ```markdown
  ---
  type: blog-post
  id: 01KCH8Z5W3
  key: why-we-moved
  language: en
  title: Why we moved
  category: Behind the scenes
  releases:
    Blog:
      planned: 2026-12-16 09:00
  fr:
    title: Pourquoi nous avons déménagé
    releases:
      Blog:
        planned: 2026-12-17 09:00
  _version: 9b40c2e1
  ---

  We had outgrown the old setup...

  <!-- language: fr -->

  Notre ancien local était devenu trop petit...
  ```

  A language with nothing written in it yet still has its place, empty, so that it is plain where it goes. A language the file leaves out stays as it is. A type can only keep every language in one file while none of its fields is named like a language, such as `fr`.
- With one file for each language, fields that don't vary by language are written in the default language's file, or the first language that exists. On import they are accepted from any file, and differing values are flagged. A collection can also show one language alone, chosen with it, and then its files hold the shared fields too.
- `type`, `id`, `key`, `language`, `releases`, `log` and `extra` are reserved. If existing files use one of those names for something else, the import offers to rename it. Channels are written under `releases` by their names.
- A field is named by its key and a choice by its name, the same in the file of every language.
- Files are read as YAML 1.2, so `language: no` means Norwegian and not "false". From phase 3, step 2, front matter in TOML, between `+++` lines, is read too.
- A time is written in the place's time, with its zone after it only when it isn't the place's, such as `2026-12-30 19:00 America/New_York`. A time with an offset keeps its moment, and the preview says what it is in the place's time when the offset fits neither. An offset and a zone that disagree are a mistake.
- A file downloaded alone ends its top with `_version`, which says which copy it was made from, so that the preview can flag what changed in the app since. A folder keeps that in its `.pocketorganizer` folder, and a folder someone brings gets nothing added.
- A link in the text to an entry someone can't see is only its words in their file, and goes back when the file does (section 16).
- Notes and sends that a file adds to an entry already here are added by whoever brings it, whether it is one file or a zip, so that a file can't put words in someone else's name. Those that come with an entry being brought in, such as from an export going into an empty brand, keep their writer's name, shown as "Alex Kim, from a file", and the history names whoever brought them in. A file can add to what was sent, but not change or take out what is there, because it is a record. The line of a running field shows its newest value: changing only the line adds a value for today, and a line that disagrees with a changed log is a mistake.
- The exact copies kept with each send are in the backup archive, not in these files.

The log and extra fields are kept with the entry. This one belongs to a type someone made for a sanctuary. For types with Languages, they go in the same file as the fields that don't vary.

```markdown
---
type: animal
id: 01KCH9C2T7
key: juniper
name: Juniper
species: Goat
arrived: 2026-09-28
weight: 13.1
photo: files/01KCH9F0A2/juniper.jpg
friends: [animal/marigold, animal/pip]
extra:
  - { name: Favorite treat, kind: text, value: Apples }
log:
  - { at: 2026-12-01, by: Alex, field: weight, value: 13.1 }
  - { at: 2026-11-12 08:30, by: Jo, text: Limping on the left front leg. Vet booked. }
  - { at: 2026-11-01, by: Alex, field: weight, value: 12.4 }
_version: 5d1e2a90
---
```

A link is written as the type's short name and the entry's, and a file as where the app keeps it. A link to an entry someone can't see is left out of their file, and kept when the file comes back.

### A type

Also Markdown. The text below the fields is guidance for whoever writes the content, human or AI.

```markdown
---
type: blog-post
label: Blog post
features: [languages, sending]
channels: [blog, linkedin, facebook]
fields:
  title: { kind: text, required: true, per_language: true }
  category: { kind: choice, options: [News, Behind the scenes] }
  author: { kind: link, to: person }
  body: { kind: rich_text, per_language: true, main: true }
---

Write in first person. Keep titles under 60 characters.
```

### Importing

Drop in files, a folder or a zip.

1. **Read.** Files with a known type are matched to it.
2. **Suggest.** For anything else, PocketOrganizer looks at the frontmatter across the files and proposes a type: "42 files look like one type with title, date, tags and draft." You adjust it before accepting. Files with nothing at the top work too: a folder of plain Markdown, such as this project's `docs`, becomes a type named for the folder, with what its files hold as fields, such as each one's first heading as its name and the rest as its text. Links between the files become links between entries, and files that aren't Markdown stay where they are and are listed.
3. **Ask about the past.** For types with Sending, if the files don't say where they were sent, you choose once per channel: already sent, not planned, or not going. "Already sent" uses each entry's own date where it has one.
4. **Preview.** You see what will be created, updated, left alone or rejected, with the reason for each. Nothing is written yet.
5. **Apply.** All of it succeeds or none of it does.

Importing never triggers posting. Planned dates already in the past show as overdue, and no `release.due` is sent for them.

Matching uses `id` first, then type, key and language. Unknown names are never dropped silently: you add them to the type, keep them as extra fields on those entries, or choose to ignore them. A new type that looks like it holds personal details, such as emails or phone numbers, is suggested as private. If an entry changed in PocketOrganizer after the file was exported, the preview flags a conflict.

### Exporting

One entry, a view or everything, as a file or zip. One entry is downloaded with "Download as a file" in the "⋯" menu of its page. A file dropped on a list adds an entry, and one dropped on an entry, or chosen with "Update from a file…", shows what it would change before anything is saved, like any import. Once it is saved, Undo takes all of it back, until something else changes the entry. Someone who may only look can download an entry, but not update it from a file. An export holds only what the person making it can see, and says so, without naming or counting anything left out. A full export holds the place's time zone, languages and channels, its types with their views and the order of their boards, its entries, and their files with their descriptions. It leaves out members, history, activity, the exact copies of what was sent, install settings that can hold a password, the trash, home screens, calendar links, the brand's look and the values of fields that were removed: the backup is what moves all of it. A full export can be imported as a new brand, and a brand with no entries yet takes its time zone when an Owner imports it, as the preview says. An entry whose file is missing from an export that's brought back is offered for the trash, switched off at first. Automated tests check that export followed by import changes nothing.

### Working with AI agents

**Settings > Collections > Guide for AI agents** produces one Markdown file describing the collection's types, fields, allowed values and file format, with an example of each. You give it to an agent along with the collection's folder, and the files it adds or changes come back through the same checks as a person's. An agent that can make web requests can skip the files and use the API instead. No AI service is built in.

## 11. API

A JSON API over HTTP, at `/api/v1`, covering all work on content, types and releases. Managing people, branding, tokens and webhooks needs a signed-in person, so a leaked token can't be used to create more access.

### Tokens

Each token belongs to one brand, so it can never reach another's content, and requests never need to name the brand. A token has a name, an optional expiry date, a last-used date, the types it can reach, and one of these access levels:

| Access | Can do | Meant for |
|---|---|---|
| **Website** | Read what has been sent on one chosen channel, as it was when sent, with shared fields only. Never the log, drafts or anything on hold. Upcoming releases only if allowed when the token is created | Your blog |
| **Read** | Read everything on its types, including the log | Reports |
| **Write** | Also add and change entries. Recording sends and changing types are chosen separately | Automations, AI agents |

Private types are never included unless you pick them, and types made later have to be added.

Tokens are shown once, stored only as a hash, and can be revoked at any time. Creating one needs the permission for it, and a token can never do more than the person who made it can do now. Removing that person prompts you to hand over or revoke their tokens.

### Endpoints

| Path | Use |
|---|---|
| `/types` | List, create and change types, including a JSON Schema for each |
| `/entries` | List, create, read, change and delete entries |
| `/entries/{id}/restore`, `/entries/{id}/delete-for-good` | What can be done from the trash |
| `/entries/{id}/duplicate` | Make a copy, to start another like it |
| `/several/change`, `/several/trash`, `/several/restore`, `/several/sent` | Do the same to up to 100 entries, and learn which stayed as they were and why |
| `/entries/{id}/linked-from` | What links to an entry |
| `/types/{id}/extra-fields` | Fields that only some entries have |
| `/types/{id}/extra-fields/adopt` | Give one of them to the whole type |
| `/types/{id}/values` | The tags and people to choose from in a filter |
| `/search` | Search across types |
| `/entries/{id}/log` | Read and add to the log: all of it, only notes, or one field |
| `/entries/{id}/log/{item}` | Correct or remove something in it, put it back, or delete it for good |
| `/entries/{id}/releases/{language}/{channel}` | Plan, hold, or set the channel's text |
| `/entries/{id}/releases/{language}/{channel}/sends` | Record a send, or read the history |
| `/views` | List, save, change and delete views, and read the entries in one |
| `/sends` | Everything sent, by date, channel, type or language |
| `/files` | Upload a file |
| `/files/{id}` | What it is and where it is used, or change its name and description |
| `/files/{id}/content` | The file itself, or a part of it |
| `/files/{id}/delete-for-good` | Delete it everywhere it is used |
| `/languages`, `/channels` | Read and change the lists |
| `/collections` | List, make, read, change and remove collections, and the folders they keep in step with |
| `/collections/{id}/sync`, `/collections/{id}/conflicts` | Catch up with the folder and see how it went, and read or settle clashes |
| `/collections/{id}/guide` | The guide for AI agents to this collection |
| `/import`, `/export` | Markdown in and out, including the import preview |

Reading or changing an entry can name a language, as in `/entries/{id}?language=fr`. Without one, it is the language the type was first written in.

### Rules every request follows

PocketOrganizer's own interface uses this API, so these apply from phase 1.

- **Errors.** Each has a fixed code for software, a plain message for people, and the field it is about. All the problems in a request come back together.
- **Lists.** 50 items at a time, or up to 100 on request, with a `next` marker instead of page numbers. Nothing is skipped or repeated if entries are added in between.
- **Unknown names.** A filter or field that doesn't exist is an error. It is never ignored, because a misspelled filter would otherwise return everything.
- **No silent overwrites.** Every read includes a version marker, and a change must send it back. If the entry has changed since, the save is refused. A script can choose to overwrite, but has to say so.

```json
{
  "errors": [
    { "code": "required", "field": "title", "message": "Title can't be empty." },
    { "code": "invalid_date", "field": "start", "message": "Start must be a date, such as 2026-12-15." }
  ]
}
```

### Built for integrations

- **The same filters as views.** Any field can be used. `/entries?type=event&field.speakers=person/sam-lee` finds Sam's events, and `/entries?type=blog-post&language=fr&channel=linkedin&state=to-do` answers "what still needs posting on LinkedIn in French?"
- **Markdown on request.** Any entry can be read or written as Markdown instead of JSON.
- **Collections use the same rules.** Catching up with a folder goes through the same actions as everything else, says how it went and what clashed, and can be repeated safely.
- **Catching up.** `updated_since` returns only what changed.
- **Safe retries.** Repeating a request with the same key doesn't create a duplicate.
- **Generated reference.** Each install gives an OpenAPI description at `/api/v1/openapi.json`, which tools such as n8n and Postman can read. [docs/api.md](docs/api.md) is made from the same. From phase 4 on it also describes the install's own types.

Requests are rate limited per token. Changes made by a token appear in the activity log under its name. `/api/v1` only gains things; anything that would break an existing integration goes into a new version.

## 12. Webhooks

A webhook tells another tool the moment something happens, so it doesn't have to keep asking. Each has a web address, the events to send, the types it covers, and optional limits by language or channel. Like tokens, webhooks leave out private types unless you pick them, and can't cover more than the person who made them can see.

### Events

| Event | When |
|---|---|
| `release.due` | A planned time has arrived and the release isn't on hold. Not used for channels a website reads, which record a send instead |
| `release.planned` | A release is scheduled or rescheduled |
| `release.sent` | A send is recorded |
| `release.send_removed` | A send is deleted as a mistake |
| `release.held`, `release.resumed` | A hold is turned on or off |
| `release.outdated` | Text was edited after it was sent |
| `entry.created`, `entry.updated`, `entry.deleted` | An entry of any type changes, including its log |
| `type.updated` | Fields on a type change |
| `import.completed` | An import finishes. Replaces all the events above for that import |

- `entry.updated` waits until editing pauses, so saving as you type doesn't send a stream of messages.
- Changing several at once sends one event for each entry that changed, as if each had been changed alone.
- Entry events say which entry and which fields changed, not the values. A tool that needs them asks the API.
- `release.sent` waits for the undo period when someone clicks **Mark sent**.
- Planned times are set to the minute and checked at the start of each one.
- `release.due` is sent once per planned time. If the app was off and is more than an hour late, the release shows as overdue instead, so nothing is posted at a surprising time.

`release.due` is what makes automatic posting possible without building it in: PocketOrganizer says "this is due on LinkedIn", an n8n or Zapier flow posts it, then calls the API to record the send with its link. `release.sent` can tell a website to rebuild.

### A message

```json
{
  "type": "release.due",
  "timestamp": "2026-12-16T17:00:00Z",
  "data": {
    "brand": "my-studio",
    "actor": { "kind": "system" },
    "release": { "channel": "linkedin", "service": "linkedin", "language": "en", "planned": "2026-12-16T17:00:00Z" },
    "entry": { "id": "01KCH8Z5W3", "type": "blog-post", "key": "why-we-moved", "title": "Why we moved" },
    "text": "We finally moved. Here is what we learned."
  }
}
```

`actor` says which person or token caused the event, so a tool can ignore its own changes and avoid loops.

### Delivery

- **Signed.** Messages follow the Standard Webhooks specification, so receivers can check them with existing libraries.
- **Never lost with a change.** The message is saved in the same database transaction as the change, then sent.
- **Retried.** Failures are retried with growing gaps for about a day. After several days of failures the webhook is paused, with a notice on the home screen.
- **Possibly repeated.** A message can arrive twice or out of order. Each has a fixed ID so receivers can skip repeats.
- **Visible.** Settings shows the last 30 days of deliveries with responses, a resend button and a test button.

Addresses on private networks are blocked by default, so a webhook can't be used to probe the server's internal network. Self-hosters running n8n beside PocketOrganizer can allow specific addresses.

## 13. First run

Goal: two clicks to a running app, then a setup that takes a few minutes.

1. **Create the owner account.** On a public address, whoever arrives first could claim the app, so this asks for the setup code, with the name of the place.
2. **Add a first type.** The home screen points to it: from nothing, or from a template. Importing Markdown joins it in phase 3.
3. **Languages and channels are added where they are needed.** A type that is written in several languages, or sent somewhere, adds them in the type builder. The settings list them from then on. Someone who needs neither is never asked.
4. **Make it yours** in the settings, at any time: name, logo, color and time zone.

Adding another brand later starts the same way, or copies the setup of an existing one without its content.

## 14. Hosting

### Version 1

One Docker image that runs anywhere with a permanent disk: your own server, a container host with a volume, or a single AWS Lightsail or EC2 server.

- **Docker:** one `docker run` command, or the included Compose file
- **Deploy button** for a container host that supports volumes
- **Local:** one `npx` command for trying it out, with Node.js 24 or newer

The app checks at startup and warns clearly if its data folder looks temporary. Only one copy of the app runs at a time.

### On your own computer

In phase 4, one person can run PocketOrganizer on their own computer with no hosting. The local edition is an Electron application that opens its own window, so it doesn't require a separate browser. It is the same app: the same server, actions, database code, screens and permissions as the container. Only what starts it, stops it and opens it is added.

On first launch it creates one local Owner automatically. There is no sign-in screen, password or invitation flow, but every request still resolves to that Owner and goes through the normal actions and permission checks. The app-data folder holds the database, uploads, logs and local secrets. A collection folder is separate and is chosen by the person when they connect a collection; only that folder is read, and only while the app is running.

In local mode, the local server listens only on the loopback interface and uses an install-scoped secret between Electron and the server. The renderer loads only the bundled app and cannot load remote pages or use Node APIs directly. Updates back up and migrate the database before changing it, and must not lose data.

The same desktop build can also run in remote mode. It connects to one configured PocketOrganizer server and uses that server's normal screens, sign-in and permissions. It does not start a local PocketOrganizer server or database in that mode. A person can still connect a collection to a chosen folder on their own computer: the desktop app watches that folder and sends its changes to the configured server, which remains the source of truth. The folder contains only collection identity and sync state, never credentials. The app catches up after it was stopped, and refuses to mix a folder with another server or collection without an explicit connection.

**HTTPS.** Signing in over the internet needs it. Container hosts provide it. For your own server, the Compose file includes an optional Caddy service that gets and renews a certificate. The app warns if it is used over plain HTTP anywhere but your own computer.

### After version 1

| Where | Runs as | Database | Files | Scheduled jobs |
|---|---|---|---|---|
| **Vercel** | Functions | Any hosted PostgreSQL | Vercel Blob or S3 | Vercel Cron |
| **AWS, managed:** ECS Express Mode | Container | PostgreSQL on RDS or Aurora | S3 | Built in |

To keep these possible, version 1 reads and writes files through one small storage layer, keeps scheduled jobs in the database, and holds nothing important in memory between requests.

Known limits to plan for on Vercel:

- The free plan runs scheduled jobs at most once a day, so `release.due` and webhook retries could be a day late. It is also limited to personal or non-commercial use.
- Requests are limited to 4.5 MB by default, so uploads must go from the browser straight to storage.
- Preview deployments must never change the production database's structure.

On AWS, the managed setup adds a load balancer and a separate database, which cost money even when idle. AWS App Runner is not a target, because AWS has closed it to new customers.

### Updates

Database changes run automatically when a new version starts, after a copy of the database is saved.

### Demo

A demo lets people try PocketOrganizer without installing it, with sample data already in it. It comes at the end of phase 4, long after import. It is an explicit deployment mode of the real application, not a folder-only mock.

- **It is its own deployment.** The demo can use a separate image and data store so no real install can be turned into a demo by mistake, but it runs the same application code and normal actions. Demo mode is selected at startup and refuses disabled capabilities on the server.
- **Nobody signs in.** Each browser gets a private temporary Demo Owner and workspace, then opens directly to the home screen. This skips login UX, not authorization: every request still resolves to a person and goes through the normal actions, permission checks, history and activity rules.
- **Each browser gets its own short-lived workspace.** It is made when the visitor arrives, isolated from other visitors and deleted after inactivity, when the demo restarts, or when the visitor resets it. What one visitor writes or uploads is never shown to another, and nothing is treated as durable data.
- **The sample data is a folder of Markdown fixtures,** imported into each workspace through the same importer used by a real install. It has several unrelated types, some with languages and sending and some without. The same data fills the screenshots, the guide and the browser journeys.
- **Some parts are off:** invitations, email, webhooks, calendar links, API tokens, external connections, persistent folder mounts and uploads beyond a small size. A clear notice says that changes are wiped. The server refuses these capabilities even if a request skips the interface.
- **It has limits** on workspaces at once, on requests from one visitor and on sizes. At worst, the demo is busy for a while.
- **A public demo runs on its own server and address** with no credentials given to visitors and no connection to anything real. It is safe to expose because its workspaces, secrets and storage are temporary and isolated.

### Deployment modes

Hosted mode uses the normal sign-in and session flow.

Local mode creates one local Owner on first launch and opens straight into the app. Demo mode creates a temporary Owner for each short-lived visitor workspace and also opens straight into the app. Neither mode exposes a password, email link, invitation or sign-in screen.

These modes skip signing in, not the checks of who may do what. Every request still resolves to a person and goes through the same server actions, permission checks, history and activity rules. Local and demo are explicit startup modes; an ordinary hosted install never falls back to them. Demo-only restrictions are enforced by the server, not only by hiding controls.

## 15. Sign-in and security

**Version 1**

- Email and password, with sessions stored in the database so they can be revoked
- No public sign-up. People join only through an invitation, which is a link you copy
- Optional SMTP settings, which turn invitations and resets into emails
- Login rate limiting
- An activity log of sign-ins, permission changes, imports, deletions and corrected sends
- Webhook signing keys encrypted in the database

**Invitation and reset links.** They work once, last 7 days and can be canceled. Opening one only shows a form, and the link is used up when the form is submitted, so a chat app's link preview can't spend it.

**Password resets.** Anyone who manages people can create a reset link, but not for someone with a permission they lack or someone who also belongs to another brand. Those go to the install administrator, so running one brand never gives a way into another. A command in the container helps an Owner who is locked out.

**Phase 5: more ways to sign in.** Passkeys and outside providers come together, next to the HTTPS setup they need. Two-factor codes follow as a step of their own. The sign-in library already does most of it: Google, GitHub, Microsoft and Apple, any OpenID Connect provider such as Authentik, Keycloak or Authelia, and two-factor codes. Passkeys add one small package, loaded only where people sign in or change their own sign-in.

- **Still no public sign-up.** An outside provider never makes an account. Someone connects one when they accept an invitation, in place of a password, or later from their own profile while signed in. Accounts are never matched by email on their own, because that is a common way to take one over.
- **Out of sight until set up.** A provider's button only shows once it has an ID and a secret. A passkey is only offered when the app is opened over HTTPS at its own address, or on your own computer.
- **Set up in either of two places.** The install administrator adds providers in Settings, where the secret is kept encrypted in the database, which a hosted version needs. Or whoever runs the server sets them as server settings, which keeps secrets out of the database. A provider set by the server shows in Settings as set there, and can't be changed in Settings.
- **A password is optional, unless the install requires one.** By default, someone can sign in with only a passkey or a provider, and accept an invitation without choosing a password. The install administrator can require a password for everyone instead. Either way, nobody can remove their last way to sign in.
- **Two-factor codes can be off, optional, required for those who manage people, or required for everyone.** They are set in the same two places as providers. A passkey already counts as two factors, and a sign-in through a provider relies on the provider's own checks, so neither asks for a code.
- **A passkey belongs to one address.** Before the address changes, the app warns that passkeys will stop working there. Everyone then signs in another way, or with a reset link, and adds a new one.
- **Recorded.** Connecting or removing a passkey or a provider goes into the activity log, and so does the way each sign-in happened.

**Later:** single sign-on with SAML, which larger companies use.

**Personal details**

PocketOrganizer will hold other people's phone numbers and private notes, so:

- Types for people start private, and their fields aren't shared with websites until you say so
- The activity log names what changed, not the old or new values. Everyone can ask for it, and gets only what is about things they can see
- Sign-ins are forgotten after 90 days, and everything else in the activity log is kept
- Exports, calendar links and tokens that include a private type say so before they are created, and are recorded in the activity log
- The data folder isn't encrypted by PocketOrganizer. Use a host or disk that encrypts it

**Handling untrusted content**

- Formatted text is sanitized before display
- Uploads are checked by content, served so they can't run as scripts, and limited to 25 MB by default, which can be raised. Audio and video play in the page, but long videos belong on a video host
- Opening a file needs a sign-in and access to an entry that uses it. Only files in shared fields of something that was sent also get a public address, which is long and unguessable
- Zip imports are limited in size and can't write outside their folder

## 16. People and permissions

Permissions are set per person. A role is only a starting point: pick the closest one, then change anything for that person.

### Access to types

Each person has a usual level for all open types, and can have a different level for any particular type:

| Level | Can do |
|---|---|
| **None** | Nothing. The type doesn't appear at all |
| **View** | Read entries, their log and history |
| **Edit** | Add, change and trash entries, including the log and extra fields |

New open types follow each person's usual level. Private types ignore it: only Owners, whoever made the type, and the people you pick can see them.

### Other permissions

Each is on or off for each person. These are the starting points:

| | Owner | Admin | Editor | Viewer |
|---|---|---|---|---|
| Usual access to types | Edit | Edit | Edit | View |
| Plan, hold and record sends | Yes | Yes | Yes | |
| Import, export and calendar links | Yes | Yes | Yes | |
| Manage collections | Yes | Yes | Yes | |
| Delete for good | Yes | Yes | | |
| Change types, languages, channels | Yes | Yes | | |
| Manage members | Yes | Yes | | |
| Manage look and settings | Yes | Yes | | |
| Manage API tokens and webhooks | Yes | Yes | | |
| Transfer or delete the brand | Yes | | | |

- **An Owner always has everything**, and there is always at least one.
- A person's page shows all of this in one place, and marks what differs from their role.
- Changing one person never affects another.
- Permissions are set per brand. One person has one account and can be an Admin for one brand and a Viewer for another.
- When someone is removed, their name stays on their work.

### Rules that keep it safe

- **Nobody can give what they don't have.** An Admin without access to Contacts can't give it to themselves or anyone else. Only an Owner, or someone who already has it, can.
- **Nobody can change someone who has more than they do.**
- **The same permissions apply everywhere:** lists, search, counts, views, calendar links, collections, history, the activity log, exports, webhooks and the API.
- **Links don't leak.** You can only pick links from types you can see. Where an entry already links to something hidden from you, you see nothing of it, as if the field were empty, even when some of its fields are Shared. Lists, filters, sorting, search, history, notes and the values a running field had treat it the same way. Saving the entry keeps the link, also when you add or remove others beside it, so nothing anyone wrote is lost. A field that holds one link takes the one you choose instead. A link in a text, or in a note, to something hidden from you or that isn't there is only its words, in everything the app gives you, its files included. When you save the text, the link goes back around its words where those are still there, and deleting the words takes the link with it. What goes out when an entry is sent still follows its Shared fields.

In version 1, access is per type, not per field. To let Editors choose a post's author without seeing phone numbers, keep public profiles and private contacts as two types and link them.

Every check happens on the server, in the API, so people and tokens go through the same rules. Automated tests try to reach a hidden type through each of the routes above.

The first account is also the install administrator, who can add brands, set up email, make full backups and reset any password. With one brand this is simply the Owner, and the term never appears.

## 17. White label

- Name, logo, favicon, colors
- Sign-in page, browser tab, emails
- Names of types, fields and channels
- "Powered by" line, which can be turned off

These can be set in settings or by environment variables. Each brand has its own look. A custom domain per brand comes after version 1.

The interface text goes through a translation layer from the start. Version 1 ships in English, with French as the first translation to follow.

## 18. Data model

**Shared by the install**

| Table | Holds |
|---|---|
| `users`, `sessions`, `accounts`, `verifications`, `password_links`, `rate_limits` | Sign-in |
| `brands` | Name, key, look, time zone, default language, how many versions to keep |
| `members`, `invitations` | Who belongs to which brand, their starting role, usual access, levels for single types, and permissions |
| `install_settings` | Sign-in page look, email server |
| `jobs` | Scheduled work |

**Belonging to a brand**

| Table | Holds |
|---|---|
| `types` | Name, key, switches, open or private, field definitions (JSON), guidance |
| `languages`, `channels` | The lists, and whether a website reads a channel. Once channels come from a list (section 8), also the place each is from, its icon and its character limit |
| `entries` | Type, key, creator, values that don't vary by language (JSON), extra fields (JSON), deleted date |
| `versions` | Entry, language, values that vary by language (JSON) |
| `texts` | Formatted text, kept apart so that lists stay fast |
| `words` | Every text once more without capitals and accents, for searching |
| `log` | Entry, date, who, text, the field and value for a running field, and what it said before it was corrected |
| `log_links` | What notes link to, and the values of running links |
| `views` | Type, owner, shared or not, filters, sorting, grouping, columns, layout |
| `homes` | What each person has on their home screen |
| `calendar_links` | View, owner, included fields, secret address |
| `releases` | Entry, language, channel, going or not, planned, hold, channel text |
| `sends` | Release, when, who or what, link, note, exact copy of what was sent |
| `links` | Links between entries, from fields and text, in both directions |
| `revisions`, `revision_files` | Earlier versions of entries, and the files in them |
| `conversions` | How a field was turned into another kind, to read what was written in it before |
| `files`, `file_uses`, `log_files` | Name, type, size, description, and which entries and notes use each file |
| `tokens` | Name, types, access level, hash, expiry, last used |
| `webhooks` | Address, events, limits, signing key |
| `events`, `deliveries` | Messages to send, and the result of each attempt |
| `collections` | Name, the type or view it covers, its language, owner, marker |
| `collection_folders` | Collection, provider, local or remote folder identity, provider account, encrypted credentials, whether it is kept in step, sync marker and status, and how and when it last caught up |
| `collection_files` | Collection, entry, language, path, fingerprint, and the marker it last matched |
| `collection_clashes` | File, entry, both versions and the one they started from, and how it was settled |
| `activity` | Which person or token did what, when |

For a type without Languages, `main` is stored in place of the language.

Releases point at an entry and a language, not at a version, because a release can exist before its text does.

Field values are stored as JSON keyed by the field's permanent ID. That lets users reshape types without altering database tables. Formatted text is stored as Markdown.

## 19. Plan

**Phase 1: keep track of anything.** The detailed plan is in [docs/phase-1.md](docs/phase-1.md). Two of the riskiest parts are already measured: failed saves undo everything, and filtering by any field is fast. It starts by proving the third, that imported content survives the editor. Then container, a simple backup command, setup, sign-in, people and permissions, types, entries, running notes and fields, extra fields, links, the editor, uploads, history, and saved views. Ends with a check: starting from Blank, people can define several unrelated types, such as songs, craft projects and animals, in a few minutes each. Works as a single brand, with brands and languages already in the database and tests.

**Phase 2: dates, sending, and each entry as one thing.** Finished on 24 December 2026. The plan is in [docs/phase-2.md](docs/phase-2.md). Languages and translations, channels, the grid, sends and holds, and a light calendar. Then each entry becomes one thing, with its card and its page (section 9), what people do often takes fewer steps, and a list can be a board, where cards move through the options of a choice field. Boards are checked on a phone, by keyboard and with a screen reader, like the rest, before the phase ends.

**Phase 3: Markdown collections.** The plan is in [docs/phase-3.md](docs/phase-3.md). One entry as a Markdown file, then export and import with preview and suggested types, then a history of each type's changes, then collections: a type or a view managed as its folder of files, with the guide for AI agents, then keeping a collection in step with a folder on the server. It ends when someone feels they are managing their collection of Markdown things. Each part is planned from its journeys, and checked against "Ease of use" in section 9, like everything from phase 2 on. An entry goes out as a file from its own page and comes back by dropping it there, and an import's preview shows the cards of what it will make.

**Phase 4: connections and running anywhere.** The plan is in [docs/phase-4.md](docs/phase-4.md). Running on your own computer with no hosting, in a window of its own, and the same desktop app keeping a folder there in step with a collection on a remote server. Then calendar links, API tokens and reference, webhooks, and channels read by a website. It ends with a demo with sample data (section 14), which is the first journey of someone who has never seen the app.

**Phase 5: public release.** Adding more brands, full white labeling, the portable backup archive and restore, HTTPS setup, Google Drive folder sync, passkeys and sign-in through other providers, two-factor codes, published Docker image, deploy button, documentation.

**Next.** PostgreSQL with swapping in both directions, S3 and Vercel Blob storage, Vercel, then managed AWS.

**Later.** Custom domain per brand, an MCP server for AI agents, reminders and follow-up dates on notes, French interface, single sign-on with SAML, saved roles of your own, access limited by language or channel.

**Hosted version.** Each customer gets their own install with its own database. Hosting then adds sign-up, billing and limits around the same app everyone can self-host, and the backup archive lets customers leave with everything.

## 20. Decisions and open questions

### Decided

| Question | Decision |
|---|---|
| Name | PocketOrganizer. It was called CMessy until 16 December 2026 |
| Purpose | Keeping track of anything. Languages, sending and calendar are switched on per type |
| Kinds of thing | Defined by the user. None is built in, and no code or feature is specific to one |
| Running notes and fields | On any entry |
| Extra fields | On any entry, without changing its type |
| Filtering, sorting, grouping | By any field, at any time, saved as views. Nothing to set up |
| Home screen | Widgets that each person arranges: lists of their things, a light calendar and more |
| Calendar | A light one, as a widget that opens to a full month. Dates can also go to your own calendar app, one way |
| Translations (25 December 2026) | Only of what entries, notes and files say, as section 5 says. Types, fields, choices, views and channels have one name. Until then their names could be translated too, which put a list of names in each language in the type builder and in the dialogs of views and channels. Decided by the maintainer |
| Names translated before (25 December 2026) | Kept in the database, and never read or shown. Types, views and channels keep theirs where they were, in a column that nothing writes any more. An update moves those of fields and choices into their type's, because saving a type writes its fields again. Nothing more is needed: what nothing reads can't be shown, and what nothing writes can't be lost. Copies of what was sent keep the names they went out with. Chosen by the assistant, as the maintainer left the corrections to it |
| Missing required fields | A warning when something is marked as sent, not a stop |
| Backend | Our own, built into the app. No dependency on a backend platform |
| Language and framework | Node.js with React. Not Next.js |
| Database | SQLite in version 1. PostgreSQL next, with swapping in both directions |
| Hosting | Docker in version 1. Vercel, then managed AWS, afterwards |
| Tracking | A record of every send, with the exact copy, instead of a single "sent" mark |
| Scheduled posts on your site | The site decides what to show. A hold on our side blocks it |
| Text per channel | Optional. Channels use the main text unless given their own |
| API and webhooks | Both in version 1. The API reads and writes |
| Brands | Feels like one brand until another is added. Several share one database |
| Custom domain per brand | After version 1 |
| Permissions | Set per person, with access per type. Owner, Admin, Editor and Viewer are starting points |
| API rules | Coded errors, lists of 50 with a marker, unknown names refused, version marker needed to save |
| Files in a send | Kept as long as the send is |
| History | Newest 50 versions per entry and language. Notes, running fields and sends are never trimmed |
| Private types | Seen only by Owners and the people you pick. People start private |
| Markdown | Import and export, and collections kept as folders of files. The database stays the source of truth |
| Sign-in | Passwords first. Passkeys and outside providers in phase 5, then two-factor codes. Whether passwords and codes are required is a setting |
| Demo | A separate deployment in explicit demo mode, in phase 4. Each browser gets a private short-lived workspace seeded through the normal importer, and real installs never start in demo mode |
| Editor | Visual only. The app never shows Markdown, and a collection's files are Markdown for those who open them |
| Formatting | Only what Markdown can hold, so no colors, font sizes or columns |
| An entry | One thing: a card wherever it shows, and one page to add, read and change it, with its face, what is on it and its story. Empty fields are names to add, not empty boxes |
| Ease of use | A principle of its own. Every screen follows "Ease of use" in section 9, and is checked by journeys that someone who hasn't seen the code tries |
| Asking first | Only for what can't be taken back. Everything else is done at once, with Undo |
| Lists | A table, cards or a board, switched above every list and kept with a view. A list starts as cards when its type shows pictures in lists, and as a table otherwise. A board's lanes are the options of one single choice field, chosen on the type |
| Collections | A tidy folder of one Markdown file per entry, with the app's own small `.pocketorganizer` folder. Managed in the app first, then kept in step with a folder on the server or on someone's own computer through the desktop app, including when it is connected to a remote server. Google Drive joins in phase 5 |
| On your own computer | In phase 4, an Electron app with no hosting, a local Owner who doesn't sign in, a separate chosen collection folder and the same app and permission rules |
| Remote desktop folders (24 December 2026) | The Electron app can connect to one configured server and keep a chosen local folder in step with a collection there. The server remains the source of truth; the folder holds no credentials; Google Drive and other providers use the same rules later |
| Google Drive folders (24 December 2026) | In phase 5, a collection can be connected to one chosen Google Drive folder. The first connection follows the one automatic folder model, the database remains the source of truth, the same file and clash rules apply, and provider tokens stay encrypted in the app's database rather than in the folder |
| Dates | A date and time can be a day alone, which is the whole day and has no time zone. Where it ends begins at its start, moves with it, and can't come before it |
| A file that fits no field | A picture or a file dropped on an entry that no empty field takes becomes a field of that entry only. It was planned to become a note. Agreed on 23 December 2026 |
| An entry in the trash | The same page, with Restore at the top. It was planned to be faded too. Agreed on 23 December 2026 |
| Markdown in several languages | A type with Languages chooses one file for each language or one file with every language, as a setting of the type. Decided on 23 December 2026 |
| Boards in the menu and on the home screen | A Boards page in the menu gathers every board someone can see, of every type, and a board can be a home widget, where its cards move as on the full board, with Open in its corner to go to the full board, as the calendar has. Decided on 23 December 2026, and its cards move there since 25 December 2026 |
| A channel with no plan | Says "Not planned". It said "To do", which reads like a task. Decided on 23 December 2026 |
| Cards on the home screen's board (25 December 2026) | Move there by pointer, finger and keyboard, as on the full board, with Undo, and Open in the widget's corner goes to the full board. Until then, trying to move one opened the full board with it picked up |
| Boards keep their order (24 December 2026) | The order people put cards in is kept, one for each type, shared by everyone and every board of the type. The field that gives the lanes is a setting of the type, and a saved board may choose another. A board with a sort of its own follows the sort |
| Links to what someone can't see (24 December 2026) | Show nothing, as an empty value does, even when the entry they point at has Shared fields. They showed its Shared fields, or "Private entry" when it had none, which two testers read as a trace of something hidden. Nothing hidden is revealed, and hidden and missing get the same answer. Saving keeps such links. Shared still decides what is sent |
| Folders as they are (24 December 2026) | Someone can bring a folder of Markdown as it is and get a type and a collection of it. The app learns the folder's shape and writes back in it, adding nothing to its files. Before, every file followed the app's own layout, with an `id` at its top, which is now the shape of a folder the app makes |
| Languages in one file (24 December 2026) | A type with Languages writes one file for each language, the Default, or every language in one file, with the first language first. Two other ways stay in the rough version, for later |
| Coming back from a file (24 December 2026) | A file downloaded alone says which copy it was made from with `_version`, so that a change made in the app since is a clash and not quietly undone. A folder keeps that apart from its files |
| Links in a text to what someone can't see (24 December 2026) | Only their words, in what the app gives and in files. Saving puts each link back around its words where those are still there, and deleting the words takes the link with them. They were given with the ID of what they lead to |
| A file written again (24 December 2026) | Also when a file it links to was renamed or moved, and then only that link's address changes. Before, only when its entry changed |
| Channels from a list (25 December 2026) | A channel can be chosen from a short list, such as LinkedIn or Newsletter, which fills in its name, an icon, its format and its character limit, in step 3 of phase 4. Channels have an icon beside their name, one of the app's own drawings, never a company's logo. Phase 2 had decided that channels have no icon |
| Phases 3 to 5 (24 December 2026) | Phase 3 is Markdown collections. The local edition, folders for remote servers, the connections and the demo are phase 4, and the public release is phase 5 |
| The clock of plans and sends (24 December 2026) | Plans and sends go by the place's clock, so that one moment reads the same in the grid, the dialog and the story. For someone whose own clock is another, they name the place's zone, such as "Paris time". The spec said "shown in your time zone" before, and the dialog of a channel showed both clocks without saying which |
| Notices (24 December 2026) | A new notice takes the place of the one shown, so that Undo, and Ctrl or Cmd and Z, are always about the last thing done. A notice waited for the one shown before, so right after a plan, Undo took back the plan instead of the send |
| A file's details (24 December 2026) | Name only the entries someone can see that use it, and count only those. They said "It is also used somewhere you can't see", which reveals that something hidden exists. Everyone who uses a file sees a change to its name or description, as its details say |
| What an export lists (25 December 2026) | Only what the person making it can see, and it says so, so that it never reveals that hidden types exist. It said it listed the types that were left out |
| What a full export moves (25 December 2026) | Settings, types with their views and boards, entries, and their files with descriptions. Members, history, activity, the exact copies of sends, install settings that can hold a password, the trash, home screens, calendar links and the look stay out, and the backup moves them. It was "how you move one brand to another install" |
| Who wrote what an import adds (25 December 2026) | A note or send that a file adds to an entry already here is added by whoever brings the file, one file or a zip. One that comes with an entry being brought in keeps its writer's name, shown as "Alex Kim, from a file", and the history names whoever brought it in. Before, every note and send from a file had only the name of whoever brought it in |
| A type's history (26 December 2026) | A type keeps one list of its changes, shown for each field, and one change can be put back at a time, with Undo. A change of kind keeps its values with it, instead of in a removed field called "(before)", so putting it back gives back both. Asked for by the maintainer, in phase 3, after a "Category (before)" field brought back on 25 December 2026 couldn't be told apart from Category. How it works is in [docs/phase-3-history.md](docs/phase-3-history.md), which the maintainer agreed to on 29 December 2026 |
| License | MIT |

### Open

Nothing at the moment.

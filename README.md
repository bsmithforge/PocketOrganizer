<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="PocketOrganizer" height="64">
  </picture>
</h1>

**One tidy home for whatever you need to keep track of.**

You define the kinds of things that exist and what to record about each, whether that's contacts, events, blog posts, songs or craft projects. Small, self-hosted and open source.

**Status: early development.** You can set it up, invite people, define what you want to keep track of, and add entries that link to each other. Text is written in an editor with formatting, and can link to other entries. Any entry can have running notes, and fields that remember every past value. Pictures, sound, video and other files can be added to fields, texts and notes. Lists can be filtered, sorted, grouped, searched and saved as views to share. Every entry keeps its earlier versions, which say what changed and can be brought back. The home screen shows what each person puts on it, and the name, logo and colour are yours to choose. That is everything planned for the first phase. Entries can now also be written in several languages, and a type can be sent to channels, with a short menu on each entry for planning where each language goes and when, and a record of each time it went out, with an exact copy. Lists show the grid too, and can be filtered by it, such as what goes out this week on one channel in one language. Dates can show on a calendar, a small month on the home screen that opens to a whole one, together with what is planned to go out. An entry can be duplicated, and up to 100 changed together from a list. You can preview an entry from Recent changes by pointing at its name or moving to it with Tab. Each entry is one page that grows as it is filled in: its face says what it is and what it still needs, its values are text until someone changes them, and its story tells everything that happened to it. What can be taken back is done at once, with Undo. Lists show a table or cards, add entries one line at a time, and change a choice, a date or a switch where it shows. A picture, a file or a web address dropped on an entry goes where it fits. Boards, Markdown collections, import and export come next. The full design is in [SPEC.md](SPEC.md), and it is built in the order set out in [docs/phase-1.md](docs/phase-1.md), [docs/phase-2.md](docs/phase-2.md) and [docs/phase-3.md](docs/phase-3.md).

## What it will do

- Let you define any kind of thing, from scratch, from a template or from your existing Markdown files
- Keep running notes on anything, and running fields that remember every past value
- Write entries in several languages, field by field and side by side, each with its own history. Names of types, fields, options, views, files and notes can be translated too. Lists can be read in each language, and show what still needs translating
- Let any single entry have extra fields of its own
- Filter, sort and group by anything, and save the result as a view
- Feed dates to Google, Apple or Outlook calendars
- For things you publish, show languages against channels, with a record of every time each one was sent
- Import and export everything as Markdown
- Keep collections of entries as tidy folders of Markdown files, for you or an AI agent to work in
- Connect to other tools through a read/write API and webhooks
- Keep one brand simple, and hold several if you need them, with permissions set for each person
- Run as a single Docker container with its own database built in
- Run on your own computer, with no hosting
- Carry your branding instead of ours

## Run it

You need Docker. From a copy of this repository:

```sh
docker compose up -d --build
```

Then open http://localhost:3000. It asks for a setup code, which `docker compose logs pocketorganizer` shows. Settings, backups and updates are covered in [docs/running.md](docs/running.md).

| To read on | |
|---|---|
| [Guide](docs/guide.md) | A short tour for anyone who uses it |
| [Themes](docs/themes.md) | Changing how it looks, and making your own |
| [API](docs/api.md) | Every address, for connecting other programs. It may still change |

## Work on it

You need Node.js 24 or newer. [AGENTS.md](AGENTS.md) explains how the code is arranged and which rules it follows, for people and AI agents alike.

```sh
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app and updates it as you edit. `/parts` shows every part of the interface |
| `npm run check` | Checks types, formatting and code rules |
| `npm run api` | Writes [docs/api.md](docs/api.md) again |
| `npm test` | Runs the tests on SQLite and PostgreSQL. Nothing to install |
| `npm run test:browser` | Tests the built app in a browser. Run `npx playwright install chromium` once first |
| `npm run test:container` | Builds the image and tests it. Needs Docker |

## License

[MIT](LICENSE)

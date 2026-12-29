<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="PocketOrganizer" height="64">
  </picture>
</h1>

<p align="center">
  <strong>One tidy home for whatever you need to keep track of.</strong><br>
  Define the things you care about, then keep them together in one light, self-hosted app.
</p>

<p align="center">
  <a href="SPEC.md">Specification</a> ·
  <a href="docs/guide.md">User guide</a> ·
  <a href="docs/running.md">Running it</a> ·
  <a href="docs/api.md">API reference</a>
</p>

<p align="center">
  <img src="docs/brand/share.svg" alt="PocketOrganizer: one tidy home for whatever you need to keep track of" width="760">
</p>

> [!NOTE]
> PocketOrganizer is in active development. It is usable locally, but there is no published container image or hosted demo yet. The current build is being shaped in public, one phase at a time.

## Why PocketOrganizer?

Most tools make you choose what you are tracking before you begin. PocketOrganizer starts with a blank page: you define a **type**, give it the fields you need, and add entries. A type can be anything from people and events to songs, repairs, plants or sanctuary animals.

It is designed around a few simple ideas:

- **No type is special.** Contacts, blog posts and animals use the same general parts.
- **A thing, not a form.** Each entry has one card and one growing page wherever it appears.
- **Optional parts stay out of sight.** Languages, sending and calendar dates are switched on per type.
- **Keeping track comes first.** Publishing and calendars support the collection; they do not take it over.
- **Nothing is lost quietly.** History, backups, trash and Undo protect what people write.

## What is here now

| Keep track of | Work with it | Keep it yours |
| --- | --- | --- |
| Define types and fields without code | Filter, sort and group any list | Run it in one Docker container |
| Add links, files, rich text and per-entry fields | Save views and choose a table, cards or a board | Keep data in your own data folder |
| Add running notes and fields that remember past values | Search entries and notes | Use SQLite with no separate database to install |
| See an entry’s story and restore earlier versions | Add entries one line at a time | Change the name, logo, color and theme |
| Invite people and set access per type | Change choices, dates and switches in lists | Use it by keyboard, on a phone and in dark mode |
| Turn on translations, channels and dates only where needed | Plan and record sends, with an exact copy of what went out | Back up and restore the database and uploaded files |
| Turn a folder of Markdown you already have into a type and its entries | See what files would change before they come in, and undo it after | Take a list or everything out as Markdown files, and bring it back or into another install |

The current build also includes a home screen, saved views, boards whose cards move between lanes by pointer, finger or keyboard, a light calendar, bulk changes for up to 100 entries, duplicate entries, file uploads, one entry downloaded as a Markdown file and brought back, and a documented read/write API. See the [user guide](docs/guide.md) for the screen-by-screen tour.

## What is still being built

The roadmap is deliberately clear about what is not ready yet:

- **Collections**: manage a type or view as a tidy folder of Markdown files, including a guide for AI agents.
- **Local edition**: run the same app in its own window, without hosting a server, or keep a folder on your computer in step with a server.
- **Connections**: calendar links, API tokens, website channels and signed webhooks.
- **Hosted demo**: try the real app with short-lived sample data.

Google Drive and other cloud folders, live collaborative editing and built-in AI services are later ideas, not current promises. The [phase plans](docs/phase-1.md) explain what is done, what comes next and why.

## Run it

You need [Docker](https://docs.docker.com/get-docker/). From a copy of this repository:

```sh
docker compose up -d --build
```

Open <http://localhost:3000>. The first screen asks for a setup code. Get it from the container log:

```sh
docker compose logs pocketorganizer
```

Everything is kept in the `data` Docker volume, separate from the app image. If port `3000` is already in use:

```sh
PORT=8080 docker compose up -d --build
```

For a server people reach over the internet, put PocketOrganizer behind HTTPS and set `APP_URL`. Read [Running PocketOrganizer](docs/running.md) for settings, proxy limits, password recovery, themes, updates, backups and restore.

### Back up before you need to

Backups include the database, uploaded files, themes and app secret. Treat one like a password and copy it away from the server:

```sh
docker compose exec pocketorganizer pocketorganizer backup
docker compose cp pocketorganizer:/data/backups/<backup-name> ./
```

To restore, stop the app and pass the backup name to the restore command. Existing data is set aside rather than deleted. The full restore steps are in [docs/running.md](docs/running.md).

## Work on it

You need Node.js 24 or newer.

```sh
npm install
npm run dev
```

The development server runs the app with live updates. Visit `/parts` to see the interface parts in isolation.

| Command | Use |
| --- | --- |
| `npm run check` | Check types, formatting and layer rules |
| `npm test` | Run the tests on SQLite and PostgreSQL |
| `npm run api` | Regenerate [docs/api.md](docs/api.md) |
| `npm run test:browser` | Build the app and run the browser journeys |
| `npm run test:container` | Build the image and run container checks |

[AGENTS.md](AGENTS.md) has the code map, working rules and the order of the phases. Please read it before making a change.

## Read next

| If you want to… | Start here |
| --- | --- |
| Understand the product and its boundaries | [SPEC.md](SPEC.md) |
| Learn the everyday workflow | [User guide](docs/guide.md) |
| Set up, update or recover an install | [Running PocketOrganizer](docs/running.md) |
| Make or install a theme | [Themes](docs/themes.md) |
| Connect another program | [API reference](docs/api.md) |
| See how the work is ordered | [Phase 1](docs/phase-1.md), [phase 2](docs/phase-2.md), [phase 3](docs/phase-3.md) and [phase 4](docs/phase-4.md) |
| Understand the security checks | [Security review](docs/security-review.md) |

## License

[MIT](LICENSE)

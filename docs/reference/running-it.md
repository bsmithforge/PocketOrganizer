# Running, updating and testing

What operators deal with, and how the team keeps quality up.

## On a server

The site is built, then run as a Node process. Behind a proxy, the operator must set the public address, because sign-in and links depend on it. The scheduler only runs while the process does, so a host that puts idle apps to sleep breaks scheduled publishing.

On shutdown, the app stops taking new work, saves what is open and exits within 5 seconds. A public address reports that the app is running, with its name and version.

Docker is documented as a recipe for the site owner to write, not as a ready image. Starting a new site means creating a project, choosing a template, configuring, building and deploying. It is made for developers.

## Several copies at once

With PostgreSQL and cloud storage, several copies can share the work. Each feature had to be made safe for this: migrations, scheduled jobs, rate limits, caches and co-editing all coordinate through the database.

## Updating

Versions follow the usual convention: fixes, features, then breaking changes. An update tool shows what would change, updates the packages and writes a checklist with the relevant release notes and any database changes. It doesn't touch the database. The admin shows a notice when a new version is out.

Changing domain has its own guided process. It checks that the new address reaches the same install before switching, and gives people a way to sign in there, since passkeys don't move.

## Speed

- Within one request, the same question is only asked once.
- Results can be cached between requests. A change marks everything related as out of date. If the cache fails, the app reads the database.
- They count database queries for each public page and store the numbers with the code. A change that adds one shows up in review, and has to be justified.
- A monitor measures public demo sites from four regions, after every release and every half hour.

## Testing

- Tests use real databases, never stand-ins. Each test gets a fresh one. Engine-specific behavior is tested on both.
- Browser tests cover about 80 areas, including setup, sign-in, autosave, losing data in forms, locks, history, languages, accessibility and appearance.
- A bug fix comes with a test that failed before the fix.
- A test must be able to fail for a real reason. Tests that repeat the code back to itself are removed.
- Translations, formatting and the query counts are checked automatically on every change.

## For PocketOrganizer

**Same idea**

- One process, one folder, SQLite by default.
- Real databases in tests, on both engines.

**Different on purpose**

- **We ship a finished image.** No project, no build, no config file. This is our biggest advantage for people who aren't developers.
- Updating means pulling the new image. The database is copied first and updated on start.
- One copy at a time in version 1.

**Worth adding**

- **Shut down cleanly**, within Docker's 10 seconds: stop taking requests, finish the current job, close the database.
- **Warn about hosts that sleep**, in the docs and at start-up when we can detect one. Planned sends depend on the app staying awake.
- **An update notice** for Owners that can be turned off. It must send nothing about the install.
- **Browser tests for the paths that matter most:** setup, writing and saving, the grid, sending, and import. Five good ones are enough to start.
- **A guided domain change** isn't needed while we use passwords. Come back to it with passkeys.

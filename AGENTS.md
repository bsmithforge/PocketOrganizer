# Working on PocketOrganizer

For AI agents, and useful to anyone new here. It holds what isn't obvious from the code. Facts that change often are linked, not repeated.

PocketOrganizer keeps track of **any kind of thing its users define**. It is self-hosted, light, and has its own backend built in.

## Where to look

| Question | Read |
|---|---|
| What should it do, and why? | [SPEC.md](SPEC.md) |
| How should it feel to use? | [SPEC.md](SPEC.md), section 9: "Each thing is one thing" and "Ease of use" |
| What was built first, and what was decided on the way? | [docs/phase-1.md](docs/phase-1.md) and [docs/phase-2.md](docs/phase-2.md) |
| What is being built now? | [docs/phase-3.md](docs/phase-3.md). Finished steps are marked "(done)", and the later ones may still change |
| How should an entry and its card look and work? | [docs/phase-2-ui.md](docs/phase-2-ui.md), from the approved rough version |
| What comes after? | [docs/phase-4.md](docs/phase-4.md), a first draft, and the public release in [SPEC.md](SPEC.md), section 19 |
| How does a piece of work start, get handed over and end? | [docs/working.md](docs/working.md). Read it before starting |
| How is it run, set up and backed up? | [docs/running.md](docs/running.md) |
| How is it used? | [docs/guide.md](docs/guide.md) |
| What does each address of the API take and give? | [docs/api.md](docs/api.md), made from the code |
| What can a theme change? | [docs/themes.md](docs/themes.md) |
| How is it checked for security? | [docs/security-review.md](docs/security-review.md) |
| How do others solve this? | [docs/reference/](docs/reference/README.md). Notes only: follow the rules at its top |

Read the step you are working on, and the "left for later" lists of the steps before it. If the code and these pages disagree, find out which is right and fix the other.

## Principles

- **No type is special.** Animals, songs and blog posts are examples. No code may know about one. Templates make ordinary types.
- **Optional parts stay out of sight.** Someone who doesn't publish never sees the words "channel" or "language". With one brand, nobody sees the word "brand".
- **Keeping track comes first.** The calendar and sending are light parts beside it, not what the app is about. What calendar apps and publishing tools already do well is left to them.
- **A thing, not a form.** Each entry is one thing: the same card wherever it shows, and one page that grows as someone adds to it. Working is not enough. A screen also has to be quick and pleasant to use, and someone has to have tried it.
- **Light.** Think twice before adding a package. The limits are in the spec under "Size budgets".
- **Never lose what someone wrote,** and never reveal that something hidden exists. Hidden and missing get the same answer: "not found".

## Plans and decisions

More than one AI assistant works on PocketOrganizer. These keep the work from drifting apart.

- **Decisions come from the maintainer.** Each one is written, with its date, in the "Decided" table of its phase, and in section 20 of the spec if it changes what the app does. An assistant can suggest one, and says it is a suggestion until the maintainer agrees.
- **Never quietly undo a decision.** Reversing one that is written down, or moving work into or out of a phase, needs the maintainer first. The pull request says which decision changed, and why.
- **Build in the plan's order.** Work on the next step, after reading the steps before it. A new idea goes into the plan, as a step or under "Left for later", before it is built.
- **Nothing that matters stays only in a chat.** Work under way says where it stands in its draft pull request, so that the next conversation, or another assistant, can go on from there. [docs/working.md](docs/working.md) says how.
- **One place for each fact.** A page links to another rather than repeating it, so the two can't disagree. The spec says what the app does, a phase says in what order and when each step is done, and [docs/phase-2-ui.md](docs/phase-2-ui.md) says how the entry and its card look.
- **Write the way these pages are written.** Plain, short words, American spelling, and one line for each paragraph. Words such as "contract", "surface", "adapter" or "authoritative" have a plainer one.
- **A pull request says what it really does.** It names every new or changed address, records the focused or full security review (or says why one was not needed), and shows screenshots kept somewhere that lasts, never a link to a branch that will be deleted.
- **Keep `main` green.** When a check fails on `main`, fixing it comes before anything else.

## How the code is arranged

| Folder | Holds |
|---|---|
| `src/server/routes/` | Addresses. They check what arrives and call one action |
| `src/server/actions/` | Every rule, including who may do what |
| `src/server/data/` | The only code that runs queries |
| `src/server/markdown/` | Entries as Markdown files: reading and writing YAML, values and each shape of file. It runs no queries |
| `src/shared/` | Used by the server and the interface. `fields/` has one file for each kind of field |
| `src/web/` | The interface. `text/en.json` has every word in it |

- `npm run check` refuses imports that break these layers.
- An action takes `tools`, then the `person` who asks. Queries take the brand, and whatever says what that person can see.
- Each save is one transaction, with its links, files, search text and activity. Never call the sign-in library inside one, because that freezes the app.
- Queries have to work on **both SQLite and PostgreSQL**. Version 1 only offers SQLite, but the tests run on both.
- A query on a table with a `language` names one, unless it is about all of them, as when deleting. The language a type is written in first is kept as `main`, together with what all languages share, and every other one under its code. Go through `keyFor` and `bySide` in `data/languages.ts` rather than writing a code into a query.
- Never run a query for each item of a list. `test/server/queries.test.ts` counts them.

## Rules that are easy to break

- **Never change a migration that is on `main`.** Add a new one to `src/server/data/migrations/` and list it in `index.ts`.
- **A new address** says what it does with `about()`, right beside it: who may use it, what it takes and what it gives. Its answer needs a shape in `routes/answers.ts`. It also goes into `test/server/reach.test.ts`, with a request that would work. Then run `npm run api`, which writes `docs/api.md`.
- **Refuse unknown names** in requests with strict Zod shapes. Never ignore them.
- **Words for people** go in `en.json`, never in the code.
- **No left or right in class names.** Use start and end, so that right-to-left languages work. A test checks this.
- **Colors** come from `look.css`, where they all follow from one brand color.
- **Themes** build on colors, fonts and the names of parts. Use `panel()` for anything with an edge around it and `asButton()` for a link that looks like a button, and keep every `data-slot`. A new or changed name goes into `docs/themes.md`.
- **Everything works by keyboard,** in dark mode and on a phone.
- **No empty boxes, no "Are you sure?"** A value has no box until someone reaches for it, and an empty field is a name to add. What can be taken back is done at once, with Undo. Only what can't be taken back asks first.
- **A hint that explains a button** means the button needs a better name. What is rarely used goes in the "⋯" menu.
- **An entry shows the same card everywhere.** Search, links, lists and the calendar use the one part for it, never a look of their own.

## Style

- Plain, short words in names, comments, messages and documents. Write for someone who isn't a programmer wherever they might read it.
- Comments say why, not what. Most code needs none.
- Match the code around it, and prefer less code.
- Split a file before it reaches about 600 lines, where one part can stand on its own.
- Commits have a short title and a list of what changed, as someone using the app would say it.

## Commands

You need Node.js 24 or newer. Older ones fail in confusing ways.

| Command | Use |
|---|---|
| `npm run dev` | Runs the app. `/parts` shows every part of the interface |
| `npm run check` | Full types, formatting and layer check. Run it after a related batch of code changes and before opening a pull request; use a focused check while iterating, and `git diff --check` for a docs-only edit |
| `npm run api` | Writes `docs/api.md` again, after an address or an answer changed |
| `npx biome check --write src test` | Fixes formatting |
| `npx vitest run --project tests` | Tests of the rules, on both engines. Add part of a file name to run fewer |
| `SHOW_SPEED=1 npx vitest run --project speed` | Speed with 10,000 entries. Run it alone |
| `npm run test:browser` | Builds, then tests in a browser. `BROWSER=chrome` uses the Chrome you have |
| `npm run test:container` | Builds the image and tests it. Needs Docker |

While working, use the smallest relevant test for the part being changed. Run the full test suite, browser suite and container checks when preparing a pull request or reproducing CI; the required CI checks are the merge gate.

## Before a step is done

1. Its "Done when" holds, and someone has looked at it in a browser. A screen that is new or changed was tried as a rough version first.
2. Its journeys passed, tried by someone who hasn't seen the code: a person, or an AI assistant with only a browser and the journey. What still gets in the way is written in the step, with why. What its common tasks take is measured again, as the phase's "Ease of use" says, and the pull request shows the screens that changed, wide and on a phone.
3. New behavior and security rules have regression tests. Break a high-risk rule on purpose to see that its test notices; cosmetic and refactor-only changes do not need failure-injection tests.
4. The complete `/security-review` has read the pull request before it is merged, and what it found is fixed or explained in the pull request. Run a focused review sooner when a change adds or alters an address, sign-in or session handling, permissions, file or archive handling, an outbound connection, public output, a token, a storage path, an update path or a deployment mode. Follow [docs/security-review.md](docs/security-review.md).
5. These are up to date, in the same change:
   - `docs/phase-…`: the result, what was decided and why, what was left for later
   - `SPEC.md`, if what it does differs from what was planned
   - `docs/running.md`, if a setting or the way to run it changed
   - `docs/guide.md`, if people use something in another way
   - `README.md`, if it can do something new
   - This file, if a rule or folder changed

## How changes reach `main`

- Nobody pushes to `main`. GitHub refuses it.
- Each step, fix or update gets a branch of its own, named for what it does, such as `phase-2-sends`. Open its pull request as a draft at the start, so the checks run from the first push.
- A pull request brings it to `main` as one commit. Write its title and description as for a commit: a short title, then a list of what changed, as someone using the app would say it.
- The checks have to pass first, and CodeQL must find nothing serious that is new.
- Dependabot opens pull requests of its own. Read what changed before merging one.
- A flaw goes in a private advisory, never in an issue. See [SECURITY.md](SECURITY.md).

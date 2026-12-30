# How we work

For whoever picks up work here: a person, or an AI assistant in a new conversation. [AGENTS.md](../AGENTS.md) has the rules. This page says how a piece of work starts, how it is handed over, and what has tripped us before.

## One conversation, one piece of work

A conversation takes one part of a step, one fix or one question, and ends when its work is pushed. An assistant reads its whole conversation again at every turn, so a long one costs more in rereading than in work, and what it knows is lost when it ends.

So nothing that matters stays only in a chat:

| What | Where it goes |
|---|---|
| Where work under way stands: done, next, undecided | The description of its draft pull request, under "Where it stands" |
| What was built, what it measured, and what was left for later | Its step in the phase's plan, or a page of its own that the step links to once it is long, as [export and import](phase-3-export.md) has, so that the plan stays quick to read |
| A decision, with its date | The "Decided" table of its phase, and section 20 of the spec if it changes what the app does |
| A rule everyone has to follow | [AGENTS.md](../AGENTS.md) |
| Something that tripped us and will again | "What trips people up", below |

## Starting

1. Fetch, then read the open pull requests. Each draft says where it stands.
2. Read AGENTS.md, the step you are on and what it links to. Phases 1 and 2 are finished: search [phase-1.md](phase-1.md) and [phase-2.md](phase-2.md) for what you need instead of reading them through.
3. See whether someone else is changing the same files. If so, take another part or wait. Work in a folder of your own, with `git worktree`, when another assistant is using the main one.

To start an assistant, tell it which part to do and where to stop:

> Continue PocketOrganizer. Read AGENTS.md, docs/working.md and step 3 of docs/phase-3.md. Do part 1 only, on its own branch with a draft pull request. End by writing where it stands in the pull request.

An assistant that can't open the repository needs AGENTS.md, this page and the step attached.

## While working

- **Commit and push small pieces** to the branch as they work. Add files by name, so that nobody else's unfinished work goes along. Commit before bringing `main` in.
- **Fix what you find.** Bugs, missing tests, wrong words and leftovers don't need a question first. Say afterwards what was done.
- **Bring the maintainer what is theirs:** a change to what the app does, a written decision to reverse, work to move between phases, and every merge into `main`.
- **Match the assistant to the job.** The strongest is for design, hard bugs and security. A lighter one does well at building an approved rough version, writing tests and trying things in a browser, and the lightest at running tests and reporting.
- **Let GitHub run everything.** Locally, run the check and the tests of the part you are changing, and the speed test when a query changes. A branch without a pull request gets no checks.

## Asking the maintainer

- Look in the "Decided" tables first. The answer may be there.
- Say what someone sees in the app today, what goes wrong, and what would change, with real names and values. Leave the code out.
- Give the choices, say which one you would pick, and end with one question.

## Words on the screen

Words that look fine in `en.json` can read wrong once a real name is in them. A date field called Start gave "Start today", which reads as an order.

- Read each new or changed word where it shows, with real names in it.
- A fact reads as a fact, such as "Start: today". Only a button reads as something to do.
- A control and its name show only where they can be used.
- The standard choice is called "Default".
- If a screen needs a paragraph to explain it, change the screen.

## Handing over

End by putting this in the draft pull request's description:

```
## Where it stands
- Done: what works, and the commit it is in
- Next: the first thing to do
- Undecided: each open question, with what you would pick
- Checked: which tests and reviews ran, and on which commit
- Unfinished: anything not pushed, and where it is
```

Leave out a security finding that isn't fixed yet, because anyone can read a pull request. [The security review plan](security-review.md) says where it goes.

When the work is ready, replace it with the final description, because that becomes the commit on `main`.

## After someone else has worked

- Fetch, and read what was merged and what each branch and folder holds, before going on with anything that was stopped. It may be done already.
- Hold it against the "Decided" tables and the way these pages are written. Fix what slipped on the next branch.
- A report is a claim. Read the change, and run its tests, before passing it on as done.

## What trips people up

- **Two branches can add a migration with the same number.** The one that merges second takes the next number, and the tests that rebuild an older install need its name too.
- **`npm install` can rewrite `package-lock.json`** and drop the `libc` lines of packages nobody touched. Commit only the lines for the package you added.
- **Tests run out of time on a busy computer.** Run the ones that failed again, alone, before believing them. The speed test means nothing while something else is running.
- **Dates in tests break at midnight, at the end of a month and over New Year,** when a day also shows its year. Work out the day from what the screen shows, or fix the clock.
- **Two copies of the browser tests** need a port each: `TEST_PORT=3950 npm run test:browser -- calendar`.
- **Restarting the container keeps the old code.** `docker compose up -d --build` brings in the new.
- **A branch that lacks a migration the data has already had won't start.** Give it data of its own, with `docker compose -p another-name up -d --build`.
- **Screenshots in a pull request** go in a commit under `shots/`, linked by that commit's full number, and the next commit takes them out again.

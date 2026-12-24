# Security review plan

We have many tests, but they only check what we thought of. This plan looks for what we didn't think of.

The code is public, so whoever attacks PocketOrganizer can read it first. AI has made that cheap: reading a whole public codebase for bugs no longer takes weeks. So the review starts from the code, as an attacker would, and not from the outside.

It has three parts:

1. **Automated checks on every pull request.** These are cheap and never stop.
2. **A focused review for risky changes.** It follows the changed parts instead of repeating the whole review.
3. **A full review before a step reaches `main`.** It includes attacker agents against a throwaway copy of the app, aimed at what fixed tests can't catch.

## In proportion

PocketOrganizer has three trust boundaries by phase 4: a hosted install with invited people, a local desktop app with one built-in Owner, and a public demo with temporary Owners. Here are the risks, most serious first:

1. A member sees or does more than they may. [test/server/reach.test.ts](../test/server/reach.test.ts) already tries every address as someone missing each permission.
2. A stranger gets in, through setup, signing in, a public demo workspace or a link.
3. Something one member writes runs in another member's browser, desktop renderer or agent.
4. A local process crosses the Electron/server boundary, or a folder crosses the approved filesystem boundary.
5. From phase 4 on, tokens, webhooks and public file and calendar addresses.

A paid penetration test isn't worth it yet. It may be before a hosted version.

## Ground rules

- **Only ever a throwaway copy.** Each attacker gets its own app, with its own data folder in a temporary folder and its own port. Never the app on port 3000, never a real install, never real people's details. Demo tests use a separate disposable deployment, never a public or production demo.
- **Nothing leaves the test boundary.** Local attacker copies talk only to their own copy, on `localhost`. Demo copies have outbound network, email and external connections blocked. No test sends real data to an outside service.
- **Agents read the code but never change it.** Fixes happen in the main session, one at a time.
- **Every finding is shown, not guessed.** It comes with the exact requests that did it, what should have happened, and what did. A finding nobody can repeat is a lead, not a finding. AI agents often report problems that sound real and aren't, so the main session runs each one again before it counts.
- **Every finding becomes a test** before it is fixed, and the test fails first. That is the same rule as for any new rule in [AGENTS.md](../AGENTS.md).
- **Findings stay private until fixed.** They go in a draft security advisory on GitHub, never in an issue or in this file. This file gets a one-line summary once the fix is out.

## What we protect

| Worth protecting | Where it lives |
|---|---|
| Private types and the people's details in them | Entries, history, search words, files, activity, copies kept with sends |
| That a hidden thing exists at all | Every answer: "not found" must look the same for hidden and missing |
| Sessions and passwords | `sessions`, `accounts`, cookies, password and invitation links |
| The app secret and setup code | The data folder, the log, backups |
| Each brand's content, apart from the others | Every query that takes a brand |
| Collection folders and sync state | The chosen or approved folder, archives, temporary files and `.pocketorganizer` data |
| API tokens, webhook keys and public bearer links | Token hashes, encrypted keys, URL secrets, logs, referrers and delivery records |
| The local desktop boundary | Electron's renderer, IPC, loopback server, install secret, update packages and app-data permissions |
| Demo visitor data | Temporary databases, uploads, workspaces, logs, caches, backups and cleanup records |

## Part 1: automated checks on every pull request

| Check | What it does | Where |
|---|---|---|
| `SECURITY.md` | Tells people how to report a flaw privately, and what to expect back | The top of the repository |
| Private vulnerability reporting | Turns that into a form on GitHub, which opens a private advisory | The repository's security settings |
| CodeQL | Reads the code for known kinds of flaw on each pull request. Free for public repositories | Code scanning, default setup |
| Dependabot alerts and security updates | Warns when a package we use, or the image we build on, has a known flaw, and opens a pull request to fix it | The repository's security settings |
| Dependabot version updates | Keeps everything up to date once a month, with small changes together in one pull request | `.github/dependabot.yml`, for npm, Docker and GitHub Actions |
| `/security-review` | Reads the complete step change for flaws before it reaches `main`; a focused review can run sooner for a high-risk change | Added to "Before a step is done" in [AGENTS.md](../AGENTS.md) |

`npm audit` finds nothing today. Dependabot keeps that true after today.

## When to run the deeper review

The automated checks run on every pushed pull-request change. While working, run the smallest relevant test or check for the part being changed. Run the full checks when preparing a pull request or reproducing CI; the required CI checks are the merge gate. A documentation-only change needs the document checks, not a full application security review.

Run a focused security review sooner when a change adds or alters an address, sign-in or session handling, permissions, file or archive handling, an outbound connection, public output, a token, a storage path, an update path or a deployment mode.

Run the complete `/security-review` once against the full pull-request diff before a step is merged to `main`. It does not need to run again for every commit in that pull request unless the change adds another high-risk part or the review finds a new one. The pull request records what was checked and any finding that remains open.

## Part 2: reading the code

The backbone is **OWASP ASVS** (the Application Security Verification Standard) at **level 2**, the level meant for apps that hold personal details. It lists what a safe app does, chapter by chapter. For each area below, an agent with the code goes through the chapters named, then through our own questions, which come from what is special about PocketOrganizer.

Each area ends with a short note: each requirement met, not met, or doesn't apply, and any leads for part 3.

| Area | ASVS chapters | Files | Our own questions |
|---|---|---|---|
| Who is asking | Authentication, Session management | `src/server/access.ts`, `routes/app.ts`, `routes/open.ts`, `data/sign-in.ts`, `actions/session.ts`, `actions/setup.ts` | Is any address before the sign-in check that shouldn't be? Does the session of someone removed from the brand stop working? Sign-in always picks someone's first brand: what changes once there are several? |
| Guessing | Authentication | `data/limits.ts`, `routes/visitor.ts`, `actions/links.ts` | Is there a limit per email as well as per visitor? What does a wrong `TRUSTED_PROXIES` let someone do? Can the setup code be guessed from many addresses? |
| Permissions | Authorization | `src/shared/access.ts`, `actions/members.ts`, `actions/invitations.ts`, `actions/links.ts` | Can anyone give more than they have, change someone with more, or get a password link for an Owner? Does `fillAccess` keep hidden types safe on every path? |
| Hidden and missing | Authorization | Every action that takes an id | Do hidden and missing give the same code, message and about the same time? Do counts, search, linked-from, field values, history, activity, sends and files give anything away? |
| Requests and queries | Validation and business logic, Secure coding and architecture | `routes/shapes.ts`, `routes/input.ts`, `src/server/data/` | Does any `sql` hold text that came from a person? `history.ts` builds a JSON path from a field id: can a field id ever hold a `"`? Does any `GET` change anything? |
| Formatted text and copies | Encoding and sanitization, Web frontend security | `src/shared/fields/`, `src/web/write/`, `actions/copy.ts`, the headers in `routes/app.ts` | Are `javascript:` and `data:` links refused everywhere text comes in: typing, pasting, Markdown, restoring from history? Is the copy made for sending clean, since it is pasted into other tools? |
| Forged requests and framing | Web frontend security | `routes/visitor.ts`, `routes/app.ts` | Are there browsers that send neither `Sec-Fetch-Site` nor `Origin` on a form post? |
| Files and themes | File handling | `routes/files.ts`, `actions/file-check.ts`, `actions/files.ts`, `routes/themes.ts`, `data/themes.ts` | Which kinds are shown in the page rather than downloaded? Can a file pass as a picture and still be markup? Is the size limit counted on what arrives, not on what `Content-Length` says? Can someone open a file through an entry they can't see? Can a theme's path leave its folder? |
| Secrets, backups and the container | Cryptography, Data protection, Configuration | `src/server/backup.ts`, `src/server/settings.ts`, `data/folder.ts`, `Dockerfile`, `compose.yaml` | Can a restore write outside its folder? Are backups readable only by the app? The image has no `USER` line, so it may run as root: does it need to? |
| Errors and the activity log | Security logging and error handling | `src/server/problem.ts`, `actions/activity.ts`, `data/activity.ts` | Does an error ever show what the server log holds? Does the activity log record who did something from the session, never from what the request says? |

### Someone posing as someone else

The app can't stop someone pretending to be a colleague in an email. It can make sure that this doesn't get them far. One check, as part of the review:

- Two members can't be confused: names that look the same, or use characters that look alike, show something that tells them apart.
- An invitation page says who sent it and for which place.
- Nobody can make a password link for someone with more access, or for someone in another brand. The spec already asks for this. Check that it holds.
- The activity log can't be made to name someone else.

## Part 3: attackers

Before this part, a small start script makes a throwaway hosted copy. It sets up an install with a known setup code, adds an Owner, an Admin, an Editor and a Viewer, and fills in sample types, one of them private. Each attacker gets its own copy, the people it may sign in as, the code, and [docs/api.md](api.md). Phase 3 adds separate harnesses for a local Electron copy and a public-demo copy: neither may reuse the hosted copy's database, secret, port or workspace.

**A standard scan first.** The OWASP ZAP baseline scan runs against a copy. It finds missing headers, weak cookies and similar mistakes, without our having to look for them.

**Then three attacker agents**, each aimed at what reach.test.ts can't catch:

| Attacker | Starts as | Tries to |
|---|---|---|
| **Through someone's browser** | An Editor, and a page on another site | Leave text, a file name, a type or field name, an upload or a pasted page that runs code when the Owner opens, copies or downloads it. Make a change in the Owner's name from another site, or show the app in a frame |
| **The way in** | Nothing but the address, then a member who is removed | Claim the install, guess a password or a code, reuse an old or used link, learn whether an email has an account, keep using a session, cookie or link after being removed |
| **Chains** | A member with little access | Join features to reach what no single address gives: upload a file and get it into a private entry, restore history across a change of type, follow links, sends and copies, convert a field, read the activity log |

Each agent writes its results into one file in a temporary folder, in this shape:

```
Attacker: Chains
Result: found | lead | nothing
What: one sentence
Steps: the exact requests, in order
Expected: what should have happened
Got: what happened
How bad: high (reaches hidden data or more access) | medium | low
```

## After the review

1. Each finding gets a draft advisory, then a test in `test/server/` that fails, then the fix, then the test passes.
2. Leads that turned out fine go into the area's note, so the next review doesn't chase them again.
3. A summary goes into the phase document of the time.
4. Each phase's "Done when" gets a line: `/security-review` was run on its change, and anything new that can be reached from outside went through part 2 and part 3 again.

## What phases 3 and 4 have to plan for

Phases 3 and 4 add the most that can be reached from outside, so their plans cover these from the start, not after:

- **AI agents with Write tokens.** Text in an entry is written by people, and an agent reads it. Someone can write words meant to steer another person's agent. The API can't stop an agent from following them, but it can keep the damage small: a token never does more than the person who made it, only reaches the types chosen for it, and everything it does shows in the activity log under its name.
- **Leaked tokens and command lines.** A recognizable start, so that code hosts can spot one, a limit on requests per token, and an expiry date offered when one is made. Tokens must not appear in URLs, referrers, shell arguments, generated scripts, logs or error messages. Revoking or expiring one must stop it on every address, including bulk and import addresses.
- **Archives, Markdown and collection folders.** Import and sync must refuse absolute paths, `..`, symlinks, junctions, hard links, duplicate names and names that collide after Unicode or case folding. Limits cover compressed and expanded bytes, file count, nesting, YAML aliases and work time, not only `Content-Length`. A preview and its apply step must not be separated by a change that makes it write somewhere else. No file operation may leave the chosen or approved folder, and `.pocketorganizer` cannot change the collection's owner, path or permissions.
- **Folder sync races.** A watcher must survive a file being replaced, renamed, removed or changed while it is reading it, and must catch up after a crash or restart. It must not follow a mount or a link outside the approved root, overwrite an unrelated file, or turn a flood of changes into unbounded memory, queries or worker processes. The server must never let an ordinary person choose an arbitrary path on its own filesystem.
- **Webhooks.** Their requests must never reach the server's own network, including after a redirect or a second name lookup. Only intended schemes are allowed; IPv4-mapped IPv6, alternate address forms, DNS rebinding, proxy settings, credentials in URLs, response bodies, timeouts, TLS checks, retry storms and looped events all need tests. Signed deliveries need a timestamp or nonce so a captured request cannot be replayed.
- **Public copies and calendar links.** Long and unguessable is not enough: scope, revocation, cache headers, referrers, search indexing, timing and error responses must not reveal hidden entries or private fields. Calendar text must not allow line injection or script content, and a public copy must not make a private file, log, draft or hold public by following a link.
- **The local Electron edition.** Loopback is not an identity boundary: another local process can call it, and a remote page must not be able to use it as a bridge. The app needs an install-scoped secret, an origin and navigation allowlist, a locked-down renderer, no remote code or Node APIs, a single-instance/data-folder lock, safe shutdown, and OS-protected app data. Collection paths need the same link, mount, race and permission checks as server folders. Updates and their backups need signature, rollback, downgrade and permission checks.
- **The remote desktop folder client.** Remote mode must connect only to the one exact configured server origin, keep its session separate from other servers, and never start or expose a local PocketOrganizer server in that mode. The server may receive only files from the chosen local folder through the sync protocol; it must never receive or choose an arbitrary local path. A stopped client, a lost connection, a changed server, and a changed folder must all catch up or report a clash without losing data or replaying a write.
- **The hosted demo.** Demo mode must be an explicit startup mode that fails closed, never an unauthenticated fallback for a real install, and never shares a data folder or secret with one. A workspace handle must not be a trusted client-supplied id. Each browser needs a separate temporary Owner and workspace, with reset, expiry and restart races covered. Quotas must cover CPU, memory, disk, files, uploads, archive expansion, requests, connections and concurrent workspaces. User data must not remain in logs, backups, caches, crash files, metrics or a reused temporary folder, and the demo must have no outbound network or persistent mounts.
- **Mode and identity selection.** Local, remote and demo mode must be chosen at startup, never by a request header, cookie, query or path. Every request must resolve to an internal person and workspace before it calls an action, and an ordinary hosted install must never fall back to a temporary Owner. Remote mode must not silently switch servers or become local mode. Skipping signing in must not skip the checks of who may do what, history or activity recording.
- **Backups and path overlap.** The app-data folder, a collection root, temporary extraction folders and backups must be separate and must not contain or redirect into one another. Backup and restore must refuse links and unsafe paths, protect SQLite sidecar files and permissions, and not revive sessions, revoked tokens or public-link secrets that should no longer work.
- **Abuse of new work.** Search, Markdown parsing, archive expansion, file watching, conflict creation, API bulk calls, webhook retries and demo resets can all be used for denial of service. Every new queue and limit needs a bound, a per-person or per-workspace limit where it makes sense, and a safe result when the limit is reached.

Phase 5's passkeys, outside providers and two-factor codes get the same review when they come.

### Review questions for phases 3 and 4

These questions are part 2 of the review for phases 3 and 4, not optional hardening after it:

| New part | The review must show |
|---|---|
| Import, export and collections | An archive or file cannot write outside its destination, consume unbounded resources, smuggle in a link, or change what the next sync considers trusted. Export contains only what the person can see, including through a saved view or a language. |
| Folder sync | The configured root is checked at use time, not just when it is saved. Links, mounts, case changes, Unicode names, partial writes, concurrent changes and restarts cannot cross the root or lose an entry. A server user cannot select an arbitrary host path. |
| Deployment mode and built-in Owner | Mode is fixed by trusted startup configuration. A request cannot turn a hosted install into local or demo mode, choose a different workspace or person, or bypass the normal action, permission, history and activity checks. |
| API and AI agents | Every new address applies the token's brand, type, access, expiry and revocation. Tokens are absent from URLs and logs; generated command-line help does not put secrets in shell history; repeated writes are safe or explicitly refused. Prompt-like entry text cannot grant an agent more access. |
| Webhooks | URL validation is repeated when connecting and delivering, after every redirect and DNS lookup. Delivery has bounded time, size and retries, a non-replayable signature, and no path to private, loopback, link-local, metadata or local-file addresses. |
| Calendar and public copies | A guessed or leaked link has no useful enumeration signal, can be revoked, does not leak through referrers or caches, and returns only the exact shared copy. Calendar and Markdown output cannot inject headers, HTML or script content. |
| Electron local mode | A second local process cannot take over the app, read another install's data, or use the app as an open local proxy. The renderer cannot navigate to or load remote code, and an update cannot replace the app or database without verification and a recoverable backup. |
| Remote desktop folder mode | The desktop app cannot connect to an unapproved origin, leak one server's session to another, make the server read outside the chosen folder, or apply a folder to a different collection without an explicit connection. Lost connections, restarts, duplicate delivery and clashes are safe. |
| Hosted demo mode | A visitor cannot name, reuse or race another workspace, reach a real-install route, enable a disabled capability, make data survive cleanup, or mutate another workspace through a third-party form or ambient cookie. The service remains usable under hostile uploads, archives, resets and concurrent visitors. |

### New attacker journeys

Part 3 adds these journeys to the three existing attackers:

| Attacker | Starts as | Tries to |
|---|---|---|
| **Through a collection folder** | A person who can upload an archive or choose a collection folder | Use traversal, links, mounts, duplicate names, Unicode collisions, a changing file or an oversized archive to read or write outside the approved folder, overlap app data or backups, corrupt another collection, or exhaust the server |
| **From the local computer** | A second local process or a page open in another browser | In local mode, find the local port, call the API without the Electron secret, steal the local Owner, navigate the renderer to remote code or use it as an open proxy; in remote mode, read another install's data or keep using the server after the app stops |
| **Through a remote desktop folder** | A person with access to the desktop app, server or chosen folder | Apply a folder to the wrong server or collection, read or write outside the chosen root, replay a stale change, lose a change during a restart, or use a remote server to probe the local computer |
| **Across demo visitors** | An anonymous visitor with a browser and a workspace cookie | Guess or swap a workspace, race reset or expiry, read another visitor's entries or uploads, enable a disabled integration, recover wiped data, or use the demo for a resource-exhaustion attack |
| **Against an outbound connection** | A person allowed to create a webhook or calendar link | Use redirects, DNS changes, alternate IP forms or a slow endpoint to make the server call internal services, leak secrets, amplify retries, or expose private content through a public response |

## Order of work

1. Part 1: `SECURITY.md`, private reporting, CodeQL and Dependabot. About an hour.
2. While working, run focused checks for the changed parts.
3. The start script for throwaway copies.
4. Part 2, the most important areas first: who is asking, permissions, hidden and missing, formatted text, files.
5. At the pull-request merge gate, run the full `/security-review` on the complete diff, then Part 3: the ZAP scan, the existing attackers and the phase's journeys in parallel.
6. Put the findings and evidence in the phase's document, then finish the plan for the next phase.

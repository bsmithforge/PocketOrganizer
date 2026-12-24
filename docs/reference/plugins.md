# Plugins

How others extend the reference app. PocketOrganizer has no plugins in version 1, so this page is here for later.

## Two kinds

| | Trusted | Sandboxed |
|---|---|---|
| Runs | Inside the app, with full access | In a separate, isolated process |
| Installed by | A developer, followed by a new build | An administrator, with one click |
| Permissions | Everything | Only what it declares and an administrator approves |
| Interface | Its own React screens | A description in JSON that the app draws |

Sandboxed plugins come from a signed registry. Installing one shows what it wants to do. If an update asks for more, the administrator must agree again.

## Hooks

Plugins react at set moments: before and after saving, publishing, scheduling, deleting, uploading, emailing and commenting.

- "Before" hooks can change the data or refuse the action, with a reason shown to the person.
- "After" hooks only react. They can't undo anything.
- Each hook has a time limit, 5 seconds by default. The plugin says whether its failure stops the action or is only logged.
- Some jobs allow a single provider, such as sending email.
- A plugin gets only the information that its permissions cover.

## Other parts

Plugins have their own storage, scheduled jobs, API routes, a settings form built from a description, dashboard cards, new field kinds and editor blocks. A broken plugin screen is contained, so the rest of the admin keeps working.

Official plugins cover forms, embeds, an activity log, webhooks, a color field, comment moderation and AI search.

## The cost

This is a product in its own right. It includes a registry, signing, review, moderation, a sandbox runtime, a command-line tool, a testing kit and compatibility promises for every hook.

## For PocketOrganizer

**Different on purpose**

- Our extension points are the API and webhooks. An automation tool or a small script can do most of what a plugin would, without running inside the app or being able to break it.
- The activity log and webhooks are built in.

**Worth adding**

- Keep a clear internal list of events: entry saved, send recorded, release due. Webhooks and the activity log both need it now, and plugins could use it later.
- If plugins are ever added, begin with the sandboxed kind. Full-access plugins are hard to take back once people depend on them.

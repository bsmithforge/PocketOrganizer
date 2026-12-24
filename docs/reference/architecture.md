# Architecture

How the reference app is put together, and how a request travels through it.

## Shape

It is not a separate server. It installs into a website project as an add-on, so the public pages, the admin interface and the API are one program sharing one database and one file store. A developer picks the database, file storage, languages and plugins in a config file, then builds and deploys the whole site.

That has consequences throughout:

- Website pages read content with direct function calls, not over HTTP.
- Much of the configuration is fixed when the site is built. Adding a language or an in-process plugin means a new build.
- It also has to run on serverless platforms, where many short-lived copies run at once. A lot of its complexity (shared caches, database-stored rate limits, work split into small steps) comes from that.

The code is one repository with many packages. The core, the admin interface, sign-in, each hosting adapter and each official plugin are separate packages. It is large: about 250,000 lines in the core and 130,000 in the admin.

## Path of a request

1. **Start-up.** The first request opens the database and file store, and applies any waiting database changes.
2. **Setup check.** If no administrator exists, admin requests go to the setup wizard.
3. **Identity.** A session cookie or a token is turned into a person. This step only works out who is asking. It never decides what they may do.
4. **Request context.** Language, preview state and a per-request cache are attached.
5. **Route.** Parses and validates the input, then checks the permission for that action.
6. **Handler.** Holds the business rules. It returns either a result or a named error, and knows nothing about HTTP.
7. **Repository.** The only layer that runs database queries.

Routes are thin on purpose. The same handlers sit behind the HTTP API, the tools for AI agents and the plugin interface, so a rule written once applies to all of them.

## The admin interface

The admin is a single-page React app served as static files. When it loads, it asks the server for a description of this install: the content types and their fields, the languages, the plugins and the current person's role. It builds its navigation, lists and forms from that answer. A field added a minute ago appears without a rebuild, and there is no generated code per content type.

## Configuration

- Options are checked when the app loads. All mistakes are reported together, each with the name of the setting. An unknown setting gives a warning with a "did you mean" suggestion.
- Secrets are read from the environment while the app runs, never at build time, so they can't end up inside built files.
- Development-only shortcuts, such as signing in without a passkey, need two independent signs that this really is a development server.

## House rules it follows

- Existing behavior is only added to. Anything that breaks an integration waits for a major version.
- Every change to stored data goes through a migration that only moves forward.
- A request that only reads never changes anything.
- Raw error messages never reach the person using it. The server logs the detail and returns a stable error code.
- Housekeeping work runs after the response is sent, so nobody waits for it.

## For PocketOrganizer

**Same idea**

- Thin routes, then handlers with the rules, then one layer that touches the database. People, tokens, imports and scheduled jobs all go through the handlers.
- Working out who is asking is separate from deciding what they may do.
- The admin builds its forms from a description of the types. Our types are editable by users, so this is required.

**Different on purpose**

- PocketOrganizer is a standalone app, and websites read from it over the API. It can feed any website, not just one framework.
- Everything a user would want to change lives in settings, not in a config file. There is no build step after install.
- One running copy in version 1, so we skip shared caches and split-up work for now. We still keep nothing important in memory, as the spec already says.

**Worth adding**

- Check all settings at start-up and report every problem in one message.
- Use stable error codes from the first endpoint (see [API and agents](api-and-agents.md)).

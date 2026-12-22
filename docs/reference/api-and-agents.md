# API, command line and AI agents

How other software works with it.

## The HTTP API

It is a JSON API over HTTP. Its description is generated from the same rules that validate requests, so documentation can't fall behind. Only the routes in that description are promised to stay stable.

- Every success has the same outer shape, and so does every error. An error has a stable code for software, a message for people and optional details.
- Status codes separate the cases: not signed in, not allowed, not found, conflict, too large, refused by a plugin.
- State changes are their own actions, such as publish, schedule, restore or duplicate, instead of editing a status field. Each can then have its own permission and checks.
- Lists return 50 items by default and 100 at most, with a bookmark for the next page.
- Changes to a list inside an entry can include the list the caller expects to find. If it differs, the change is refused.
- Long jobs return straight away with an ID, and the caller asks for progress.

## The command line

One command covers setup, health checks, database changes, content, types, files, search, import, export and generated TypeScript definitions. It can work on a remote install by signing in through the browser. Output can be plain text or JSON, so scripts can use it.

A "doctor" command checks a project for common problems and says how to fix each one.

## AI agents

A server for MCP, the common way to give AI tools access to an app, is built in. Any compatible assistant can connect to an install and work with its content.

- It offers the same actions as the API, with the same permissions and scopes.
- Rich text goes in and out as Markdown, because models handle it better than JSON documents.
- Agents can read the type definitions first, so they know what fields exist.
- Heavy actions, such as exporting the whole site, need a person to approve them in the browser. Each approval works once and only for that exact request.
- The project also ships written instructions for coding agents, and a text version of its documentation made for them.

## For PocketOrganizer

**Same idea**

- One set of validation rules produces the checks and the API description.
- Markdown is accepted and returned on request.
- A collection gives an agent a tidy folder of Markdown entities that it can read and change; sync applies those changes through the same rules as the API.
- Our guide for AI agents fills the same need as their type definitions.

**Different on purpose**

- A token belongs to one brand, so requests never name it.
- Three simple access levels instead of a long list of scopes.
- Sends are added to a record. There is no "publish" action.
- MCP comes later. The API and the Markdown guide cover version 1.

**Worth adding**

- **Write down the error format** before the first endpoint: code, message, the field concerned, and a link to help.
- **Set paging rules** in the spec: 50 by default, 100 at most, with a bookmark.
- **Plan for MCP** by keeping all rules in handlers. Adding it should then mean describing existing actions, not writing new ones.
- **Add a health address** that reports the app is running and can reach its database. Docker and container hosts need one.

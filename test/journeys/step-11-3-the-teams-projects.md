# The team's projects

Journey 3 of [step 11](../../docs/phase-2.md#11-boards): a board seen by someone who may only look, when some of what is on it is hidden from them.

## The task

> You can see a team's projects but not its clients, and some projects are in the trash. Open their board and make sure no client, no project in the trash and no count gives any of them away.

The walker signs in as Kim Park, who may only look.

## What they have

A place called Fernhill Studio, a small design studio.

**Clients**, private, so that only Robin sees them, with Name, which is needed: Northwind Bakery, Gull and Gale Ferries, and Okafor Dental.

**Projects**, that everyone may see:

| Field | Kind |
|---|---|
| Name | Text, needed, shown in lists |
| Stage | One choice of Brief, In progress, Review and Delivered, shown in lists |
| Client | A link to clients, shown in lists |
| Due | A date, shown in lists |

A board of projects by Stage, called "Studio board", is shared.

| Name | Stage | Client | Due | In the trash |
|---|---|---|---|---|
| Spring menu cards | Brief | Northwind Bakery | 15 January 2027 | |
| Loyalty card | Brief | Northwind Bakery | | Yes |
| Timetable posters | In progress | Gull and Gale Ferries | 8 January 2027 | |
| Studio website | In progress | None | | |
| Shop window | In progress | Northwind Bakery | 20 December 2026 | Yes |
| Waiting room signs | Review | Okafor Dental | 6 January 2027 | |
| Ferry app icons | Review | Gull and Gale Ferries | | Yes |
| Annual report | Delivered | None | 1 December 2026 | |
| Smile leaflet | None | Okafor Dental | | |

**People:** Kim Park is a Viewer, who may see projects and not clients.

## The checks

Read the board, the projects and search, signed in as Kim.

- The board has the lanes Brief, In progress, Review, Delivered and Unassigned, holding 1, 2, 1, 1 and 1 projects.
- None of the three projects in the trash is in any answer Kim gets: the board, the list of projects or a search for their names.
- No client's name is in any answer Kim gets, and a search for "Northwind" finds nothing.
- No answer Kim gets has a client's ID or `other` in a project's Client, and Client is empty on every project, on its card and its page.

Since step 12, a link to an entry someone can't see shows nothing, as the maintainer decided on 24 December 2026. A walker who meets any trace of a client, such as "Something you can't see" or a lock, has found something to fix.

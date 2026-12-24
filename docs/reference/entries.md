# Entries, languages and publishing

How an entry lives from first draft to deletion.

## States

An entry is a draft, scheduled or published. Being in the trash is separate, so a trashed entry still remembers what it was.

The important idea is that a published entry has **two pointers**: one to the live copy and one to the working draft. Editing a published entry changes only the draft. Visitors keep seeing the live copy until someone publishes again.

| Action | What happens |
|---|---|
| Save | Updates the draft. The live copy doesn't change |
| Publish | The draft becomes the live copy. The first publish date is kept |
| Schedule | Works for a new entry, or for changes waiting on a live one |
| Unpublish | Removes the live copy and any schedule. The text stays |
| Discard changes | Drops the draft and goes back to the live copy |
| Move to trash | Hides it everywhere |
| Restore from trash | Returns to being a draft, and its planned date is cleared so it can't go live by surprise |
| Delete permanently | Administrators only. There was no sign of the trash emptying itself |

Required fields must be filled in to save at all, even for a draft.

## Languages

Each language version is its own row, and a shared group ID ties the versions together. Each version has its own text, web address, state, schedule and history, so French can go out a week after English.

- The same web address can be used once per language, not once overall.
- Fields that don't vary by language are copied to every version and kept in step. The copying happens when a version is published, so a draft can't change another language's live page.
- **Translate** creates a new draft in the chosen language, filled with the source text. Someone then rewrites it.
- The editor shows a list of languages with the state of each, and a link to create the missing ones.
- If a visitor asks for a language that doesn't exist, a single page can fall back along a set chain, such as Canadian French to French to English. Lists never fall back, because mixing languages in a list confuses people.
- The languages themselves are set in the site's code, so adding one needs a new build.

Their own engineering notes warn that forgetting the language filter in a query is the most common mistake with this design.

## Web addresses

An entry's address part (its slug) is made from the title and can be edited. If it changes after publishing, the change waits in the draft like any other edit. On publishing, a redirect from the old address is added automatically.

## Saving safely

Reading an entry returns a short opaque marker for that exact version. Sending it back with a save means "only save if nothing changed since". If something did, the save is refused with a conflict, and nothing is overwritten. If the marker is left out, the save goes through regardless.

## Finding entries

Lists can be filtered by state, language, author, date range and any field marked as indexed, and searched by text. They load one page at a time, using a bookmark from the last item, not a page number, so new entries don't cause repeats or gaps.

One flaw they found in themselves is worth remembering. The list ignores filters it doesn't recognize, so a misspelled filter returns everything, with a success code.

## Calendar

See [Calendar and dashboard](calendar-and-dashboard.md).

## For PocketOrganizer

Most of this page applies only to types with Sending or Languages switched on. A contact or an animal has no states at all.

**Same idea**

- Languages are separate versions under one entry, each with its own progress.
- Restoring from the trash clears planned times.
- Nothing is overwritten silently.

**Different on purpose**

- They track one thing per language: is it live on *this* website? We track a grid of language and channel, with a record of every send. Their live copy corresponds to the exact copy saved with our latest send.
- We have no "published" state. A label such as "Sent twice" or "Planned" is worked out from the releases and sends.
- Fields that don't vary by language are stored once on the entry, not copied to each version. Nothing can drift apart.
- Languages are added in settings.
- The trash empties after 30 days.
- Required fields are checked when something is marked sent, so a half-finished idea can be saved.

**Worth adding**

- **Require the version marker** on API updates, with an explicit "overwrite anyway" option. Leaving it optional lets a careless script overwrite someone's work.
- **Refuse unknown filters** with an error that names the filter.
- **Use bookmark paging** in every list from the start.
- **Limit the calendar range** per request.
- **Decide what a changed key does to a website.** We have no redirects. At minimum, `entry.updated` should include the old key so the site can add its own.

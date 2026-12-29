# Phase 3: a history for each type

How a type keeps its changes, and how one is put back, for building step 3 of [phase 3](phase-3.md). The maintainer asked for it on 26 December 2026, as "Why" says. The assistant suggested how it works, from "Its shape" on, and the maintainer agreed on 29 December 2026, to the ten choices at the end too. Where something isn't said here, "Ease of use" in section 9 of [SPEC.md](../SPEC.md) decides.

The step says when this is built and how we know it is done. This page says how it works and looks. Neither repeats the other.

## Why

Changing a field's kind keeps what doesn't fit. Until now that goes into a removed copy of the field, named after it with "(before)", which **Removed fields** in the type builder offers to bring back.

On 25 December 2026 the maintainer changed Category on posts from a choice to a number, so the choice "one" no longer fit, and then brought back "Category (before)", probably taking it for the Category just changed. Posts got a second field, which showed on the post and in its downloaded file as `category_before: one`. Nothing was lost, but nobody could tell what had happened, and more words beside the field wouldn't have fixed that.

The maintainer asked for something like a version history of fields: a change of kind kept as one batch with its old values, other changes such as a new option or name shown too, with no values changed by putting those back, a warning of which entries get old values, out of the way, and never losing anything. They invited changes to that plan.

## Its shape

The maintainer saw these six points on 26 December 2026, and then asked for this page:

1. **One history for the type, shown for each field.** A type keeps one list of its changes, as an entry keeps versions. A field's "⋯" menu has History, with that field's changes, and the type's own "⋯" has all of them. Nothing is stored twice.
2. **One change is put back, not the type as it was on a date.** Going back to a date would also undo every change since.
3. **No "Are you sure?".** A put-back is a change in the history too, so it is done at once, with Undo. Instead, the row says what it will do before anyone clicks, such as "Makes Category a choice again, and puts back “one” on 1 post." A change with no values says nothing about entries.
4. **Entries changed since keep what they have.** Putting back a change of kind puts the old value back only where the value is still what the change left, and the row says so: "2 posts changed since keep what they have."
5. **Each entry's own history shows it.** Old values put back are a new version of each entry, so the value they replace stays in the entry's history, and nothing is lost on either side.
6. **No more "(before)" fields.** A change of kind keeps the values it changed with the change, in the type's history. Removed fields stays, for fields someone removed on purpose. "(before)" fields already made stay as they are, and no update guesses about them.

## What a change is

Everything that saves a type adds one group to its history, with who and when: a save in the builder, a change of kind, Make a board, adding a field that entries had for themselves, deleting a field for good, a put-back, or an import. A group holds one change for each field it touched and one for each part of the type. Making the type starts the history.

These are kept and shown, each part as one change:

- **The type:** its name and plural, its icon and color, open or private, its short name, and the advice for whoever writes.
- **Its switches:** Languages, with the first language and how files hold them. Sending, with its channels and since when. The calendar, with its dates. Which field gives its boards their lanes.
- **The order of its fields,** put back for the fields still there.
- **Each field:** added, renamed, removed, brought back or deleted for good; its kind; its options added, renamed, removed or put in another order; and each setting, from required and help text to keeps every value, show as steps, names the entry and its short name.

A field's changes in one save are one change, read as one line, such as "Renamed Topic to Category, and made it required", and put back together. A field's history also has the type's changes that name it, such as its date going on the calendar.

Left out: who else may see a private type, which is each person's access; views and boards, which have owners of their own; a link field losing a type that was deleted, which can't be put back and could name a hidden type; and what the app works out, such as the marker.

## What each row says

A row says what changed in the builder's own words, with the names then and now. Under it, only when putting it back does more than the reverse, a line says what it will do. A row that can't be put back says why, where the button would be. Up to three values are quoted, such as "“one”, “two” and 4 more", and entries are counted, with **Which ones** to list them as rows of their cards.

| Change | The row | Putting it back |
|---|---|---|
| A kind | Changed Category from a choice to a number. “one” didn't fit, on 1 post | Makes Category a choice again, and puts back “one” on 1 post. 2 posts changed since keep what they have |
| A field's name | Renamed the field Topic to Category | Nothing more. Or, in place of the button: Another field is called Topic now |
| An option | Added Urgent to the options of Priority | Takes Urgent out of Priority. 3 tasks that use it keep it |
| A field removed | Removed the field Vet | Brings Vet back, with what was written in it |
| A field added | Added the field Mood, a single choice | Removes Mood. What is written in it is kept, as for any removed field |
| A setting | Made Weight keep every value | Weight stops keeping every value. What it kept stays in each story |
| The calendar | Put Animals on the calendar: Birthday, every year | Takes Animals off the calendar. Birthday stays, for when they go back on |
| The advice | Changed the advice for whoever writes these | Opens to show it before and after, marked as in an entry's versions |
| A put-back | Put back the change of 25 December: Category is a choice again | Does the change again, as Undo does. The change it put back says "Put back by Sam on 26 December" |

## Putting a change back

- **Through the same actions as the builder,** with the type as it would be, so it is refused for the same reasons, in the same words, and loses nothing that a change by hand wouldn't. Whether it would be refused is worked out when the row shows, and again on Put back.
- **What changed since keeps what it has:** a setting, an option or a value changed after the change stays, and the row says so. When nothing would change any more, the row says "Changed again since", without Put back.
- **IDs stay.** A field keeps its ID through every change, and putting back a change of kind gives its options their old IDs. So whatever pointed at them works again: boards' lanes, calendar dates, saved views and files.
- **Someone else changed the type meanwhile:** it is refused with "Someone else has just changed this type. Look again first.", and the panel shows the history as it is now.

### A change of kind

- **What it keeps:** for each entry and language, the value it had and what the change made of it, for every value that converting back wouldn't give exactly. That is what didn't fit, what lost something such as its formatting, and also "2.50" that became 2.5, which today counts as fitting. The rest come back by converting. For a field that keeps every value, it keeps each record of the story with its corrections.
- **Putting it back** makes the field what it was, with its options, unit, default and steps, and gives each entry whose value is still what the change left its old value, in the trash too: "…on 3 posts, 1 of them in the trash".
- **Entries changed or added since** keep what they have, converted as by hand. A value that no old option names gets an option of its own, as by hand. What doesn't fit is kept with the put-back, so that Undo gives it back.
- **Each entry whose old value comes back** gets a version, by whoever put it back, and its story says "Changed Category", as for any change.

### What it can't do

- **A field removed since.** Putting back still works, and the field stays removed, with its old values in it: "Category is removed, and stays removed, as a choice again."
- **A kind changed twice.** Only the newest change of kind of a field can be put back. An older one says "Category became short text since, on 27 December. Put that back first."
- **An option that entries use now.** Putting back the change that added it takes it out of the options, and the entries that use it keep it, as removing it by hand does.
- **A name now taken by another field.** Refused before anyone clicks: "Another field is called Topic now." It doesn't become "Topic 2". The same holds for an option, the type's name and a short name.
- **A field deleted for good.** Its kept values went with it. Its rows stay, without Put back: "Category was deleted for good on 28 December."
- **Anything else the builder refuses,** such as a channel removed from the place, or a first language that entries already have text in, is refused here in the same words.

## Who may see and put back what

- **Only those who may change the type,** with Change types and Edit on it, as for the builder, because the history names removed fields and old options that nobody else sees. Anyone else finds no History, and the API answers "not allowed" to those who can see the type and "not found" to those who can't.
- **Every entry of the type is within reach.** Access is per type, so whoever may change a type, a private one too, may change all its entries, and a put-back never stops halfway for want of permission. Counts are only of the type's own entries.
- **Hidden stays hidden.** Types someone can't see read "Types you can't see", as in the builder, and a change only about those isn't listed. In old values, a link in a text to an entry someone can't see shows only its words, and comes back exactly as it was.

## What is kept, for how long, and what it costs

- **Two tables.** One holds the changes, each with only what it changed, before and after. The other holds the values a change of kind keeps. The changes take the place of the `conversions` table, which an update copies in.
- **For as long as the type is there,** untrimmed: a type changes rarely, a change is small, and kept values must never be trimmed away.
- **Size:** a field before and after is about 1 KB, or about 40 KB with 300 options. A short kept value is about 150 bytes, so a change of kind on 100,000 entries keeps about 15 MB. A long text is kept whole, as its "(before)" field holds it today, so that costs no more than now.
- **100,000 entries.** Values are read, kept and written 500 at a time, never one query per value. The aim, measured with `SHOW_SPEED`, is 10,000 values in under 2 seconds and 100,000 in under 20, on either engine, while other saves wait as for any save. A put-back adds a whole version to each entry it changes, trimmed with the rest. The panel shows 50 groups at a time, and counts what a put-back would do only for the newest change of kind of each field.
- **Deleting for good.** An entry's kept values go with it. A field's go from every change, and its rows stay, without Put back. A type can only be deleted once it has no entries, and its history goes with it.
- **The trash.** An entry in the trash keeps its kept values until it is deleted for good after 30 days. A type's changes have no trash: a put-back is taken back by putting it back.

## The interface

- **Where it opens.** History is the first item of the type's "⋯" on its builder page, before Delete this type. A saved field has History too, as choice 2 says, and so does each row of Removed fields, beside Bring back. From a field, the panel shows only its changes, with **Every change of Posts** at its top.
- **Wide:** a panel on the end side, full height and about 28rem wide, over the builder. Its heading is "History of Category" or "History of Posts". Groups come newest first, each with its time and who in small text.
- **On a phone:** the panel takes the whole screen, with Close at the top end, and Put back under the words of each row.
- **Put back** is a quiet button, never red, with its line just above it. While the builder has changes not saved, it is off and says "Save your other changes first.", as Change kind does.
- **After putting back,** the row says "Put back just now", the builder shows the type as it is now, and the notice says what was done, such as "Category is a choice again, with “one” back on 1 post.", with Undo, and Ctrl or Cmd and Z.
- **Changing a kind** keeps its dialog, which shows what fits before anything changes. Its last line says that what doesn't fit is kept in History, and the notice after it has Undo, as choice 5 says.
- **By keyboard,** the panel is a dialog. The focus goes to its heading, Tab goes through the rows' buttons, Escape goes back to what opened it, and after putting back the focus stays on the row. A screen reader hears Put back with the change it is about, and the line as its description.
- Its words go in `en.json`, its colors come from `look.css`, and its parts are named in [docs/themes.md](themes.md).

**The rough version,** made when the step starts, tries: both places in choice 2; the panel wide and on a phone, light and dark, with 20 changes; each row of the table above, read in place with real names; a change of kind before and after putting it back, with entries changed since and one in the trash; a row that can't be put back; Undo by keyboard; and an old "(before)" field.

## Export and import

- **An export doesn't hold a type's history,** as it doesn't hold an entry's versions (section 10 of the spec). A backup holds it with everything else.
- **A type brought in from a file** starts its history with "Added the type Posts, from a file". Whatever an import changes in a type that is there, such as fields added for names it didn't know, is a group by whoever imported it, marked "from a file", and is put back like any other.

## "(before)" fields made before this

- **They stay as they are:** removed, with their values. No update guesses which field each came from.
- **The history begins with this step.** Before it, the app kept only what each change of kind made of a field, and when. Those show, without who and without Put back: "Changed Year from short text to a number. Made before the history kept values: anything that didn't fit is in a removed field called “Year (before)”." The history ends with "Changes made before this update weren't kept, apart from changes of kind."
- **What to do with one:** nothing, if its values aren't needed. It can stay removed, be deleted for good, or be removed again if it was brought back by mistake. To get its values back into the field, make the field its old kind again, set the few values by hand, and remove the "(before)" field. For many, bring it back for a moment, filter the list by it, and set the field 100 at a time with Several at once. [docs/guide.md](guide.md) will say so.

## Tests and journeys

Tests of the rules, on both engines:

- A change of kind keeps every value that wouldn't come back exactly, "2.50" included, in every language and in the story's records, and makes no "(before)" field. One already there is left alone.
- Putting it back gives back the field with its option IDs, and every kept value on entries still as it left them, in the trash too, and nothing else changes. Entries changed or added since keep what they have. Each entry whose value came back has a version with what it had. Undo gives back exactly what was there before.
- Each case under "What it can't do" does what it says, and a refused put-back changes nothing.
- Deleting an entry, a field or a type for good leaves none of its kept values.
- Someone without Change types, or with View on the type, gets no history, and a change about a type someone can't see isn't listed or named.
- Old versions of an entry read the same after a change of kind and its put-back as before both.
- Both take the same number of queries for 10 entries as for 1,000, counted in `test/server/queries.test.ts`, and the speed test measures 10,000 and 100,000.
- The check of what changed since, the permission and the deleting of kept values are each broken on purpose, and a test notices.

Journeys, from goals alone, each checked through the API:

1. **The maintainer's own.** Someone keeps blog posts with a Category choice. They changed Category to a number, then saw that it was a mistake, because one post said “one”. They want “one” back on that post, and the posts to have one Category. Checked: Category is a choice with its old options and IDs, the post says “one”, there is no other field, the post's history has the version it replaced, and nothing else changed.
2. **Changed since.** After the change, Kim gave two posts a Category of 3 and 4. Put the change back without losing what Kim wrote. Checked: those two keep 3 and 4, and the row said so before the click.
3. **An option in use,** on a phone in dark mode. Urgent was added to the Priority of tasks, and three tasks use it. Take it off the list without changing those three.
4. **By keyboard.** Someone renamed the field Vet to Health last week. Find out who and when, and call it Vet again.
5. **An old "(before)" field.** There is a Year (before) in Removed fields that nobody remembers making. Find out where it came from, and decide what to do with it, losing nothing.
6. **Looking only.** Someone who may only look at posts finds no History, and the API refuses them.

As "Ease of use" asks, the clicks are counted to find a field's change and put it back from the builder, and to take that back. The aim is three clicks, and one for Undo.

## Where the code needs care

- **One query per value.** `writeField` in `data/values.ts` writes each value alone, and a change of kind rewrites each record of the story with its own `changeItem`. Both need batches first.
- **Old versions are read through each change of kind since,** in `reader` in `actions/history.ts`, so a version from before a change and its put-back would lose “one”. The two have to cancel out.
- **The checks refuse what they don't know.** `checkFields` refuses an unknown field or option ID, and `targetField` makes new options from the values. Putting back needs the old field given whole, with its IDs vouched for by the history.
- **Running fields** keep values as records with corrections, changed in place. Each is kept with its corrections, and its marker says whether it is still what the change left.
- **One action can save a type twice,** such as Make a board, so a group is one action, not one call of `saveType`, the one place where a type is written.
- **Checks read values,** such as which options entries use, so whether a row can be put back is worked out once for each field, for the groups shown.

## Choices

The maintainer agreed to what is recommended in each on 29 December 2026.

1. **Where the step goes:** right after export and import, before collections. Recommended, as it needs nothing from them.
2. **Where a field's History opens.** Point 1 of its shape says a field's "⋯", but a field's row in the builder has none. Either each saved field's row gets one, or History is a quiet link in its settings, beside Change kind, where someone who just changed the kind looks first. Recommended: in its settings, which adds nothing to the closed rows. The rough version tries both.
3. **Who sees it:** those who may change the type, or everyone who can see it. Recommended: those who may change it, because it names removed fields and old options.
4. **How long it is kept.** Recommended: as long as the type, untrimmed.
5. **Undo after changing a kind.** Recommended: yes, in its notice. On 25 December it would have been the first thing in sight.
6. **What a change of kind keeps:** every value that wouldn't come back exactly, or only those that don't fit or lose something, as now. Recommended: every one, so that putting back is exact.
7. **A field removed since:** putting back keeps it removed, or brings it back too. Recommended: keeps it removed, because bringing it back is a change of its own.
8. **A name taken since:** refused, or put back with a number after it. Recommended: refused, because a name like another field's is what misled on 25 December.
9. **An entry's story after a change of kind.** Recommended: an entry whose value didn't fit says so, such as "Category became a number, and “one” is kept in the history of Posts", to those who may see that history, worked out from it rather than stored as a version of every entry.
10. **Putting back a whole save.** Recommended: not now. A save of several changes can be put back row by row.

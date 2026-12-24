# Calendar and dashboard

How dates and the first screen work. Read in December 2026, to prepare for our [phase 2](../phase-2.md).

## Calendar

It shows two things: when something was published, and when something is scheduled. No other dates count, so an event's own date never appears.

**Two layouts.** A month of squares, and a list of days. The month's squares hold as many names as fit, then "+3 more", which opens the rest of that day. On a phone, the month becomes a small date picker with marks under the days, and the chosen day's entries are listed below it. Narrow screens start with the list. What counts is the width of the calendar itself, not of the window, because the sidebar takes some.

**What each entry shows.** Its state decides the look: published is flat, scheduled has its type's color, overdue has a warning color and says how late it is. Something only counts as overdue after two minutes, because publishing happens once a minute.

**Choosing an entry** opens a panel beside the calendar, with its details and buttons to publish or reschedule. On a phone, it slides up from below. This panel is the largest piece of the calendar's code.

**Time zones.** Days follow the website's time zone, for everyone. If the reader's is different, it says so and shows both times.

**The address** holds the month, layout, filters and open entry, so any of it can be shared. Filters that no longer exist are ignored there.

### How it gets its data

- It asks for the weeks on screen, with a margin of 16 hours at both ends. Time zones then can't cut off an entry, and the browser decides which day each belongs to.
- The server runs one query per type and kind of date, then merges the results by time. Twenty types mean forty queries.
- A range is limited to 62 days. Past 1,000 entries it stops, and says up to which day the month is complete.
- The current month is asked for again every minute, others only when opened. Pointing at "next month" loads it early.

### Details worth knowing

- **Days are handled as plain text** such as `2026-12-16`, and counted in UTC. The browser's own time zone can't shift them.
- **Weeks start on the day the reader's language expects,** and the weekend follows it too.
- **The same formatter is reused.** Making a new one for each date is slow.
- **Filtering doesn't move the chosen day.** If filters hide everything, it says so and offers to clear them.
- **Focus goes back** to the entry after its panel closes, and to the filters after clearing them.

## Dashboard

One fixed page, the same for everyone apart from what their role hides: shortcuts for adding things, totals, the ten most recent changes, and the types with their counts. Nobody can arrange it.

- **Everything comes in one request,** which counts every type and asks each for its ten newest changes. If any part fails, the whole page says it couldn't load. It can only be as fast as its slowest part.
- **Warnings come first,** but only when there is something to do: scheduled posts that didn't go out, an update, a failed check. Each can be fixed or dismissed from there.
- **Long lists show a few,** then "Show more". The focus moves to the first new one.
- **Placeholders have the size of what is coming,** so nothing jumps.
- **Plugins can add cards,** a third of the width or more.

## For PocketOrganizer

**Same idea**

- A month for wide screens, a list for narrow ones, measured by the calendar's own width.
- Days as plain text, the margin around a range, and the limit of about two months per request.
- Saying plainly when something is left out.
- The month in the address, so that it can be shared and "back" works.

**Different on purpose**

- **Any date can be on it,** such as birthdays and due dates. Theirs reads two columns with an index. Ours are inside each entry's values, so its speed has to be measured before we build on it.
- **One query for all types,** because our entries share one table. Having many types then costs nothing extra.
- **No side panel.** Choosing something opens the entry.
- **No asking again every minute.** Coming back to the page is enough.
- **Plain days and times are different things.** A birthday has no time zone. Only times are moved to the reader's clock.
- **Filtering by type only,** by switching the types in its legend on and off.
- **Each person arranges their own home screen,** from a few kinds of widgets.
- **Each widget loads by itself.** A slow or broken one doesn't hold up the rest.
- **Lists, not totals.** "Animals not weighed this month" says what to do. "412 animals" doesn't.

**Worth adding**

- "+3 more" on full days, and a limit on how many entries one month loads.
- Placeholders of the right size in every widget.
- A widget that has nothing to show says so in one line and stays small.
- The week's first day from the reader's language.

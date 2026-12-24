# Website features we don't need

The reference app builds and serves a website. PocketOrganizer doesn't, so most of this is out of scope. It is listed so nobody has to look again.

| Feature | What it does | PocketOrganizer |
|---|---|---|
| Categories and tags | Shared lists, flat or nested, with a page for each term, translated names and adding to many entries at once | Choice and tags fields. A type can act as a category, through references |
| Author credits | A public name, bio and photo, separate from the account. Several per entry | A "person" type and a reference |
| Menus | Links to entries that follow when an address changes | No |
| Widgets and sections | Reusable pieces of a page | No |
| Page blocks | Predefined page sections with versions, so old pages keep working when a section changes | No |
| Visitor comments | Moderation queue, spam check, email to the author, hashed visitor addresses | No. Sends could later note replies |
| Redirects | Rules for old addresses, loop detection and a capped log of missing pages | No. Tell the site when a key changes |
| Search engine settings | Title, description, social image, sitemap, structured data, hiding a page from search | A template can include these as ordinary fields |
| Preview links | A signed link to an unpublished page, valid for 7 days at most. Can't be canceled one by one | Worth having. See below |
| Editing on the page | Click text on the live site to change it | No |
| Page caching | Saves finished pages and clears them when content changes | The website's job. Webhooks tell it when |
| Themes | Whole sample websites to start from | No. Our templates are content types |
| Payments per page | Charges automated visitors | No |

## Ideas that still apply

**Preview links.** People will want to see a draft on their real site before it goes out. A website could ask for the current draft with a short-lived link. The spec has no answer yet, because a website token only reads what was sent. Suggested: a later "preview" address, signed, valid for an hour, and limited to one entry, language and channel.

**Social image and description.** Blog channels almost always need them. The blog post template should include both as ordinary fields.

**References that follow.** When one entry links to another inside its text, the link should store the entry and not its address. The website can then build the right address, and the link survives a changed key.

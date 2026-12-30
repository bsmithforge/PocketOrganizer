# Themes

A theme changes how PocketOrganizer looks, and can give it sounds. It is a folder with a stylesheet, so it needs no change to the app and no programming beyond CSS.

> Themes are new. The names on this page may still change until a few themes have used them.

## Using one

1. Put its folder into `themes` inside the data folder. With Docker:

   ```sh
   docker compose cp my-theme pocketorganizer:/data/themes/
   ```

   Where the data folder is on your own disk, `git clone` into `data/themes` works as well.
2. Reload the page, and choose it in the menu with light and dark. There is no need to restart.

Each person chooses for themselves, and their device remembers it. The menu only shows themes once there are any.

**If a theme makes something unusable,** add `?plain` to any address, such as `https://things.example.com/?plain`. That leaves the theme out until you load the page again, so you can choose another. A theme that is missing or broken gives the ordinary look. When the server starts, its log says what is wrong with a `theme.json`, or which of the files it names are missing. It doesn't look inside the stylesheet, so look in the browser's console for a missing font or picture.

**Only add themes you trust.** A stylesheet can't read or send anything, but it can hide a button or make it look like another. That is why there is no screen for adding one. Anyone who can open the sign-in page can load the files of a theme.

## Making one

```
my-theme/
  theme.json
  theme.css
  fonts/       if it brings any
  pictures/
  sounds/
```

`theme.json` says what it is:

```json
{
  "name": "My theme",
  "look": "both",
  "stylesheet": "theme.css",
  "sounds": {
    "choose": "sounds/click.mp3"
  }
}
```

| Name | Meaning |
|---|---|
| `name` | What the menu calls it. The only one that is needed |
| `look` | `light`, `dark`, or `both` to follow what each person chose. Usually `both` |
| `stylesheet` | Usually `theme.css` |
| `sounds` | A file for each moment that has a sound, see below |

Changes show when you reload the page. While working on one, its folder can be a link to wherever you keep it.

Files can be stylesheets, fonts (`woff2`, `woff`), pictures (`png`, `jpg`, `gif`, `webp`, `avif`, `svg`) and sounds (`mp3`, `ogg`, `wav`, `m4a`). Anything else isn't handed out, nor is anything whose name starts with a dot. Nothing can come from other sites, and fonts have to be files, because browsers are told to refuse both.

### Colors and fonts

Most of a theme is giving these other values. They are in [look.css](../src/web/look.css), where you can see what they are otherwise.

| Value | Used for |
|---|---|
| `--brand` | The color that all others follow from. `--chosen-brand` is the one from the settings, if there is one |
| `--background`, `--foreground` | The page, and the text on it |
| `--card`, `--card-foreground` | Panels, fields and the side menu |
| `--popover`, `--popover-foreground` | Windows and menus that open above the rest |
| `--primary`, `--primary-foreground` | The main button, and switches that are on |
| `--secondary`, `--secondary-foreground` | Chips and code |
| `--muted`, `--muted-foreground` | What is pointed at, and quieter text |
| `--accent`, `--accent-foreground` | What is chosen in a menu |
| `--link`, `--destructive`, `--added` | Links, deleting and problems, and what is new in a version |
| `--border`, `--input`, `--ring` | Lines, the edge of fields, and the ring around what has the focus |
| `--lane` | The lanes of a board, a little apart from the page |
| `--radius` | How round corners are |
| `--body-font`, `--heading-font`, `--code-font` | Fonts |

```css
:root {
  --brand: oklch(0.55 0.15 30);
  --radius: 0;
}

/* Only when it is dark. */
.dark {
  --background: black;
}
```

Each type has a color of its own. On its icon, `--tone` is that color and `--tone-soft` the paler one behind it.

Most text is 14 pixels, and 16 in fields on a phone. Fonts made of pixels need to know that.

The stylesheet is loaded after the app's own and wins from it, so it needs no `!important`. Keep text readable: 4.5 to 1 for text, and 3 to 1 for the ring.

### Parts

To change more than colors, find a part by its name:

```css
[data-slot="panel"] {
  border-width: 2px;
}
[data-button="default"] {
  text-transform: uppercase;
}
[data-slot="menu-item"][aria-current="page"]::before {
  content: "→";
}
```

**Start from these names.** Plain HTML inside them, such as `td`, `h2` or `input[type="checkbox"]`, is fine too. Never use the class names, because they change all the time.

| Name | What it is |
|---|---|
| `[data-button]`, `button` | Every button, also links that look like one. The value of `data-button` is the kind: `default`, `outline`, `secondary`, `ghost`, `destructive` or `link`. `data-size` is its size, and begins with `icon` when it has no words. The name `button` is only on real buttons, not on links |
| `side-menu`, `menu-item`, `menu-foot` | The menu beside every screen, which slides in on a phone, the lines in it, and the part at its bottom with the account. The current line has `aria-current="page"` |
| `top-bar` | The bar at the top on a phone |
| `page-title` | The title of a screen |
| `entrance` | The screens outside: signing in, setting up, and opening a link. It is a narrow column as tall as the screen, with what it holds in the middle, so a box drawn around it has to leave room |
| `panel` | Whatever lies on the page. `data-kind` says which: `box`, `list`, `tile`, `row`, `bar` or `empty`. `data-invalid` marks one with a problem |
| `table` | The table of a list. It is inside a panel |
| `line` | A line that leads to an entry: in a table, on the home screen and in search results. In a table, `data-chosen` marks one that is chosen, to change several at once |
| `[data-card]` | The card of an entry, which looks the same wherever it shows. Its value is its size: `row` in a line, on the home screen and in search results; `tile` in a grid of cards, which is also a `panel` of the kind `tile`; or `peek`, the whole card that shows above the page while someone points at a link to an entry |
| `card-picture`, `card-title`, `card-summary`, `next` | The parts of a card: its first picture, or else its type's icon on the color in `data-tone`; its name, which is the link, except in a `peek`; a line of what is in it; and what comes next, such as "Weight is needed" |
| `tab` | A view above a list. The one you see has `aria-current="page"` |
| `languages` | The languages above an entry and its history, for types that use them. The one you see has `aria-current="page"` |
| `language-written` | The small ring beside a language that isn't fully written yet, filled as far as it is |
| `[data-entry]` | The page of an entry, which is a `panel` of the kind `box`. One in the trash has a box with `[data-trashed]` above it, with Restore |
| `face`, `face-name`, `face-name-input`, `face-summary`, `advice` | The top of an entry: its picture, which is a `card-picture`; its name; the box its name is changed in; a line of what is in it; and the type's advice on an entry that is new or empty. Its `next` is the band of what comes next, whose items are buttons |
| `steps`, `step` | The steps of a field marked "Show as steps", in the type's color in `data-tone`. The step it is at has `data-at`. Steps that can be pressed have `aria-pressed`, and those that can't have `aria-current="step"` on the one it is at |
| `field-lines`, `field-line`, `field-line-name`, `field-line-value`, `field-line-over` | The lines of values under the face, and each line, its name and its value. `data-kind` is the kind of field, or `channel` for a channel. `data-open` marks one being changed, and `data-invalid` one with a problem. A date being changed has its name and editor in `field-line-over`, which lies over the lines beside it, with the colors of `--popover`, where the lines have more than one column |
| `add-fields`, `add-field`, `add-any`, `only-here` | The buttons for empty fields, such as "+ Vet", the one that offers all of them and a field for this entry only, and the mark on a field that only this entry has |
| `texts`, `long-text`, `main-text` | The long texts below the lines, each long text with its name, and the main text, which has no name |
| `saving` | Says that changes are being saved, beside the "⋯" menu |
| `notice` | What was just done, at the bottom of the screen, with Undo. It replaces the `panel` of the kind `bar` that notices used before |
| `where-it-goes` | Where an entry goes, for types that send |
| `channel-lines`, `channel-state`, `plan-day`, `plan-all`, `add-channel` | Where it goes in one language: a `field-line` for each channel, the button on it that says how it stands and opens its menu, a day in that menu, the button that plans every channel at once, and "Also send to…". What the button says is in its `data-label`: `due`, `planned`, `changed`, `sent`, `not_going`, `no_text` or `to_do`. The day it is planned for has `data-current` |
| `send-grid` | Every language at once: a row for each language and a column for each channel, with a `channel-state` in each cell. Before, each cell was a button of its own with the `data-label` |
| `send` | One time a cell went out, in the list in its window |
| `pairs`, `pair`, `shared`, `face-source` | Another language beside the first: the fields that differ in each, each field as a pair with the first language beside it on a wide screen, the sentence about the fields all languages share, and the name in the first language under the face |
| `story`, `story-filters`, `story-filter`, `note-box`, `story-items`, `story-item`, `story-mark`, `story-by` | The story of an entry, the buttons that narrow it, each of them, where a note is written, the timeline, each thing in it, the colored mark beside it, and who did it. `data-kind` on an item is `note`, `reading`, `edit`, `stage`, `send` or `plan`. The pressed filter has `aria-pressed="true"`. The timeline was a `panel` of the kind `list` before |
| `dialog-trigger`, `dialog-content`, `dialog-header`, `dialog-title`, `dialog-description`, `dialog-footer`, `dialog-close`, `dialog-backdrop` | A window above the rest: the button that opens it, its parts, the button that closes it, and what dims the page behind it |
| `dropdown-menu-trigger`, `dropdown-menu-content`, `dropdown-menu-group`, `dropdown-menu-item`, `dropdown-menu-radio-group`, `dropdown-menu-radio-item`, `dropdown-menu-checkbox-item`, `dropdown-menu-radio-item-indicator`, `dropdown-menu-checkbox-item-indicator`, `dropdown-menu-label`, `dropdown-menu-separator` | A menu: the button that opens it, the menu, a group of its lines, a line, lines of which one is chosen, lines that are each on or off, the mark beside a chosen one, a heading, and a rule between groups. The line that is pointed at has the focus |
| `popover`, `option` | Suggestions while typing, and small boxes in a text. The option that is pointed at has `data-highlighted` or `aria-selected="true"` |
| `input`, `textarea`, `select`, `tags`, `drop-area` | Fields. `aria-invalid` marks one with a problem |
| `day-time`, `zone` | A date and time while it is changed: its day, then its time once it has one, and the chip that names its time zone and opens the list of them |
| `editor`, `toolbar` | A field for formatted text, and its buttons |
| `text` | Formatted text itself, while writing and while reading |
| `field`, `field-label`, `field-description`, `field-error`, `field-content`, `field-group`, `label` | A field with what stands around it, the part beside a switch or a box that holds its name and description, a group of fields, and a name on its own |
| `switch`, `switch-thumb`, `radio-group`, `radio-group-item` | On and off, and one of several. `data-checked` marks what is on |
| `chip` | A tag, or a choice |
| `type-icon` | The icon of a type. `data-tone` is its color |
| `swatch` | A color to choose |
| `board`, `lane`, `lane-name` | A board: its lanes side by side, each lane, and its name with how many it holds. `data-lane` on a lane is the ID of its option, or `none` for Unassigned. `data-holding` is on the board while a card is picked up, and `data-dragging` on what holds it while one is dragged. `data-over` marks the lane a card would drop into |
| `lane-chips`, `lane-chip` | On a phone, the names of the lanes above a board, which go to each and take a card dropped on them. On the home screen they show only while a card is dragged, over the name of the board. The one in view has `aria-current`, and the one a dragged card is over has `data-over` |
| `board-keys` | The keys that move a card, while a card on a board has the keyboard's focus |

Kinds of widgets on the home screen can be told apart by `data-widget`.

Bringing files in has `data-part` names of its own: `bring-in` is the window where files are chosen and read, `import-review` the page that shows what they would do, `import-type` the box on it where a folder's new type can be changed, and `import-bar` the bar at its foot.

A card on a board is the same `[data-card]` of the size `row`, in a `panel` of the kind `tile`, and these say how it moves:

- `data-movable` is on a card that can be picked up, and `data-held` on the `li` of the one picked up by keyboard, which leans and has a ring.
- `data-lifted` is on a card being dragged, which stays faded where it was, and `data-copy` on the copy that follows the pointer, with `data-small` while it is over a `lane-chip`.
- `data-drop` shows where a dragged card would go: `before` on the `li` of the card it would come before, or `end` on the `lane` when it would come last. The line is that `li`'s `::before`, or the last `li`'s `::after`, so a board leaves both free.
- `data-arrived` is on the `li` of a card that just moved, for a moment.

A row or a card that is chosen grows into the `face` of its page, and going back shrinks it again. The move is the browser's own, named `entry`, so a theme can change how it goes with `::view-transition-group(entry)`. Nothing moves for those who ask for less movement.

**Good to know:**

- **The focus ring is a `box-shadow`.** If you give a button or a field a shadow of its own, draw a ring for `:focus-visible` as well.
- **Use `::before` for decoration.** Many parts need their `::after`, to make a whole line or a small button easier to press.
- **Don't give a link in a `line` or a `tile`, such as `card-title`, a `position`.** It covers the whole line, and would then cover only itself.
- **Some languages are read from right to left.** Write `margin-inline-start` instead of `margin-left`, and turn arrows around with `[dir="rtl"]`.

### Sounds

| Moment | When |
|---|---|
| `move` | Moving through a menu or through suggestions |
| `choose` | Pressing a button or following a link |
| `open`, `close` | A window or a menu opens or closes |
| `on`, `off` | A switch |
| `problem` | Something is refused |

Leave out any you don't need. Of several at once, only one is heard. Saving by itself is silent, unless something is refused. Short files work best, and everyone can turn sounds off in the same menu.

### Before you share it

- Look at the server's log after a restart.
- Try every screen, also on a phone and with the keyboard alone. `npm run dev` shows every part on one page at `/parts`.
- Respect people who ask for less movement, with `@media (prefers-reduced-motion: reduce)`.
- Say where fonts, pictures and sounds come from, and whether others may use them.

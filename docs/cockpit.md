# The cockpit: dashboards and theme as Markdown

brain's home page, its other "spaces" and its look are not settings in a database: they are two kinds of
Markdown file inside the vault. They are versioned with the rest of the vault, can be edited in any editor
(or by an agent in the chat), and the app follows every change within a second.

```
.brain/
  theme.md                look and feel (frontmatter) and your own notes (body)
  dashboards/
    home.md               the first dashboard (lowest `order`) is the home page
    work.md               every other file is a space in the sidebar, at /d/work
```

Nothing here is required. Until a file exists the app generates it from the vault's structure (the git
author's first name for the greeting; widgets chosen from collections, views and field types, never from
collection names) and writes it on the first change made in the app. Every change made in the app is one
commit, `app: customize .brain/dashboards/home.md`, that Undo and git can revert like any other.

## theme.md

```markdown
---
name: Ada # how the greeting addresses you
accent: aurora # aurora, violet, cyan, lime, mint, amber, coral, rose, ice, or a #hex colour
accent2: "#c084fc" # optional second colour for gradients; derived from the accent when absent
background: aurora # aurora, nebula, grid, stars, mesh, plain
glow: 60 # 0 – 100, strength of the ambient light
surface: glass # glass, solid, outline
font: geist # geist, urbanist, inter, editorial (serif headings), mono
density: comfortable # compact, comfortable, spacious
radius: 22 # corner radius of panels, 0 – 36 px
motion: full # full, subtle, none (the OS "reduce motion" setting is always honoured)
grain: true # film grain over the background
spotlight: true # light that follows the pointer across cards
sidebar: [dashboards, workspace, collections] # order of the sidebar sections
---

Anything below the frontmatter is yours: the app keeps it as it is.
```

Every key falls back to its default on its own, so a typo never breaks the page. Keys the app does not know
are kept when it rewrites the file. **Customize** (`⌘,`) edits the same keys with a live preview; `⌘K`
can switch the accent or background directly ("accent rose", "background stars").

## dashboards/&lt;name&gt;.md

````markdown
---
title: Work
icon: briefcase # any lucide.dev icon name
description: Projects and people for the day job
order: 10 # lowest is the home page
---

```widget
type: hero
size: full
style: compact
```

## This quarter ← plain Markdown between widgets: a heading becomes a section divider,

                          paragraphs and lists render as text

```widget
type: collection
title: Active projects
size: l                # s, m, l, xl, full  (3, 4, 6, 8, 12 of 12 columns)
height: 2              # 1 – 4 rows
collection: projects
where:
  state: active
sort: -start
display: cards         # list, cards, chips
limit: 6
```
````

A block that cannot be read (bad YAML, no `type:`) shows its error in place and is written back exactly as
it was, so hand edits are never lost. In the app, **Edit** (or the `E` key) turns on drag to reorder, size
buttons, settings for every option, duplicate and remove; **Edit Markdown source** opens the file itself.

### Widgets

| type          | what it shows                                                | options                                                                     |
| ------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `hero`        | greeting, live clock, day / week / month / year progress     | `greeting`, `name`, `subtitle`, `style: full\|compact`, `clock`, `progress` |
| `tasks`       | open tasks with check-off and quick add                      | `show: open\|due\|today`, `list` (a task list name), `limit`                |
| `agenda`      | dated items ahead, on a timeline                             | `days`, `limit`, `collections`                                              |
| `stat`        | a count with a 12-month sparkline                            | `collection`, `where`, `field` (date for the trend), `label`                |
| `breakdown`   | a collection split by one field                              | `collection`, `field`                                                       |
| `collection`  | items of a collection                                        | `collection`, `where`, `sort`, `display`, `limit`                           |
| `stale`       | items past their `stale_after_days`                          | `limit`, `prompt` (`{slug}`, `{title}`, `{age}`)                            |
| `resurface`   | random notes, the same all day, with Shuffle                 | `count`, `collections` (`notes` = outside collections), `excerpt`           |
| `graph`       | the link graph, with signals travelling along links          | `collections`                                                               |
| `activity`    | vault changes per day as a heatmap, with streaks             | `days`                                                                      |
| `changes`     | the latest commits to the vault, with Undo                   | `limit`, `origin` (`app`, `agent`, `sync`, `external`)                      |
| `capture`     | one field that saves a task, a collection item or a question | `targets` (`task`, `ask`, collection names, in order), `placeholder`        |
| `ask`         | prompts that open the chat                                   | `prompts`                                                                   |
| `note`        | one note, rendered                                           | `note` (a slug)                                                             |
| `text`        | Markdown written in the block                                | `text`, `large`                                                             |
| `links`       | tiles for sites and notes                                    | `links` (`Label \| https://…` or `Label \| [[slug]]`)                       |
| `countdown`   | days to (or since) a date, or to the next dated item         | `date`, `label`, `from` (fills the ring), or `collection` + `field`         |
| `focus-timer` | pomodoro rounds with a chime                                 | `minutes`, `break`                                                          |
| `clock`       | world clocks (none listed: this device's zone)               | `zones` (IANA names), `hour24`                                              |
| `habits`      | daily ticks with streaks, kept in the file under `log:`      | `habits`, `days`                                                            |
| `goals`       | progress bars nudged with + and −, written back to the file  | `goals` (`Label \| now \| target \| unit`), `step`                          |
| `problems`    | vault health                                                 | —                                                                           |

`where:` matches every listed field: a value, a list of accepted values, `true`/`false`, or an empty value
for "not set". `sort:` is a field name, `-field` for descending, or `title`.

## Asking the agent

The chat agent knows these formats. "Add a countdown to the next event on my home", "make a Study space with
my courses and a focus timer" or "switch to the stars background with a coral accent" produce an edit to
these files. Edits under `.brain/` always wait for your approval in the chat before they land.

## API

| Route                      | Body / result                                                      |
| -------------------------- | ------------------------------------------------------------------ |
| `GET /api/cockpit`         | `{ theme, dashboards }`: path, source, sha256 `hash`, `exists`     |
| `POST /api/cockpit/write`  | `{ path, content, baseHash }` → commit; 409 when the file moved on |
| `POST /api/cockpit/remove` | `{ path, baseHash }` → removes a dashboard (never the theme)       |
| `GET /api/activity?days=`  | commits per day, privacy-filtered                                  |

Writes accept only `.brain/theme.md` and `.brain/dashboards/<name>.md` (lowercase, digits, dashes). The
watcher sends a `cockpit` server-sent event whenever one of them changes on disk.

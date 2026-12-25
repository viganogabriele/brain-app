# The cockpit: dashboards and theme as Markdown

The app's name, its home page, its other "spaces" and its look are not settings in a database: they are two kinds of
Markdown file inside the vault. They are versioned with the rest of the vault, can be edited in any editor,
and the app follows every change within a second.

```
.brain/
  theme.md                look and feel (frontmatter) and your own notes (body)
  dashboards/
    home.md               the first dashboard (lowest `order`) is the home page
    work.md               every other file is a space in the sidebar, at /d/work
```

Nothing here is required. Until a file exists the app generates it from the vault's structure (the git
author's first name, from `GIT_AUTHOR_NAME` or the git configuration, for the app's name; a home page with the greeting, open tasks, the agenda, study time and activity) and writes it on the first change made in the app. Every change made in the app is one
commit, `app: customize .brain/dashboards/home.md`, that Undo and git can revert like any other.

## theme.md

```markdown
---
name: Ada # the app's name (sidebar, browser tab, installed app, sign-in page) and the greeting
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
sidebar: [dashboards, collections] # order of the sidebar sections, below Home and Tasks
---

Anything below the frontmatter is yours: the app keeps it as it is.
```

The name is also shown to a visitor who has not signed in, on the sign-in page and as the title of the
installed app: leave out anything you would not put there.

Every key falls back to its default on its own, so a typo never breaks the page. Keys the app does not know
are kept when it rewrites the file. **Settings → Appearance** (`⌘,`) edits the same keys with a live preview; `⌘K`
can switch the accent or background directly ("accent rose", "background stars").

## dashboards/&lt;name&gt;.md

````markdown
---
title: Work
icon: briefcase # any lucide.dev icon name
description: Projects and people for the day job
order: 10 # lowest is the home page
collections: [projects, people] # optional: the collections shown under this space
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

**Collections of a space.** The sidebar shows each collection under one space. Without `collections:` it is
the space whose widgets show it most; the home page never owns one, and what no space shows is listed under
**Whole vault**. Set the key by hand or from **Name, icon and collections** in the space's menu; an empty list
means none.

A block that cannot be read (bad YAML, no `type:`) shows its error in place and is written back exactly as
it was, so hand edits are never lost. In the app, **Edit layout** in the page's **…** menu (or the `E` key) turns
on drag to reorder, size buttons, settings for every option, duplicate and remove; **Edit Markdown source**
opens the file itself.

Rows never end in a hole: outside edit mode the last widget of a row takes the columns the next one did not
fit into. The file keeps the size that was chosen.

### Widgets

| type          | what it shows                                               | options                                                                                |
| ------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `hero`        | greeting, clock, day / week / month / year progress         | `greeting`, `name`, `subtitle`, `style: full\|compact`, `clock`, `progress`            |
| `tasks`       | open tasks with check-off and quick add                     | `show: open\|due\|today`, `list` (a task list name), `limit`                           |
| `agenda`      | dated items ahead, on a timeline                            | `days`, `limit`, `collections`, `overdue` (collections whose passed dates stay on top) |
| `stat`        | a count with a 12-month sparkline                           | `collection`, `where`, `field` (date for the trend), `label`                           |
| `breakdown`   | a collection split by one field                             | `collection`, `field`                                                                  |
| `collection`  | items of a collection                                       | `collection`, `where`, `sort`, `display`, `limit`                                      |
| `stale`       | items past their `stale_after_days`                         | `limit`, `prompt` (`{slug}`, `{title}`, `{age}`)                                       |
| `resurface`   | random notes, the same all day, with Shuffle                | `count`, `collections` (`notes` = outside collections), `excerpt`                      |
| `graph`       | the link graph                                              | `collections`                                                                          |
| `activity`    | vault changes per day as a heatmap, with streaks            | `days`                                                                                 |
| `changes`     | the latest commits to the vault, with Undo                  | `limit`, `origin` (`app`, `agent`, `sync`, `external`)                                 |
| `capture`     | one field that saves a task or a collection item            | `targets` (`task`, collection names, in order), `placeholder`                          |
| `note`        | one note, rendered                                          | `note` (a slug)                                                                        |
| `text`        | Markdown written in the block                               | `text`, `large`                                                                        |
| `links`       | tiles for sites and notes                                   | `links` (`Label \| https://…` or `Label \| [[slug]]`)                                  |
| `countdown`   | days to (or since) a date, or to the next dated item        | `date`, `label`, `from` (fills the ring), or `collection` + `field`                    |
| `focus-timer` | pomodoro rounds with a chime                                | `minutes`, `break`                                                                     |
| `study`       | time studied today and this week, streak, next exam, timer  | —                                                                                      |
| `course`      | a note of lessons as steps to open and tick off             | `note` (a slug)                                                                        |
| `clock`       | world clocks (none listed: this device's zone)              | `zones` (IANA names), `hour24`                                                         |
| `habits`      | daily ticks with streaks, kept in the file under `log:`     | `habits`, `days`                                                                       |
| `goals`       | progress bars nudged with + and −, written back to the file | `goals` (`Label \| now \| target \| unit`), `step`                                     |
| `problems`    | vault health                                                | —                                                                                      |
| `pulls`       | your open GitHub pull requests, with **Show private** on    | `limit`                                                                                |
| `delegations` | open delegations from the register, the most urgent first   | `limit`, `team`                                                                        |

`where:` matches every listed field: a value, a list of accepted values, `true`/`false`, or an empty value
for "not set". `sort:` is a field name, `-field` for descending, or `title`.

### Courses

The `course` widget turns a note into a course: `##` is a module, `###` a lesson, `- [ ]` a step. Ticking a step
rewrites its line in the note, as one commit.

```markdown
## Soil

### Compost

- [ ] Watch [Compost basics](https://example.com/video), Ada, 4:20
- [ ] Practice: build a heap in the shade
- [ ] Answer: why turn it?
- [ ] Read [a longer guide](https://example.com/guide), optional
```

A step that starts with a link becomes a card that opens it. A step that ends in "optional" does not count
towards the progress, and a section without steps is shown as reference text below the modules.

## Study

`/study` keeps the time spent studying: a pomodoro timer or a stopwatch, time added by hand, subjects with
their weekly goal and exam dates, daily and weekly goals, the streak and the history. It is app data (`app.db`),
like tasks, not vault Markdown. The running timer is shared by every device: a round finished while the app was
closed is recorded once, and never for longer than its length.

## API

| Route                      | Body / result                                                      |
| -------------------------- | ------------------------------------------------------------------ |
| `GET /api/cockpit`         | `{ theme, dashboards }`: path, source, sha256 `hash`, `exists`     |
| `POST /api/cockpit/write`  | `{ path, content, baseHash }` → commit; 409 when the file moved on |
| `POST /api/cockpit/remove` | `{ path, baseHash }` → removes a dashboard (never the theme)       |
| `GET /api/activity?days=`  | commits per day, privacy-filtered                                  |
| `/api/study…`              | subjects, sessions, goals and timer: see `shared/src/study.ts`     |

Writes accept only `.brain/theme.md` and `.brain/dashboards/<name>.md` (lowercase, digits, dashes). The
watcher sends a `cockpit` server-sent event whenever one of them changes on disk.

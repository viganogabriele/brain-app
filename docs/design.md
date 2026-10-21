# Design notes for implementers

The local reference is [`design-reference.html`](design-reference.html), an exported Claude
Design canvas. Use its visual language, not its example data, domain screens, settings or export controls.
`SPEC.md` §§5 and 11 define the supported interface and take precedence over the reference.

The shared UI uses the spec's dark palette and bundled Inter/JetBrains Mono. Desktop chrome uses inset
bordered panels, quiet counts, compact controls and a restrained lime active state. Buttons and fields are
36px on desktop and at least 44px on phones. `ui/button.tsx` owns button variants and sizes, `app-control`
styles native fields, and `ui/page-header.tsx` owns browse-view heading hierarchy. Keep these shared rather
than styling each action independently.

Collection search, view switching and New stay visible. Filter, sort and the board/calendar field selector
are secondary controls: a disclosure on desktop and a bottom sheet on phones. URL filters survive closing
these controls; active filters remain indicated and can be cleared. The dashboard and collection identities
come from the vault's metadata, never from sample data in the reference.

Today adapts to the actual pane width, without stretched cards. Item pages use a reading column and a
property inspector where space permits; property rows respond to the inspector's width. On phones the
order is header, properties, body, linked items and history. Properties display typed values until
explicitly activated for editing. Chat keeps one header containing thread and pane actions, with a single
composer surface and no preset prompt library.

## Tokens (SPEC §5.9) → Tailwind classes

| Role                          | Value                                              | Class                                           |
| ----------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| Ground                        | `#060708`                                          | `bg-background`                                 |
| Panel surface                 | `#0F1114`                                          | `bg-card`                                       |
| Raised surface, hover, inputs | `#13161B`                                          | `bg-muted`, `bg-accent`, `bg-popover`           |
| Borders                       | `#1E2128` / `#2C3038`                              | `border-border` / `border-input`                |
| Text                          | `#E6E8EB`                                          | `text-foreground`                               |
| Secondary text                | `#A7ADB6`                                          | `text-subtle-foreground`                        |
| Muted text                    | `#8B919B`                                          | `text-muted-foreground`                         |
| Accent (lime)                 | `#B6F25C`                                          | `text-primary`, `bg-primary`, `ring-ring`       |
| Warning                       | `#FBBF24`                                          | `text-warning`                                  |
| Error                         | `#FB7185`                                          | `text-destructive`                              |
| Collection colours            | teal, blue, violet, pink, amber, lime; notes white | `bg-collection-teal`, `text-collection-blue`, … |

- Fonts: Inter (`font-sans`, default) for UI; JetBrains Mono (`font-mono`) for paths, slugs, counts, code.
- Panels: `rounded-lg` (12px) with `border`; controls `rounded-md` (8px); gaps `gap-2.5` (10px).
- Touch targets ≥ 44px on the phone: `min-h-11 min-w-11` on interactive elements below `md`.
- A collection's colour comes from `Collection.color` (a palette name). Map name → class with a static
  lookup object (shadcn lint requires static class names).
- Text contrast ≥ 4.5:1: body text uses `text-foreground` or `text-subtle-foreground`; `text-muted-foreground`
  only for secondary labels on `bg-background` / `bg-card`.

## Shell (SPEC §5.1)

**Desktop (≥ 1024px)**

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◆ brain   Today › …breadcrumb          [ ⌘K Search… ]        ● synced   [≡] │  top bar, 48px
├────────────┬───────────────────────────────────────────┬─────────────────────┤
│ Today      │                                           │ Chat pane           │
│ Graph      │  main view                                │ (resizable,         │
│ ─────────  │                                           │  ⌘J collapses,      │
│ ● Tasks  4 │                                           │  expand to full     │
│ ● Contacts │                                           │  width)             │
│ …          │                                           │                     │
│ Notes   12 │                                           │                     │
│ Problems ③ │                                           │                     │
│            │                                           │                     │
│ ◻ Show     │                                           │                     │
│   private  │                                           │                     │
└────────────┴───────────────────────────────────────────┴─────────────────────┘
```

- Left nav ~220px: Today · Graph · one entry per collection (icon in the collection colour, label, count in
  mono, right-aligned) · Notes · Problems (count badge, warning colour when > 0). Bottom: "Show private"
  switch. Active entry: `bg-muted` and `text-foreground`; others `text-subtle-foreground`.
- Sync status in the top bar: a dot + word (synced / syncing / local only / conflict). Conflict = red banner
  under the top bar listing the conflicting files.

**Phone (< 768px, the 390px reference)**

```
┌──────────────────────────┐
│ ◆ brain    [🔍] [🔒]     │  header: search + private toggle
├──────────────────────────┤
│                          │
│  current tab             │
│                          │
├──────────────────────────┤
│  Chat · Today · Browse   │  bottom tabs, 56px, safe-area padding
└──────────────────────────┘
```

- Chat is the landing tab. Item pages open full screen with a back button. "Ask about this" switches to Chat
  with the item attached.
- **Browse** (canvas M18 "More"): a list of collections with icon, label and count, then Notes, Graph,
  Problems (with count), and the Show private switch. Rows 52px tall.
- Between 768 and 1024px: desktop layout with the chat pane collapsed by default.

## Today (canvas D1 / M1 → SPEC §5.2)

Cards in a responsive grid (one column on the phone, two on desktop):

1. **Due and upcoming** (widest card): grouped by day ("Today", "Tomorrow", weekday + date), overdue group
   first in warning colour. Each row: collection dot, title, collection label, the date field name in mono
   muted. Items of collections with a `done` field get a checkbox (read-only until Phase 4). A quick-add input
   at the bottom ("Add a task…").
2. **Getting stale** (the old "Reconnect"): oldest first, max 5: title, relative age ("4 months"), an "Ask"
   ghost button that pre-fills the chat with `Draft a message to [[slug]]`.
3. **Problems**: the count, big number in mono, links to Problems (the old "health" card).
4. **Recent changes**: last 10 commits: origin badge (app / agent / sync / external), subject, files in mono,
   relative time; Undo on app and agent commits (Phase 2).
   A month calendar with all agenda collections (coloured dots by collection) can sit under the cards on desktop.

## Collection view (D11 tables, D3 board, D4 calendar → SPEC §5.3)

- Header: icon + label + count; toolbar: view switch (Table / Board / Calendar, only the supported ones),
  search input, filter, sort, "+ New" (disabled until Phase 4).
- **Table** (the canvas People/Events tables are the model): sticky header, first column the title (bold)
  with the slug in mono muted beneath on desktop; one column per field; dates as relative age with the exact
  date in a tooltip; numbers right-aligned with an inline bar (`bg-primary/30`) proportional to the column
  max; enums as small pills; links as chips with the target's title; lists as comma-separated pills. On the
  phone the table becomes a card list (title + summary fields).
- **Board**: one column per enum value (declared order), column header with value and count; cards show
  title and summary fields; drag is Phase 4 (a toast previews the write: "status: raw → draft").
- **Calendar**: month grid, items as chips on their day coloured by collection, ‹ › month navigation and
  "Today". On the phone: a week list instead of the grid.

## Item page (D5 Person as the model → SPEC §5.4)

```
┌──────────────────────────────────────────────┬───────────────────┐
│ ● Contacts                                   │ Properties        │
│ Marta Quiroga                    🔒          │ name   Marta …    │
│ Head of data · Lumen Labs                    │ role   …          │
│ [Ask about this] [Open in graph] [Copy …]    │ …                 │
├──────────────────────────────────────────────┤                   │
│ Body (rendered markdown, wikilinks)          ├───────────────────┤
│                                              │ Linked            │
│                                              │  Gatherings (2)   │
│                                              │  · River City …   │
├──────────────────────────────────────────────┤ History           │
│                                              │  app: … 2h ago    │
└──────────────────────────────────────────────┴───────────────────┘
```

- Desktop: two columns (body left ~2/3, Properties + Linked + History right). Phone: one column, order
  header → properties (collapsible) → body → linked → history.
- Properties: label in mono muted (field name), value typed: text, number, date (with relative age), enum
  pill, boolean switch, links as chips, lists as pills, nested values as a mono `<pre>` block. Read-only in
  Phase 1; a lock icon on `readonly` files.
- Body: wikilinks are links to `/items/<path>`; unresolved ones `text-destructive` with a dotted underline.
- Linked: grouped by collection (collection dot + label + count), each row title + summary fields and an
  arrow showing direction (→ links to, ← linked from, ↔ both).

## Graph (D2 → SPEC §5.5)

Full-bleed canvas on `bg-background`; nodes coloured by collection (notes white), radius by link count;
left-top floating panel of filter chips (one per collection with counts, then tags); search box that flies
to a node; side card on click (title, collection, summary, link counts per collection, Open). On the phone
the side card is a bottom sheet.

## Search (D18 → SPEC §5.6)

`⌘K` dialog (shadcn Command): input, results grouped "Items" (title, collection dot, path in mono muted,
snippet), "Actions" ("New <collection>", "Go to <collection>"), and last "Ask: <query>" with a sparkle icon.
On the phone it opens full screen from the header search button.

## Problems (D17 → SPEC §5.7)

List grouped by file: path in mono (link), then one row per problem: kind pill (unresolved link, duplicate
slug, frontmatter, missing field, enum value, wrong type, check), message, "Fix" button (pre-fills the chat:
`Fix this problem in [[slug]]: <message>`). Empty state: a check icon and "No problems".

## Chat (D7 / M19 → SPEC §4.5)

Persistent right pane on desktop, Chat tab on the phone. Thread list (collapsible on desktop, a sheet on the
phone), messages (user right-aligned on `bg-muted`, assistant left on plain background, markdown rendered,
`[[slug]]` as chips), a collapsed tool trace line ("› 5 steps · read 3, edit 2, check"), and the change card:

```
┌ Applied · 2 files +3 −1 · ✓ checks ─────────────────┐
│ contacts/new-person.md            +12              │
│ gatherings/river-city-meetup.md   +1 −0            │
│ [View diff]                                 [Undo] │
└────────────────────────────────────────────────────┘
```

Needs review: same card, warning border, the reason line ("deletes a file"), Approve (primary) / Reject.
Composer: auto-growing textarea, context chips (current page attached, removable ×), model chip
(Sonnet / Opus), mic button when speech recognition exists, Send (becomes Stop while running).

# Design notes for implementers

**Cortex**: a near-black, blue-tinted ground; glass panels lit by one accent; an ambient light behind every
page; motion that is quick and never bouncy (Linear, Raycast and personal-OS dashboards were the
references). The look is data: `.brain/theme.md` in the vault sets the accent, background, fonts, density,
radius and motion ([`cockpit.md`](cockpit.md)), and `web/src/lib/cockpit.tsx` writes them onto `<html>` as
CSS variables and `data-*` attributes. `SPEC.md` §§5 and 11 still define **functionality**.

## Tokens → Tailwind classes

All values live in `web/src/index.css`; the atmosphere and dashboard pieces in `web/src/styles/cortex.css`
and `web/src/styles/cockpit.css`. Semantic names are stable, so every page follows the theme.

| Role                              | Value / variable                                                    | Tailwind class                                                                   |
| --------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Ground                            | `#05060a` + `.ambient` layer                                        | `bg-background` (pages stay transparent)                                         |
| Sidebar / chrome                  | white-on-black glass, `--chrome`                                    | `bg-chrome`                                                                      |
| Card                              | `rgb(17 19 27 / 62%)` + backdrop blur (`--surface-blur`)            | `bg-card`, `widget-card`                                                         |
| Raised / hover                    | white at 5% / 9% / 12%                                              | `bg-raised`, `bg-raised-strong`, `bg-highlight`                                  |
| Popover / dialog / sheet          | `#0e1017` at 94%                                                    | `bg-popover`                                                                     |
| Text                              | `#eef0f6`, secondary `#a9aec0`, muted `#8d92a6`, decorative `--dim` | `text-foreground`, `text-subtle-foreground`, `text-muted-foreground`, `text-dim` |
| Accent (theme)                    | `--accent-color`, ink `--accent-ink` chosen for contrast            | `bg-primary`, `text-primary`, `text-primary-foreground`                          |
| Gradient partners (theme)         | `--accent-color-2`, `--accent-color-3` (derived or `accent2`)       | `text-accent-2`, `bg-accent-3`, `text-gradient`                                  |
| Soft accent                       | accent at 14%                                                       | `bg-primary-soft`                                                                |
| Hairline / stronger line          | white at 7% / 12%                                                   | `border-border`, `border-border-strong`                                          |
| Warning / danger / info / success | `#fbbf6a` / `#ff7a8a` / `#7dd3fc` / `#5eead4`                       | `text-warning`, `text-destructive`, `text-info`, `text-success`                  |
| Collection colours                | teal, blue, violet, pink, amber, lime, white                        | `bg-collection-teal`, `text-collection-blue`, …                                  |
| Radius (theme)                    | `--radius` panels, `--radius-inner` (64%) nested blocks             | `rounded-3xl` / `rounded-xl`, `rounded-2xl` / `rounded-md`                       |
| Density (theme)                   | `--density` multiplies page padding, grid gaps and widget padding   | —                                                                                |

Accent rules (2026-12): `--accent-color` is the theme accent **lifted until it reaches 4.5:1 against the
darkest panel** (`#171a24`), keeping its hue, so it works as text (`text-primary`, links, the active pill) as
well as a fill; `--accent-ink` is whichever of `#05060a` and white contrasts more with it (WCAG ratio, not a
luminance threshold). Both are computed in `applyTheme` (`web/src/lib/cockpit.tsx`); tests in
`web/test/cockpit/accent.test.ts`.

Focus: one indicator for everything, a solid 2px `--ring` (the accent) outline at 2px offset on
`:focus-visible`; field shells (`field-shell`) show it as an accent border with a 3px halo instead. A
"Skip to content" link is the first Tab stop on every page.

Breakpoints: the desktop shell (sidebar, chat pane) needs width ≥ 768px **and** height ≥ 512px: the `desk:`
custom variant in CSS and `DESKTOP_SHELL` / `isPhoneShell()` in `web/src/lib/viewport.ts`. Page layouts still
use width breakpoints. Dialogs are bottom sheets below 640px (`sm`), riding above the on-screen keyboard
through `--keyboard-inset`.

Small type tokens: `text-2xs` (11px), `text-3xs` (10px), `tracking-eyebrow`, `leading-display`. Never use
arbitrary values (`text-[11px]`): the shadcn lint refuses them. Runtime values (an index for a stagger, a
ratio, a swatch colour) go through `styleVars()` (`web/src/lib/style-vars.ts`), a ref that sets CSS custom
properties; stylesheets read them. State goes in `data-*` attributes (`data-editing`, `data-dragging`,
`data-level`), not in ad-hoc classes.

## Type, shape and rhythm

- Fonts are bundled locally (fontsource): **Geist** (UI, default), **Geist Mono** (paths, clocks, code),
  **Instrument Serif** (the italic accent word in greetings and headings: `font-serif italic`), plus
  Urbanist and Inter as theme choices. `font-display` follows the theme (`editorial` = serif headings).
- Headlines are large and light with tight tracking; the greeting is 48–72px with the name in gradient
  serif italic. Eyebrows are 11px uppercase with `tracking-eyebrow`. Numbers use `tabular-nums`.
- Controls are pills, icon buttons circles. Cards and dialogs use `--radius`.
- Motion: 180–300ms, `--ease-out` (`cubic-bezier(.22,1,.36,1)`); entrances rise 10px out of a 4px blur
  with a 45ms stagger (`rise`, `route-enter`); springs only for layout (the sidebar pill, the dock, the
  gallery tabs). `motion: none` in the theme or the OS reduced-motion setting turns all of it off.
- Lime is no longer special: the accent identifies the primary action, the active nav pill and focus.

## Atmosphere

- `.ambient` (fixed, behind everything): `aurora` (three drifting accent blobs), `nebula` (a slow conic
  swirl, blobs and a starfield), `grid` (a perspective horizon), `stars` (a canvas starfield whose near
  stars link into faint constellations), `mesh` (still gradient), `plain`. `glow` scales its opacity;
  `grain` adds film grain; a vignette keeps edges dark.
- `data-spotlight` on a card lights a radial glow and a 1px gradient border under the pointer (one global
  pointer listener, `useSpotlight`).
- The brain orb (`brain-orb`) is a turning conic sphere in the three accents.

## Shared primitives and APIs

Import directly from `web/src/components/ui/<name>.tsx`; all primitives retain their existing accessible
roles, labels, keyboard interactions and native/Radix props. Their `className` is for layout only at call
sites: shadcn lint rejects per-page restyling of shared primitive colours, shapes and type. Add a shared
variant when the system needs one. Use static classes and `cn`; do not construct Tailwind strings.

- **Button**: `variant="default" | "secondary" | "outline" | "ghost" | "soft" | "destructive" | "link"`.
  Default = lime; secondary/outline = raised graphite; soft = lime tint; destructive = danger tint.
  `size="default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg"`.
  Default 40px desktop, sm 36px, xs 32px; icon sizes match (40/32/36/48px). All phone sizes ≥44px.
  `layout="default" | "full" | "row"`, `asChild` supported. Icon-only actions always need `aria-label`.
- **Input / SelectTrigger**: raised pills, transparent border until focus or invalid state. Inputs are
  40px desktop / 44px phone; select `size="default" | "sm"` (40/36 desktop). **SelectField** keeps
  `label`, `value`, `options`, `onChange`, `disabled`, `invalid`; it composes the same Select.
- **Textarea**: 16px radius, `variant="default" | "composer"`; composer stays transparent inside its
  containing surface. **DatePicker** preserves its existing label/value/onChange/editing API and circular
  day buttons. Month/year selectors and navigation use the same controls.
- **Badge**: existing `default`, `secondary`, `outline`, `destructive`, `ghost`, `link` variants, now pills;
  outline is a quiet graphite fill. **TabsList**: `variant="default" | "primary" | "line"`; default has
  a raised active pill, primary has a lime active pill, line retains the underline option.
- **Card**: `variant="default" | "raised" | "glass" | "hero"`; default card, grey highlight, glass,
  or deep green gradient. Keep CardHeader/Title/Description/Action/Content/Footer for consistent padding.
- **Dialog / Sheet**: 24px radius, soft shadow, blurred scrim, circular close action. Below 640px a dialog is a
  full-width bottom sheet (rounded top, safe-area padding); its scroll viewport never takes focus, so the
  first control does. Sheet retains
  `side="top" | "right" | "bottom" | "left"`; use bottom on phones. Popovers and menu surfaces use
  16px radius and floating shadows; menu rows use 12px hover blocks with ≥44px phone targets.
- **Checkbox**: circular 20px visual with lime checked state. **Switch**: `size="default" | "sm"`,
  lime on / graphite off. Both preserve native Radix controlled and uncontrolled APIs.
- **Table**: quiet headers, spaced rounded rows with hover fill; no dense dividing-line grid. ScrollArea,
  Separator, Skeleton, Tooltip, Command, Disclosure, Hint, ConfirmAction, Resizable and Sonner inherit
  the same palette, motion, focus and radius rules. Retain their current behaviour and APIs.
- **PageHeader**: `title: ReactNode`, optional `icon`, numeric `count`, `description`, `children` (actions).
  Large light title, pill count, quiet description, flexible action row. It no longer adds a divider.

New page building blocks:

| Component / file                                       | Props (in addition to native element props / `className`)                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `StatTile` / `stat-tile.tsx`                           | Required `eyebrow`, `value`, `label` (ReactNode); optional `icon` (LucideIcon), `children`; `tone="default" | "raised"                                            | "lime"               | "hero"`   |
| `IconBadge` / `icon-badge.tsx`                         | Required `icon` (LucideIcon); `tone="lime"                                                                  | "muted"                                             | "white"`; `size="sm" | "default" | "lg"` (32/40/48px). Decorative icon; name its surrounding action. |
| `SectionLabel` (alias `Eyebrow`) / `section-label.tsx` | `children`; optional `index: string                                                                         | number`, rendered as `(01)`; native paragraph props |
| `Avatar` / `avatar.tsx`                                | Required `name`; optional `initials`; `tone="lime"                                                          | "teal"                                              | "blue"               | "violet"  | "pink"                                                            | "amber" | "neutral"`; `size="sm" | "default" | "lg"`(28/40/48px). Accessible image named by`name`. |
| `AvatarStack` / `avatar.tsx`                           | Native div props, children Avatar elements; overlaps with a card-coloured ring                              |
| `EmptyState` / `empty-state.tsx`                       | Required `icon` (LucideIcon), `title`; optional `description`, `action` (ReactNode); native div props       |

StatTile labels support inline emphasis: `label={<>regular <strong>users</strong> use the system</>}`.
Use real counts; never introduce reference/mock data. StatTile uses foreground labels on grey and hero tones to preserve contrast.

`OriginBadge` (`origin-badge.tsx`) labels a commit's origin (`app`, `agent`, `sync`, `external`, `other`) with one
shared colour per origin; Today and item History both use it.

**No vault-specific branching.** Pages never change behaviour because of a collection's name, icon or field names
(no "people", "events" or "projects" special cases). They read structure instead: a calendar view without a `done`
field reads as a timeline, a date field with `stale_after_days` drives "Getting stale" and the overdue filter,
`summary` fields drive card and row details, and every item gets the same Edit, Ask and graph actions.

## Page states

Every page loads and fails the same way, from `web/src/components/shell/page-state.tsx`:

- `PageSkeleton layout="dashboard" | "list" | "item" | "page"`: shimmer blocks with the outline of the page
  that is coming, so nothing jumps when it arrives (`layoutFor(pathname)` picks one).
- `LoadError`: an `EmptyState` that says what happened in plain words: **offline** (retries when the device
  reconnects), **unreachable** (502/503/504 or no answer: retries every 8 s), **server error** (the message and
  status; Retry only), **not found**. Never a raw `error.message` alone.

Dashboard edit mode puts its controls in one floating bar (`dash-editbar`) at the bottom: save state
("Saving…", "Saved to …", "Not saved: … Retry"), Undo (also ⌘Z, the whole visit's history), + Widget and
Done. Entering edit mode moves nothing on the page.

## Shared utility classes

- `surface-panel`: card fill, hairline, 24px radius, soft shadow. `glass-panel`: 4% white fill, 20px backdrop
  blur, hairline and top inner highlight. `bg-glass` is fill only.
- `dotted-grid`: subtle 20px radial-dot texture. `lime-glow`: radial lime wash. `hero-gradient`: deep green
  gradient. Background-image utilities overwrite one another: use nested wrappers when combining them.
- `text-display`, `text-stat`, `section-label`: shared type styles. `panel-heading`: quiet flex section row.
- `app-control`: native single-line field pill; 40px desktop / 44px phone, raised fill and lime focus.
- `list-row`: 52px minimum row, 16px radius and raised hover; `empty-state`: quiet centered surface.
- `segmented-control`: pill track; existing `aria-pressed` buttons receive a raised active fill.
- Existing page layout helpers remain available. New page implementations should compose the shared
  surfaces and primitives rather than add global page-specific overrides.

## Shell (SPEC §5.1)

Desktop: a 240px glass sidebar inset 12px: the brain orb and vault name, a "Search or jump" pill (⌘K),
then **Spaces** (one entry per dashboard, `+` creates one from a template), **Workspace** (Tasks with the
open count, Today, Graph, Chat ⌘J) and **Collections** (from the schema), in the order `sidebar:` in
theme.md sets. Problems and Customize (⌘,) sit at the bottom. The active entry has an accent-tinted pill
that slides between entries. The top bar keeps breadcrumbs (rooted at the home dashboard's title), sync
status, private mode and the chat toggle; search lives in the sidebar on desktop.

Phone: header with the orb, search and private control; a floating glass dock **Home · Chat · Tasks ·
Browse** with a sliding active pill. Browse lists spaces, workspace pages, collections and Customize.

## Dashboards (`/`, `/d/<name>`; [`cockpit.md`](cockpit.md))

A 12-column bento grid (`dash-grid`, dense flow): sizes s/m/l/xl/full span 3/4/6/8/12 columns, heights
1–4 rows of `9.5rem × density`; below 1280px, 900px and 560px spans widen until everything is one column.
Widgets are glass `widget-card`s with an accent icon and a quiet title; the greeting is `widget-bare`.
Markdown between widgets spans the row: a lone heading is a divider (`dash-heading`), anything else prose.
Edit mode dashes the borders, freezes widget content and floats a toolbar on each block (drag handle, sizes,
settings sheet, duplicate, remove with Undo). Every widget has an error boundary.

## Today (`/today`; canvas D1 / M1 → SPEC §5.2)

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

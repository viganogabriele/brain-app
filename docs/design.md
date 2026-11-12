# Design notes for implementers

The visual system follows the HubSpot CRM redesign (Urbanist, graphite, lime, circular icons), Quarn
(floating controls, restrained glow and dotted grids), and ClauseOS (occasional deep green hero surfaces).
The older `design-reference.html` is historical. `SPEC.md` §§5 and 11 still define **functionality**:
routes, keyboard shortcuts, private filtering, metadata-driven navigation and responsive behaviour.
The graphite system below replaces the old Inter / small-radius / bordered-box treatment.

## Tokens → Tailwind classes

All colour values live in `web/src/index.css`. Existing semantic names remain compatible.

| Role                     | CSS value / variable                                                                                               | Tailwind class                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Ground                   | `#0B0B0C`                                                                                                          | `bg-background`                                                                          |
| Sidebar / chrome         | `#111113`                                                                                                          | `bg-chrome`                                                                              |
| Card                     | `#161618`                                                                                                          | `bg-card`                                                                                |
| Raised / inputs / chips  | `#1F1F22`                                                                                                          | `bg-raised`, `bg-muted`, `bg-secondary`                                                  |
| Strong raised / hover    | `#2A2A2E`                                                                                                          | `bg-raised-strong`, `bg-accent`                                                          |
| Secondary highlight tile | `#3A3A3E`                                                                                                          | `bg-highlight`                                                                           |
| Popover                  | `#1B1B1E`                                                                                                          | `bg-popover`                                                                             |
| Text                     | `#F4F4F5`                                                                                                          | `text-foreground`                                                                        |
| Secondary text           | `#A1A1AA`                                                                                                          | `text-subtle-foreground`                                                                 |
| Muted labels             | `#94949E`                                                                                                          | `text-muted-foreground`                                                                  |
| Decorative dim only      | `#71717A` (`--dim`)                                                                                                | CSS only; never small readable text                                                      |
| Lime                     | `#C5F35C`, dark foreground `#0B0B0C`                                                                               | `bg-primary`, `text-primary`, `text-primary-foreground`                                  |
| Soft lime                | `rgb(197 243 92 / 12%)`                                                                                            | `bg-primary-soft`                                                                        |
| Hairline / stronger line | white at 6% / 10%                                                                                                  | `border-border`, `border-border-strong`, `border-input`                                  |
| Glass                    | white at 4%, inner highlight white at 6%                                                                           | `bg-glass`, `glass-panel`                                                                |
| Warning / danger / info  | `#FBBF24` / `#FB7185` / `#7DD3FC`                                                                                  | `text-warning`, `text-destructive`, `text-info`                                          |
| Success                  | lime                                                                                                               | `text-success`                                                                           |
| Collection colours       | teal `#5DD6BF`, blue `#8AB4F8`, violet `#B5A1ED`, pink `#ED9BC7`, amber `#F0C16E`, lime `#C5F35C`, white `#E4E4E7` | `bg-collection-teal`, `text-collection-blue`, etc.                                       |
| Hero gradient            | `#1F5B33` → `#2E7D4A`                                                                                              | `hero-gradient`                                                                          |
| Radius                   | small 12px / nested 16px / panel 24px                                                                              | `rounded-sm`, `rounded-md` or `rounded-2xl`, `rounded-lg` / `rounded-xl` / `rounded-3xl` |
| Card shadow              | `0 4px 24px rgb(0 0 0 / 12%)`                                                                                      | `shadow-card`                                                                            |
| Floating shadow          | `0 20px 64px rgb(0 0 0 / 36%)` + top highlight                                                                     | `shadow-float`                                                                           |

Muted labels are deliberately lighter than the reference's `#71717A`: readable text must meet 4.5:1 on
its surface, including raised controls. On `bg-highlight` or a hero, prefer `text-foreground` for small text.
The radius names preserve existing page compatibility; use `rounded-2xl` for nested 16px blocks and
`rounded-3xl` for 24px panels. Collection colour → class maps must stay static (`lib/collections.ts`). Never interpolate Tailwind names.

## Type, shape and rhythm

- **Urbanist Variable** (`font-sans`) is bundled locally. **JetBrains Mono Variable** (`font-mono`) is for
  paths, slugs and code. Counts and stats use Urbanist with `tabular-nums`.
- Headlines: 32–56px, weight 400–500, tight tracking; `text-display` is fluid 32–56px with 1.08 line height.
  Two-tone headings can combine `text-subtle-foreground` with a `text-foreground` span. `PageHeader.title`
  accepts React content. Body: 14–15px, 400–500. `text-stat`: fluid 40–56px, weight 300, tabular figures.
- Controls are pills (`rounded-full`); icon buttons are circles. Multi-line fields and nested blocks use
  16px. Cards/dialogs use 24px. Avoid hard boxes inside boxes; distinguish surfaces with fills.
- Desktop controls are 36–40px (compact 32px only where needed); phone controls are at least 44px.
  Boolean primitives expand their phone hit areas to 44px using a transparent pseudo-element.
- Desktop page padding 28–40px, card padding 20–28px, grid gaps 16–20px. `page-content` supplies shared
  page rhythm and phone padding. Use narrow reading columns where appropriate.
- Hover/press transitions run 180–200ms ease-out, buttons press to 0.98 scale. Global reduced-motion
  rules disable transitions and animations. Focus uses lime at 40%, with a 2px offset.
- Lime identifies the primary action or one highlight; avoid multiple competing lime tiles. Deep green
  hero surfaces should appear at most once per screen. Preserve the real vault's labels and data.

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
- **Dialog / Sheet**: 24px radius, soft shadow, blurred scrim, circular close action. Sheet retains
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

Desktop uses a 224px sidebar panel inset 12px from the viewport (196px on tablets), 24px corners, a lime
brain glyph in a rounded square and the Urbanist wordmark. Small Workspace / Collections labels separate
metadata-driven navigation groups. The active nav pill has a graphite fill and lime icon; counts are quiet
Urbanist tabular numbers. Search and chat shortcut hints sit at the bottom.

The light 64px top bar contains breadcrumbs, raised search pill with ⌘K, sync status when relevant, private
mode and chat controls. Sync errors/conflicts retain their status pill and conflict-file banner. Idle/local
status stays hidden as before. The resizable chat pane has its own rounded floating card; ⌘J, close and
expand/restore retain their behaviour. Main content has a very faint lime glow and 28–40px page padding.

Phone: 72px header with brand, circular search and private control. Bottom tabs **Chat · Today · Tasks ·
Browse** sit in a floating pill dock with safe-area spacing and 52px targets. The dock participates in layout
so content/composer is never obscured. Search stays full-screen on phones, and item pages keep their back
button. Between 768 and 1024px, the sidebar stays visible and chat starts collapsed. No routes, accessible
names or interaction text change with this visual phase.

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

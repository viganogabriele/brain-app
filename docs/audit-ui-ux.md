# UI and UX audit of the web app

Scope: every route in `web/src/routes` (`/`, `/d/$name`, `/today`, `/tasks`, `/c/$name` as table, board and
calendar, `/items/$`, `/notes`, `/browse`, `/graph` 2D and 3D, `/problems`, `/chat`, `/customize`), the ⌘K
palette, dialogs, sheets, menus, toasts, the chat dock, the theme studio and Dashboard edit mode (drag, resize,
gallery, widget settings, Markdown source). Priority on the Dashboard (`/` and `/d/$name`).

How: `pnpm demo` (example vault), real server and Vite, Chromium driven by Playwright. Two scripts (kept in the
git-ignored `audit-shots/`, with every screenshot) walked:

- 17 pages × 7 viewports: 1920, 1440, 1024, 820, 390, 360 and a phone in landscape (844×390), recording console
  errors and warnings, failed and duplicated requests, horizontal scroll, elements wider than the viewport,
  layout shift, touch targets under 24 px and axe-core (WCAG 2.0/2.1/2.2 A and AA) at 1440 and 390.
- Dialogs and focus (⌘K, rename, Markdown source, new task, new item, widget gallery, widget settings, chat dock),
  a 40-step keyboard walk of the home page, slow network (2.5 s per request), every API answering 500, the server
  unreachable, private mode, three `.brain/theme.md` variants (ice + compact + editorial + stars + solid;
  amber + spacious + motion none + grid + outline + radius 4; a dark custom `#1e3a8a` + mono + plain), 200 %
  zoom (720×450 CSS px at DPR 2), an external edit seen through SSE, very long unicode/emoji titles, missing
  fields and 527 items in one collection.

Baseline before any change: `pnpm check` clean, `pnpm test` 989/989, no horizontal scroll on any page at any
width, an external edit shown in 347 ms, 527 items rendered without errors.

Legend: **[B]** logic bug · **[V]** visual / responsive · **[S]** missing state (loading, empty, error, hover,
focus) · **[A]** accessibility · **[Q]** code / build quality · **[F]** new function. Severity **P0** (data loss or
security) to **P3** (polish). Each item ends with its final state: ✅ fixed · ⏳ open (with the reason).

Re-check of the previous audit (`AUDIT.md`): its ✅ items were re-tried in the browser (rename dialog reset,
removal Undo, Quick capture restore, focus timer, `E`/`Esc` blocked by overlays, Vault health while loading,
legend links filtered, task title opens the task, hero sentences, empty title fallback, skeletons and Retry on
every widget, edit bar placement and sizes, mini graph keyboard access). All behave as described. Its two open
items are 4 and 5 below.

## Logic bugs

1. **[B] P2 · every page · all widths.** `/api/cockpit` and `/api/tasks` are fetched twice on every page
   load. Steps: open any page with the network panel. Cause: `useSSE` invalidates both queries on every `hello`,
   including the first one that arrives right after the initial fetch.
2. **[B] P3 · `/items/<missing>` · all widths.** The 404 for a missing item is requested twice. Cause: the
   item query is not marked as settled for 4xx in the item page's second consumer (breadcrumb label).
3. **[B] P2 · Dashboard edit · all widths.** (open in `AUDIT.md`) React keys of dashboard blocks are derived
   from type + title + occurrence: removing the first of two identical widgets hands its key, and its local
   state (open settings, focus, animation), to the second. Cause: no identity that survives local edits.
4. **[B] P2 · every dialog · all widths.** (open in `AUDIT.md`) Initial focus lands on the scroll viewport of
   `ScrollArea` instead of the first control (rename space, new item, any dialog without its own autofocus),
   drawing a ring around the whole content. Cause: the `ScrollArea` viewport is always `tabIndex=0`, and
   `DialogContent` wraps every dialog in one.
5. **[B] P2 · chat dock · ≥768.** `⌘J` opens the chat pane but focus stays on `<body>`: keyboard users must
   tab through the whole page to reach the composer. Cause: the dock never moves focus.

## Missing states

6. **[S] P1 · every page · all widths.** When the API fails, every page (Chat and Graph included) shows one line
   of raw text, "Could not load the vault: Failed to fetch" or "…: Internal server error", and a bare Retry.
   Nothing says whether the server is down, the network is gone or the server failed, and nothing retries by
   itself. Steps: stop the server, or answer 500, and open any page. Cause: `MetaState` in `app-shell.tsx` and
   `ReadState` print `error.message`.
7. **[S] P2 · `/`, `/today`, `/tasks`, collections, items · all widths.** The loading state of every page is
   the same three grey bars from `MetaState`, then a second, different skeleton from the page: content jumps
   twice. Cause: one generic skeleton at the shell level.
8. **[S] P2 · every page.** With private mode on, the only signal is the eye icon's fill: nothing reminds the
   owner that private notes are on screen (screen sharing, a phone on the table).
9. **[S] P2 · Dashboard edit.** Saving is invisible: no "Saving…" or "Saved", and a failed save is only a toast
   that disappears; there is no Undo for the last layout change other than removal.
10. **[S] P3 · shell.** While loading or after an error the sidebar shows empty "Collections" and "Spaces"
    headings.
11. **[S] P3 · `/items/<missing>`.** The not-found page offers "Go to Today" while the home is the Dashboard.

## Visual and responsive

12. **[V] P1 · `/` · 390, 360.** The greeting fills the whole first screen (date, two-line greeting, clock,
    four pills on three lines, four rings on two lines): the Tasks widget starts below the fold. Cause: the hero
    has no phone layout.
13. **[V] P1 · `/today` · 820.** The third stat tile ("Getting stale") is clipped on the right: three tiles in a
    520 px column. Cause: a fixed three-column grid.
14. **[V] P1 · every page · phone in landscape (844×390).** The desktop sidebar appears (the breakpoint is width
    only): Collections and Workspace are cut off, the content gets 600 px and the dock disappears.
15. **[V] P1 · every dialog · 390, 360.** Dialogs stay centred cards on the phone; long ones (widget settings,
    new task) scroll inside a card, and the virtual keyboard covers the lower inputs. Cause: `DialogContent` has
    no phone variant.
16. **[V] P2 · shell · 768–1023 and `font: mono`.** The sidebar search pill wraps "Search or jump…" on two
    lines.
17. **[V] P2 · shell · height ≤ 800.** The sidebar scrolls without any hint: at 1024×768 Recipes and Notes are
    hidden under the fold.
18. **[V] P2 · `/graph` · 390, 360.** The third zoom control sits under the floating dock.
19. **[V] P3 · collections.** Two breadcrumbs: "Home › Gatherings" in the top bar and "Collections / Gatherings"
    above the title.
20. **[V] P3 · `/chat` · ≥768.** The conversation header starts 20 px left of every other page's content.
21. **[V] P3 · items with long titles.** The last breadcrumb never truncates and reaches the top-bar buttons.
22. **[V] P2 · Dashboard edit.** Entering edit mode pushes the whole page down by ~110 px (hint line and
    toolbar inserted above the grid). Cause: the hint is in the flow.

## Accessibility

23. **[A] P1 · every page with a primary button · all widths.** White text on the default accent `#7c9cff`
    has a 2.6:1 contrast (axe `color-contrast`, serious): "New task", "New item", "Create", "Save". Cause:
    `applyTheme` picks the ink with a fixed luminance threshold (0.36) instead of comparing contrast ratios.
24. **[A] P1 · every page · dark custom accent.** With `accent: "#1e3a8a"` the active dock tab, sidebar icons,
    links and `text-primary` labels are dark blue on near-black (≈ 1.9:1). Cause: the accent is used as a text
    colour as it is.
25. **[A] P1 · every page.** Navigation rows have `aria-label="Contacts 5"` while their text is "Contacts" and a
    count (axe `label-content-name-mismatch`, serious, 7–13 nodes per page); the same on the brand link.
26. **[A] P2 · item pages, notes.** Links inside prose differ from text only by colour, 2.28:1 (axe
    `link-in-text-block`, serious).
27. **[A] P2 · `/tasks`, `/today`, calendar.** The smart-input hint is 3.28:1; days outside the month are
    below 4.5:1.
28. **[A] P2 · every page.** No "Skip to content": 17 tab stops through the sidebar before the page.
29. **[A] P2 · every page.** Two focus styles (2 px outline from the base layer, a soft ring from primitives);
    the Tasks widget's quick-add input shows none.
30. **[A] P2 · `/customize` · 390.** Focusable controls inside an `aria-hidden` preview (axe
    `aria-hidden-focus`, serious).
31. **[A] P2 · `/` · 390.** The Breakdown legend scrolls horizontally without being focusable (axe
    `scrollable-region-focusable`, serious).

## Code and build quality

32. **[Q] P3 · development only.** motion logs "You have Reduced Motion enabled" on every page when the OS asks
    for reduced motion. It is a development warning; the production build was checked separately.
33. **[Q] P2 · all pages.** No visual regression or axe checks in e2e: the problems above could come back
    unnoticed.

## Systemic problems

These cause the same bug on several pages; they are fixed at the root (primitive or token), not per page.

- **S1. One generic page state.** `MetaState` (shell) and `ReadState` (pages) render the same skeleton and the
  raw error message everywhere (items 6, 7, 10, 11). Pages need a shared state component with a diagnosis
  (offline, server unreachable, server error, not found) and page-shaped skeletons.
- **S2. The accent is one colour used for three jobs.** Fill, ink on the fill, and text on the dark ground all
  read `--accent-color` and a threshold-picked ink (items 23, 24). Needs: ink chosen by contrast ratio, and an
  `--accent-text` token lifted to ≥ 4.5:1 against the ground.
- **S3. Two focus systems.** The base layer draws an outline, primitives a box-shadow ring, some inputs neither
  (item 29). One `:focus-visible` rule for all interactive elements.
- **S4. Dialog primitives are desktop-only.** `DialogContent` always centres and always wraps a focusable
  `ScrollArea` (items 4, 15); `Sheet` exists but pages do not use it on phones. Needs: a bottom-sheet layout
  below 640 px in the primitive itself, and a non-focusable viewport inside dialogs.
- **S5. Layout decided by width alone.** `app-shell.tsx` (JS) and Tailwind `md:` use `min-width: 768px` only,
  so a landscape phone gets the desktop shell (item 14). Needs one breakpoint that also requires enough height.
- **S6. `aria-label` used to add counts.** Rows override their visible name (item 25); counts belong in the
  text, hidden from sight if needed.
- **S7. SSE `hello` treated as a change.** Every connect refetches (item 1).

## Phase 2 notes

See the status marks above (updated as items are fixed) and, for each visual fix, the before/after pairs in
`docs/audit/`.

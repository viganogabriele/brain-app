# Slice: visual correction of collections and notes

## Goal

The user rejected the current UI. The screenshots they supplied document the current defects, not the desired design. The original Claude canvas remains inaccessible; do not claim a faithful reproduction. Create a coherent, restrained dark application using SPEC tokens. Preserve every existing capability.

## Owned files

web/src/components/collection/collection-view.tsx, collection-table.tsx, item-card.tsx, collection-board.tsx and calendar.tsx; web/src/components/fields/field-value-view.tsx; web/src/routes/notes.tsx. You may add a collection-local CSS file and update related tests under web/test/views/. Do not change item/edit/shell/chat/today files, global CSS or UI primitives.

## Concrete design

- Page padding 24px desktop/16px phone, consistent collection identity/icon/count. Clear separation between page heading, controls and content.
- Replace the toolbar's current three accidental rows with an intentional compact layout: segmented view switch on the left, bounded flexible search, New action on the right; secondary filter/group/date/sort controls in a quieter row when needed. At narrow content widths including when the chat pane is open, allow controlled wrapping without full-width search swallowing the toolbar. Mobile keeps views, New and a filter sheet with all controls.
- Table headers must be quiet text sort controls with a small direction icon, no individual button boxes; retain accessible sort button names and aria-sort.
- Table content must have predictable title/text/link/list column widths and compact row rhythm. Long URLs/paths/text cannot make the page or a cell absurdly wide/tall. Use generic URL formatting (human-readable domain/path, full href available); normal text wraps within bounded columns; full contents stay accessible. Horizontal scrolling may occur inside the table for many columns, never across the page. Title and slug remain distinct. Keep numeric bars, enum/list/link chips and task checkboxes functional.
- Restyle notes with the same heading/search/table rhythm. Card lists on phone must wrap long content and have clear hierarchy.
- Board: subtle column surfaces and headers with counts/dots, clean cards with title and actual summaries, compact handles on desktop but 44px on phone, preserve DnD sensors/mutation path.
- Calendar: quiet grid/header typography and readable chips, preserve all navigation/drag/mobile Move to behavior.

## Rules

- **Git attribution:** only the configured owner identity; never AI authors, coauthors or attribution trailers.
- **No vault-specific code:** collection names, field names, values and labels come from inference/schema; no owner-vault vocabulary.
- **No real data in this repository:** use the synthetic example vault and invented fixtures only. Do not open the owner's vault or copy screenshot text.
- No commits, pushes, branches, dependency changes, backend/shared changes, suppressions, skipped tests or lowered thresholds. The lead reviews, commits and integrates.
- Use existing design tokens, bundled fonts and lucide icons. No new packages or remote assets. Preserve keyboard access, visible focus and 44px mobile targets.
- Run `pnpm exec vp check` and focused affected tests. Full workspace suite is run by the lead after integration. Read SPEC sections 3.2, 5, 6 and 11, docs/design.md and docs/decisions.md.
- Tests import from vite-plus/test; inject dependencies rather than mocking modules. Preserve all behavior and meaningful assertions; update interaction tests only when the intentional UI interaction changes.
- Report changed files, checks and remaining issues. Do not include real data.

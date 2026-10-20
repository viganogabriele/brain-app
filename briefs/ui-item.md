# Slice: item detail visual correction

## Goal

The current item detail reads as a bare markdown dump beside a permanent form. Build a polished reading page with a quiet property inspector and editing only on activation. User screenshots show defects, not the desired design; original canvas inaccessible. Keep SPEC tokens and generic behavior.

## Owned files

web/src/components/item/item-page.tsx, property-value.tsx; web/src/components/edit/property-field.tsx and (only if required) value-editors.tsx; web/src/components/markdown/markdown.tsx. Related tests under web/test/item and web/test/edit/edit.test.tsx may change to activate the editor, but every existing behavior assertion must remain. Do not change collection/fields/shell/chat/today/global CSS/UI primitives.

## Concrete design and behavior

- Responsive detail page: reading column left, a well-proportioned inspector right on wide screens; mobile header/properties/body/links/history in order. Avoid CSS grid row spans that make inspector sections stretch or create arbitrary holes. A single aside containing Properties/Linked/History is acceptable. Keep accessible section names.
- Header: collection identity, larger readable title, restrained summary, compact actions. Bound readable body line length; clear heading/list/paragraph hierarchy, text14-15px with comfortable line-height, enough section space. Long links/code never cause page overflow.
- Properties should show typed values by default, with a clear hover/focus edit affordance for each writable field (accessible name Edit <field>). Explicit activation mounts the existing ValueEditor, focuses it and allows existing save-on-blur/Enter, Escape cancellation and discrete control saves. No permanent empty Add inputs for every list until editing. Preserve readonly/nested behavior.
- Preserve content-hash pinning for the entire draft, including external updates; save exactly once through useSetField. Do not introduce blur/cancel races or optimistic data replacement. Keep pending/409/422 feedback. On successful save show confirmed index values, not speculative text.
- Linked items grouped by collection: compact title/direction, summaries subordinate. History is a quiet timeline with source badge, date and Undo, bounded/wrapped file paths/subjects.
- Keep source editor, copy-context privacy and ask/graph actions fully working. Add only tests needed for intentional activation/cancel behavior; preserve stale draft regression coverage.

## Rules

- **Git attribution:** only the configured owner identity; never AI authors, coauthors or attribution trailers.
- **No vault-specific code:** collection names, field names, values and labels come from inference/schema; no owner-vault vocabulary.
- **No real data in this repository:** use the synthetic example vault and invented fixtures only. Do not open the owner's vault or copy screenshot text.
- No commits, pushes, branches, dependency changes, backend/shared changes, suppressions, skipped tests or lowered thresholds. The lead reviews, commits and integrates.
- Use existing design tokens, bundled fonts and lucide icons. No new packages or remote assets. Preserve keyboard access, visible focus and 44px mobile targets.
- Run `pnpm exec vp check` and focused affected tests. Full workspace suite is run by the lead after integration. Read SPEC sections 3.2, 5, 6 and 11, docs/design.md and docs/decisions.md.
- Tests import from vite-plus/test; inject dependencies rather than mocking modules. Preserve all behavior and meaningful assertions; update interaction tests only when the intentional UI interaction changes.
- Report changed files, checks and remaining issues. Do not include real data.

# Slice: shell, Today and chat visual correction

## Goal

The user rejected the UI. Their screenshots show the current UI; original canvas inaccessible, so do not claim a faithful reproduction. Establish consistent dark application chrome and hierarchy using the SPEC's exact palette and bundled Inter/Mono.

## Owned files

web/src/components/shell/**, web/src/components/today/today-view.tsx, web/src/components/chat/**, web/src/index.css. Related tests under web/test/shell, web/test/chat and web/test/views/today.test.tsx may be updated if necessary. Do not change collection/item/edit/fields/markdown components, global UI primitives, lib/chat-dock behavior, backend or shared.

## Concrete design

- Desktop shell: calm 52-56px header, approx208px sidebar, proper sidebar section captions and spacing, compact 40px desktop nav rows (52px phone Browse), restrained lime active state and collection colors, quiet count badges. Do not add fake accounts/statistics or generic dashboard decoration. Logo is the existing diamond/brain, no image assets.
- Search launcher should look intentional with a small icon and keycap. Sync state remains truthful. Private switch and chat toggle preserve functionality and focus.
- Preserve tablet default collapsed chat (already determined in ChatDockProvider at1024px); do not claim it's broken based on a desktop resize after opening. Preserve resizable/collapsible/expandable pane and shortcuts.
- Main app typography should have consistent compact UI scale; avoid globally shrinking controls below mobile44px. Use existing tokens; do not change token hex colors, introduce gradients or arbitrary new palette.
- Today: clearer page header with actual date, intentional responsive layout with a primary agenda and a quieter side column for stale items/health; recent changes spans sensibly and does not dump every file of a large commit. Use a details disclosure for long commit file lists, preserving full access. No fabricated trend charts or counts. Calendar remains functional below; every section uses actual data.
- Chat: polished empty state, distinct but quiet message treatment, clear tool traces/change cards, one coherent composer surface with context chips/model/mic/send grouped naturally. Preserve thread/session/mutation behavior, accessible names and status logic; do not rewrite provider logic.
- Keep other page chrome consistent with these choices; focus is functionality and hierarchy, not extra decoration.

## Rules

- **Git attribution:** only the configured owner identity; never AI authors, coauthors or attribution trailers.
- **No vault-specific code:** collection names, field names, values and labels come from inference/schema; no owner-vault vocabulary.
- **No real data in this repository:** use the synthetic example vault and invented fixtures only. Do not open the owner's vault or copy screenshot text.
- No commits, pushes, branches, dependency changes, backend/shared changes, suppressions, skipped tests or lowered thresholds. The lead reviews, commits and integrates.
- Use existing design tokens, bundled fonts and lucide icons. No new packages or remote assets. Preserve keyboard access, visible focus and 44px mobile targets.
- Run `pnpm exec vp check` and focused affected tests. Full workspace suite is run by the lead after integration. Read SPEC sections 3.2, 5, 6 and 11, docs/design.md and docs/decisions.md.
- Tests import from vite-plus/test; inject dependencies rather than mocking modules. Preserve all behavior and meaningful assertions; update interaction tests only when the intentional UI interaction changes.
- Report changed files, checks and remaining issues. Do not include real data.

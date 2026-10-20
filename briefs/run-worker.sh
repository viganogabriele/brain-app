#!/usr/bin/env bash
# Launch one Codex worker on a slice: ./briefs/run-worker.sh <slice> <low|medium|high>
# Creates ../brain-app-wt/<slice> on branch wip/<slice> from main, installs deps offline, runs the brief.
set -euo pipefail
slice=$1
effort=${2:-medium}
root=$(git rev-parse --show-toplevel)
wt="$root/../brain-app-wt/$slice"
if [ ! -d "$wt" ]; then
  git -C "$root" worktree add "$wt" -b "wip/$slice" main
fi
(cd "$wt" && pnpm install --offline --frozen-lockfile >/dev/null)
codex exec -m gpt-6.1-sol -c model_reasoning_effort="$effort" \
  -C "$wt" -s workspace-write --json \
  -o "$wt.last.md" - < "$root/briefs/$slice.md" > "$wt.jsonl" 2> "$wt.stderr"

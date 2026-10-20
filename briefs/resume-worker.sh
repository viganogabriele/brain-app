#!/usr/bin/env bash
# Resume a Codex worker with review comments: ./briefs/resume-worker.sh <slice> <effort> <message-file|->
# Uses the session id recorded in ../brain-app-wt/<slice>.jsonl. Model and sandbox must be passed again:
# `codex exec resume` otherwise falls back to the user's config defaults.
set -euo pipefail
slice=$1
effort=$2
root=$(git rev-parse --show-toplevel)
wt="$root/../brain-app-wt/$slice"
session=$(head -1 "$wt.jsonl" | sed -E 's/.*"thread_id":"([^"]+)".*/\1/')
n=$(find "$(dirname "$wt")" -maxdepth 1 -name "$(basename "$wt").resume*.jsonl" | wc -l)
cd "$wt"
codex exec resume "$session" -m gpt-6.1-sol -c model_reasoning_effort="$effort" \
  -c sandbox_mode='"workspace-write"' --json -o "$wt.last.md" - < "${3:-/dev/stdin}" \
  > "$wt.resume$((n + 1)).jsonl" 2> "$wt.resume$((n + 1)).stderr"

#!/usr/bin/env bash
# Runs the cost check on a plan file, writes it to the Job Summary, and posts or updates the one pull-request comment. Fails open: any problem is a warning, never a red job.
# Needs finops on PATH (install.sh), FINOPS_PLATFORM (the 360ace FinOps address) and FINOPS_PLAN (the file). FINOPS_COMMENT_TOKEN (the job's GITHUB_TOKEN) goes to comment.mjs alone: finops never sees it.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp "${RUNNER_TEMP:-/tmp}/finops-comment.XXXXXX")"
minutes="$(mktemp "${RUNNER_TEMP:-/tmp}/finops-minutes.XXXXXX")"
trap 'rm -f "$out" "$minutes"' EXIT
# pull_request_target runs with a write token and the base repository's secrets: never price or comment from there.
if [ "${GITHUB_EVENT_NAME:-}" = "pull_request_target" ]; then echo "::warning::The cost check does not run on pull_request_target events. Use the pull_request event. Nothing was checked."; exit 0; fi
token="${FINOPS_COMMENT_TOKEN:-}"
unset GITHUB_TOKEN FINOPS_COMMENT_TOKEN
if [ ! -f "${FINOPS_PLAN:-}" ]; then echo "::warning::No plan file at '${FINOPS_PLAN:-}': run terraform show -json first. Nothing was checked."; exit 0; fi
if ! command -v finops >/dev/null 2>&1; then echo "::warning::finops is not installed (see the install step). Nothing was checked."; exit 0; fi
# Build minutes (optional, off by default): node reads the run's jobs with the token and leaves five numbers in a file; finops gets those numbers and no token.
unset FINOPS_BUILD_MINUTES
if [ "${FINOPS_BUILD_MINUTES_ON:-}" = "true" ] && command -v node >/dev/null 2>&1; then
  GITHUB_TOKEN="$token" node "$here/minutes.mjs" "$minutes" || true
  [ -s "$minutes" ] && export FINOPS_BUILD_MINUTES="$(cat "$minutes")"
fi
# The first run of a new repository sends its one-time code (FINOPS_PAIR_CODE); every later run needs none.
if ! finops --platform "$FINOPS_PLATFORM" cost-check "$FINOPS_PLAN" --ci github > "$out"; then echo "::warning::The cost check could not read the plan. Nothing was posted."; exit 0; fi
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && cat "$out" >> "$GITHUB_STEP_SUMMARY"
if command -v node >/dev/null 2>&1; then GITHUB_TOKEN="$token" node "$here/comment.mjs" "$out" || true; else echo "::notice::Node is not on this runner: the cost check is in the Job Summary only."; fi
exit 0

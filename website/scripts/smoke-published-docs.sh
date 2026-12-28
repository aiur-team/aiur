#!/usr/bin/env bash
# Post-deploy smoke check for the published docs site (https://aiur.team/docs/).
#
# Production deploys are manual. Dispatch the website workflow with deployed_sha
# after publishing; it builds that exact commit and compares the
# freshly built pages (dist/docs) against the live site. It fails when the
# published site does not return 200 or when its content lags the merged
# commit — the silent-stale failure mode from #1921, where a broken deploy hook
# kept serving an old build for days with no signal.
#
# Check the deployed website revision and all VitePress page hashes using
# the Documentation Site component pinned to this build.
#
# Usage:
#   smoke-published-docs.sh [built-page] [live-url]
#
# Environment:
#   SMOKE_POLL_TIMEOUT_SECONDS  how long to wait for the deploy to catch up
#                               (default 900)
#   SMOKE_POLL_INTERVAL_SECONDS how long between polls (default 20)

set -euo pipefail

BUILT_PAGE="${1:-dist/docs/guide/stream-deck.html}"
LIVE_URL="${2:-https://aiur.team/docs/guide/stream-deck.html}"
POLL_TIMEOUT_SECONDS="${SMOKE_POLL_TIMEOUT_SECONDS:-900}"
POLL_INTERVAL_SECONDS="${SMOKE_POLL_INTERVAL_SECONDS:-20}"

if [[ ! -f "$BUILT_PAGE" ]]; then
  echo "error: built page not found at $BUILT_PAGE (was the docs build run?)" >&2
  exit 1
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
[[ "$BUILT_PAGE" = /* ]] || BUILT_PAGE="$PWD/$BUILT_PAGE"
case "$LIVE_URL" in
  https://aiur.team/docs/*) ;;
  *) echo 'error: the production check requires https://aiur.team/docs/' >&2; exit 1 ;;
esac

check_publication() (
  cd "$script_dir/.."
  node --import tsx scripts/check-publication.mts "$BUILT_PAGE" "$@"
)

check_publication
tmp="$(mktemp)"
[[ "$tmp" = /* ]] || tmp="$PWD/$tmp"
trap 'rm -f "$tmp"' EXIT

deadline=$(( $(date +%s) + POLL_TIMEOUT_SECONDS ))
attempt=0
while :; do
  attempt=$((attempt + 1))
  : > "$tmp"
  if ! code="$(curl -sS -o "$tmp" -w '%{http_code}' --max-time 30 "$LIVE_URL")"; then
    code="000"
  fi
  if [[ "$code" == "200" ]]; then
    result="$(check_publication "$tmp" "$LIVE_URL")"
    case "$result" in
      verified)
        echo "OK: $LIVE_URL serves the deployed revision (HTTP 200, content hash map matches)"
        exit 0 ;;
      stale) echo "attempt $attempt: $LIVE_URL serves another revision or page set" ;;
      *) echo "attempt $attempt: $LIVE_URL has incomplete publication evidence" ;;
    esac
  else
    echo "attempt $attempt: $LIVE_URL returned HTTP $code (expected 200)"
  fi
  if [[ "$(date +%s)" -ge "$deadline" ]]; then
    echo "error: published docs site is stale or unreachable" >&2
    echo "  url: $LIVE_URL" >&2
    echo "  last http status: $code" >&2
    echo "  no verified response within ${POLL_TIMEOUT_SECONDS}s" >&2
    exit 1
  fi
  sleep "$POLL_INTERVAL_SECONDS"
done

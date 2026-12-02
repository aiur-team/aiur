#!/usr/bin/env bash
set -euo pipefail

publish_one() {
  local package="$1" dir="$2" should_publish="$3"
  local tarball
  tarball=$(find "$GITHUB_WORKSPACE/artifacts/$dir" -maxdepth 1 -name '*.tgz' -print -quit)
  test -n "$tarball" || { echo "missing packed $package tarball" >&2; exit 1; }

  if [[ "${PUBLISH:-false}" == true ]]; then
    if [[ "$should_publish" == true ]]; then
      npm publish "$tarball" --tag "$DIST_TAG" --access public
    else
      echo "$package was not newly eligible for this release; skipping"
    fi
  else
    if [[ "${ASSERT_OIDC:-false}" == true ]]; then
      output=$(npm publish "$tarball" --dry-run --tag "$DIST_TAG" --access public --loglevel verbose 2>&1) || {
        printf '%s\n' "$output" >&2
        return 1
      }
      printf '%s\n' "$output"
      if grep -q "Failed token exchange request" <<<"$output"; then
        echo "OIDC token exchange FAILED for $package" >&2
        return 1
      fi
      if ! grep -qiE 'oidc|trusted publish' <<<"$output"; then
        echo "No OIDC exchange was attempted for $package; this preflight proved nothing." >&2
        return 1
      fi
    else
      npm publish "$tarball" --dry-run --tag "$DIST_TAG" --access public
    fi
  fi
}

publish_one '@aiur/contracts' contracts "${PUBLISH_CONTRACTS:-false}"
publish_one '@aiur/conversation' conversation "${PUBLISH_CONVERSATION:-false}"

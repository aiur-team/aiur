#!/usr/bin/env bash
set -euo pipefail

publish_one() {
  local package="$1" dir="$2" should_publish="$3"
  local tarball

  if [[ "$should_publish" != true ]]; then
    echo "$package was not newly eligible for this release; skipping"
    return 0
  fi

  tarball=$(find "$GITHUB_WORKSPACE/artifacts/$dir" -maxdepth 1 -name '*.tgz' -print -quit)
  test -n "$tarball" || { echo "missing packed $package tarball" >&2; exit 1; }

  if [[ "${PUBLISH:-false}" == true ]]; then
    npm publish "$tarball" --tag "$DIST_TAG" --access public
  else
    npm publish "$tarball" --dry-run --tag "$DIST_TAG" --access public
  fi
}

publish_one '@aiur/contracts' contracts "${PUBLISH_CONTRACTS:-false}"
publish_one '@aiur/conversation' conversation "${PUBLISH_CONVERSATION:-false}"

#!/usr/bin/env bash
set -euo pipefail

cooldown_seconds=$((24 * 60 * 60))
now=$(date -u +%s)

latest_publish_epoch() {
  local package_name="$1"
  local package_times

  if ! package_times=$(npm view "$package_name" time --json 2>&1); then
    if [[ "$package_times" == *E404* ]]; then
      echo 0
      return
    fi
    echo "$package_times" >&2
    return 1
  fi

  node -e '
    const times = JSON.parse(process.argv[1]);
    const published = Object.entries(times)
      .filter(([key, value]) => key !== "created" && key !== "modified" && typeof value === "string")
      .map(([, value]) => Date.parse(value))
      .filter(Number.isFinite);
    console.log(published.length ? Math.floor(Math.max(...published) / 1000) : 0);
  ' "$package_times"
}

latest_published_head() {
  local package_name="$1" head

  if ! head=$(npm view "$package_name@latest" gitHead 2>&1); then
    if [[ "$head" == *E404* ]]; then
      echo "__UNPUBLISHED__"
      return
    fi
    echo "$head" >&2
    return 1
  fi
  printf '%s' "$head"
}

package_changed_since_publish() {
  local package_name="$1" package_dir="$2" published_head="$3"

  # A package with no published latest version is eligible for its first publish.
  [[ "$published_head" == "__UNPUBLISHED__" ]] && return 0
  if [[ -z "$published_head" || "$published_head" == "null" ]]; then
    echo "Cannot verify the published gitHead for $package_name" >&2
    return 2
  fi

  if ! git rev-parse --verify "$published_head^{commit}" >/dev/null 2>&1; then
    echo "Cannot verify published gitHead $published_head for $package_name" >&2
    return 2
  fi

  if git diff --quiet "$published_head" -- "$package_dir"; then
    return 1
  else
    local status=$?
    if (( status == 1 )); then
      return 0
    fi
    echo "Could not compare $package_dir with published gitHead $published_head" >&2
    return 2
  fi
}

check_package() {
  local key="$1" name="$2" version="$3" package_dir="$4"
  local lookup last_publish published_head changed eligible reason

  if lookup=$(npm view "$name@$version" version 2>&1); then
    eligible=false
    reason="$name@$version is already published"
  elif [[ "$lookup" == *E404* ]]; then
    published_head=$(latest_published_head "$name")
    changed=false
    if package_changed_since_publish "$name" "$package_dir" "$published_head"; then
      changed=true
    else
      local compare_status=$?
      if (( compare_status == 2 )); then
        return 1
      fi
    fi

    if [[ "$changed" != true ]]; then
      eligible=false
      reason="$name package directory has no changes since its published gitHead"
      echo "$key=$eligible" >> "$GITHUB_OUTPUT"
      echo "- **$name@$version:** $reason." >> "$GITHUB_STEP_SUMMARY"
      echo "$reason"
      return 0
    fi

    last_publish=$(latest_publish_epoch "$name")
    if (( last_publish > 0 && now - last_publish < cooldown_seconds )); then
      eligible=false
      reason="$name has a published version within the last 24 hours"
    else
      eligible=true
      reason="$name@$version has package changes since its published gitHead and is outside the 24-hour cooldown"
    fi
  else
    echo "$lookup" >&2
    return 1
  fi

  echo "$key=$eligible" >> "$GITHUB_OUTPUT"
  echo "- **$name@$version:** $reason." >> "$GITHUB_STEP_SUMMARY"
  echo "$reason"
}

contracts_version=$(node -p "require('./packages/aiur-contracts/package.json').version")
conversation_version=$(node -p "require('./packages/aiur-conversation/package.json').version")

check_package contracts '@aiur/contracts' "$contracts_version" packages/aiur-contracts
check_package conversation '@aiur/conversation' "$conversation_version" packages/aiur-conversation

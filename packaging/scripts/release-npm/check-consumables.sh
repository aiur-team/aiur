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

check_package() {
  local key="$1" name="$2" version="$3" lookup last_publish eligible reason

  if lookup=$(npm view "$name@$version" version 2>&1); then
    eligible=false
    reason="$name@$version is already published"
  elif [[ "$lookup" == *E404* ]]; then
    last_publish=$(latest_publish_epoch "$name")
    if (( last_publish > 0 && now - last_publish < cooldown_seconds )); then
      eligible=false
      reason="$name has a published version within the last 24 hours"
    else
      eligible=true
      reason="$name@$version is unpublished and outside the 24-hour cooldown"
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

check_package contracts '@aiur/contracts' "$contracts_version"
check_package conversation '@aiur/conversation' "$conversation_version"

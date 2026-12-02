#!/usr/bin/env bash
set -euo pipefail

if [[ "${CHANNEL:-}" == nightly ]]; then
  echo "Independent TypeScript packages keep their stable versions on nightly runs."
  echo 'contracts=false' >> "$GITHUB_OUTPUT"
  echo 'conversation=false' >> "$GITHUB_OUTPUT"
  exit 0
fi

for package in contracts conversation; do
  case "$package" in
    contracts)
      name='@aiur/contracts'
      version=$(node -p "require('./packages/aiur-contracts/package.json').version")
      ;;
    conversation)
      name='@aiur/conversation'
      version=$(node -p "require('./packages/aiur-conversation/package.json').version")
      ;;
  esac

  if lookup=$(npm view "$name@$version" version 2>&1); then
    echo "$name@$version is already published; skipping this release"
    echo "$package=false" >> "$GITHUB_OUTPUT"
  elif [[ "$lookup" == *E404* ]]; then
    echo "$package=true" >> "$GITHUB_OUTPUT"
  else
    echo "$lookup" >&2
    exit 1
  fi
done

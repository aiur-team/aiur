#!/usr/bin/env bash
set -euo pipefail

# Build from the selected commit's three Mix projects, outside the source tree.
workspace="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
toolchain="$(mise where elixir)/bin:$(mise where erlang)/bin"
consumer="$(mktemp -d "${TMPDIR:-/tmp}/aiur-run-consumer.XXXXXX")"
trap 'rm -rf -- "$consumer"' EXIT

git -C "$workspace" archive "${1:-HEAD}" \
  packages/elixir/agent_runner packages/elixir/orchestration packages/elixir/run_consumer |
  tar -x -C "$consumer"
cd "$consumer/packages/elixir/run_consumer"
export PATH="$toolchain:$PATH"
mix deps.get
mix compile --warnings-as-errors
mix format --check-formatted
mix test --warnings-as-errors --max-cases 4

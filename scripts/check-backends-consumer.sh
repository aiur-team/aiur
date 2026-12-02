#!/usr/bin/env bash
# Build outside the checkout so the host's source, configuration and build products are absent.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
toolchain="$(mise where elixir)/bin:$(mise where erlang)/bin"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/aiur-backends.XXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT

tar -C "$repo_root/packages/elixir" --exclude=_build --exclude=deps --exclude=tmp -cf - backends |
  tar -C "$scratch" -xf -

export PATH="$toolchain:$PATH"
unset MIX_BUILD_PATH MIX_DEPS_PATH MIX_LOCKFILE MIX_EXS
cd "$scratch/backends"
mix format --check-formatted
cd examples/local_host
bash "$repo_root/scripts/retry-mix-deps-get.sh" mix deps.get --check-locked
mix format --check-formatted
mix compile --warnings-as-errors
mix test --max-cases 4 --warnings-as-errors

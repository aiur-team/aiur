#!/usr/bin/env bash
# Ensure the reusable package has no compile-time dependency on its host.
set -euo pipefail
pkg="${1:-packages/elixir/agent_sandbox}"

if rg -n '\bAiur\.' "$pkg/lib"; then
  echo "agent_sandbox: lib/ references Aiur.*" >&2
  exit 1
fi
if rg -n '\bPhoenix\b' "$pkg/lib"; then
  echo "agent_sandbox: lib/ references Phoenix" >&2
  exit 1
fi
if rg -n 'aiur|phoenix' "$pkg/mix.exs"; then
  echo "agent_sandbox: mix.exs mentions a host application" >&2
  exit 1
fi

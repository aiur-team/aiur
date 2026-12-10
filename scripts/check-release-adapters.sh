#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
release_dir="${1:-$repo_root/src/_build/prod/rel/aiur}"

# The generated OTP launcher evaluates against the release without starting Aiur.
exec "$release_dir/bin/aiur" eval '
  backends = Aiur.CodingAgent.backends()
  if map_size(backends) == 0, do: raise("release adapter registry is empty")

  for {backend, entry} <- backends do
    adapter = entry.adapter

    case Code.ensure_loaded(adapter) do
      {:module, ^adapter} -> :ok
      {:error, reason} -> raise("release adapter #{backend} (#{inspect(adapter)}) failed to load: #{inspect(reason)}")
    end
  end

  IO.puts("true")
'

#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
package_root="$(cd -- "$script_dir/.." && pwd)"
repo_root="$(cd -- "$package_root/../.." && pwd)"
host_root="$repo_root/packages/elixir/voice_converse/examples/local_host"
integration_test="$script_dir/local_host_client_test.exs"

npm --prefix "$package_root" run build
cd "$host_root"
mise exec -- mix deps.get
mise exec -- mix test --max-cases 4 "$integration_test"

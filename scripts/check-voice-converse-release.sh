#!/usr/bin/env bash
set -euo pipefail

mix_file="${VOICE_CONVERSE_MIX_FILE:-packages/elixir/voice_converse/mix.exs}"
expected_tag="voice_converse-v$(awk -F '"' '/version:/{print $2; exit}' "$mix_file")"
actual_tag="${1:-${GITHUB_REF_NAME:-}}"
if [[ "$actual_tag" != "$expected_tag" ]]; then
  echo "voice_converse release tag mismatch: expected $expected_tag, got ${actual_tag:-<empty>}" >&2
  exit 1
fi

echo "voice_converse release tag matches package version: $expected_tag"

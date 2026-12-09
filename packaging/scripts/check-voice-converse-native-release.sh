#!/usr/bin/env bash
# Prove an assembled or installed aiur release runs the packaged VoiceConverse native executable
# with no Rust toolchain on PATH. Usage: check-voice-converse-native-release.sh <release_dir>
set -euo pipefail

release="$(cd "${1:?usage: $0 <release_dir>}" && pwd)"
runtime_bin="$(mktemp -d "${TMPDIR:-/tmp}/vc-native-path.XXXXXX")"
trap 'rm -rf "$runtime_bin"' EXIT

# PATH holds only the shell tools the release launcher uses, so no rustc or cargo can be found.
for tool in sh bash env dirname basename readlink cut tr sed grep awk uname cat; do
  found="$(command -v "$tool" || true)"
  if [ -n "$found" ]; then ln -s "$found" "$runtime_bin/$tool"; fi
done

out="$(env -i HOME="$HOME" LANG=C.UTF-8 PATH="$runtime_bin" "$release/bin/aiur" eval '
  if System.find_executable("rustc") || System.find_executable("cargo"), do: raise("Rust is on PATH")
  {:ok, "pong\n"} = VoiceConverse.Native.run(["ping"])
  IO.puts(VoiceConverse.Native.executable())
')"

case "$out" in
  "$release"/lib/voice_converse-*/priv/voice-converse-native) echo "voice-converse-native ok: $out" ;;
  *) echo "check-voice-converse-native-release: unexpected result: $out" >&2; exit 1 ;;
esac

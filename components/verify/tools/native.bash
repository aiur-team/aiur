#!/usr/bin/env bash
# Run one trusted, standalone fixture. Use the project's isolated job for untrusted work.
set -euo pipefail
umask 077

usage() {
  printf '%s\n' 'Expected bash FILE [ARG ...] or rust FILE HARNESS' >&2
  exit 64
}

(( $# >= 2 )) || usage
language=$1
file=$2
shift 2
[[ "$file" == /* ]] || file=$PWD/$file
[[ -f "$file" && -r "$file" ]] || exit 66
case "$language" in
  bash) bash --noprofile --norc -n -- "$file" ;;
  rust)
    (( $# == 1 )) && [[ "$1" =~ ^[a-zA-Z_][a-zA-Z_0-9]*(::[a-zA-Z_][a-zA-Z_0-9]*)*$ ]] || usage
    tool=${KANI:-kani}
    command -v -- "$tool" >/dev/null || { printf '%s\n' 'Kani unavailable' >&2; exit 127; }
    ;;
  *) usage ;;
esac

scratch=$(mktemp -d "${TMPDIR:-/tmp}/aiur-check.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
(
  cd -- "$scratch"
  if [[ "$language" == bash ]]; then
    env -i HOME="$PWD" PATH="$PATH" TMPDIR="$PWD" bash --noprofile --norc -- "$file" "$@"
  else
    # Keep generated files away from source. Use absolute includes for the real code.
    cp -- "$file" check.rs
    "$tool" --harness "$1" --exact check.rs
  fi
)

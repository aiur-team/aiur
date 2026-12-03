#!/usr/bin/env bash
# Pass the path to the installed launcher from the packed npm artifact.
set -euo pipefail

launcher="${1:?pass the path to the installed aiur}"
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/aiur-skills-smoke.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
export HOME="$scratch/home"
mkdir "$HOME"
cd "$scratch"

unset AIUR_RELEASE_DIR
"$launcher" skills install
"$launcher" skills install
for skill in "$repo"/.claude/skills/aiur-*/SKILL.md; do
  name="$(basename "$(dirname "$skill")")"
  for harness in .claude .codex .agents; do
    cmp "$skill" "$HOME/$harness/skills/$name/SKILL.md"
  done
done
cmp "$repo/.claude/skills/aiur-run/references/run-contract.md" \
  "$HOME/.agents/skills/aiur-run/references/run-contract.md"

existing="$HOME/.claude/skills/aiur-run"
rm "$existing"
mkdir "$existing"
printf 'User skill\n' > "$existing/SKILL.md"
if "$launcher" skills install > "$scratch/output" 2>&1; then
  echo "Expected the installer to report the existing skill" >&2
  exit 1
fi
printf 'User skill\n' | cmp - "$existing/SKILL.md"
grep -F "existing skill at $existing was preserved" "$scratch/output"

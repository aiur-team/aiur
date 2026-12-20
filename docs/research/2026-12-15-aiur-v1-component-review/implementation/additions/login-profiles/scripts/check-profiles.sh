#!/usr/bin/env bash
# Research fixture. Never run a provider, inspect user profiles or load a shell rc.
set -euo pipefail
umask 077
fixture=$(mktemp -d /tmp/aiur-logins.XXXXXXXX)
trap 'rm -rf -- "$fixture"' EXIT
export HOME="$fixture"
mkdir -p "$HOME/work profile" "$HOME/.claude"
ln -s "$HOME/work profile" "$HOME/other-alias"

# Stand in for a terminal server that has retained a now-unwanted named login.
export CLAUDE_CONFIG_DIR="$HOME/stale"
probe='if [[ -v CLAUDE_CONFIG_DIR ]]; then printf "set=%s" "$CLAUDE_CONFIG_DIR"; else printf "absent"; fi'
observed=$(env -u CLAUDE_CONFIG_DIR bash --noprofile --norc -c "$probe")
[[ $observed == absent ]]
[[ $(CLAUDE_CONFIG_DIR= bash --noprofile --norc -c "$probe") == 'set=' ]]
named="$HOME/work profile"
[[ $(CLAUDE_CONFIG_DIR="$named" bash --noprofile --norc -c "$probe") == "set=$named" ]]
[[ $CLAUDE_CONFIG_DIR == "$HOME/stale" ]]
printf '%s\n' 'Default is unset, a named child keeps its exact path, the parent is unchanged.'

# Two labels can point to the same directory. A string comparison misses this.
[[ "$named" != "$HOME/other-alias" && "$named" -ef "$HOME/other-alias" ]]
[[ ! "$named" -ef "$HOME/.claude" ]]
printf '%s\n' 'Distinct path spellings can identify one directory. Verify accounts separately.'

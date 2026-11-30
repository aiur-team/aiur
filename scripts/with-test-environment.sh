#!/usr/bin/env bash
# Run Mix fixtures with a fresh home and temp tree before the BEAM caches either.
set -euo pipefail

# Activate the toolchain while mise can still see the caller's installations.
# The build-gate entrypoint may precede the actual shim on PATH.
if [[ "${1:-}" == --mise-resolved ]]; then
  shift
elif [[ $# -gt 0 && "${1##*/}" == mix ]]; then
  mix_path="$1"
  if [[ "$1" == mix ]]; then
    while IFS= read -r candidate; do
      if [[ "$mix_path" == mix && ! "$candidate" -ef "${AIUR_BUILD_GATE_BIN:-}/mix" ]]; then
        mix_path="$candidate"
      fi
    done < <(type -aP mix)
  fi
  if [[ "$mix_path" == */mise/shims/mix || "$mix_path" == "${MISE_DATA_DIR:-}/shims/mix" || "$mix_path" -ef "$(type -P mise)" ]]; then
    shift
    exec mise exec -- bash "$0" --mise-resolved mix "$@"
  fi
fi

# Each invocation owns its tree, even if it shares a PID with a command in
# another namespace. Keep it on the filesystem chosen by the caller.
scratch="$(mktemp -d "${TMPDIR:-/tmp}/aiur-validation.XXXXXX")"
# Coverage can leave read-only build-gate snapshots inside this owned tree.
trap 'chmod -R u+w "$scratch" || true; rm -rf -- "$scratch"' EXIT
scratch="$(cd "$scratch" && pwd -P)"
mkdir -p "$scratch"/{home,tmp,bin}

# Only test commands get native Git. Leave the workspace guard on the caller's
# PATH and keep the agent workspace marker for the destructive reset guards.
case "$(command -v git)" in
  */.aiur-runtime/bin/git)
    ln -s "${AIUR_REAL_GIT:?missing native Git for fixtures}" "$scratch/bin/git"
    export PATH="$scratch/bin:$PATH"
    ;;
esac

unset AIUR_AGENT_IR_SANDBOX AIUR_INSTANCE_KEY AIUR_REPO_ROOT AIUR_PROJECT_ROOT AIUR_PROJECT_ROOT_SOURCE \
  AIUR_ARGV_FILE AIUR_BIN AIUR_RELEASE_DIR AIUR_NODE AIUR_OPERATOR_PID \
  AIUR_BG_STATE_DIR AIUR_COOKIE_FILE AIUR_SESSION_PREFIX AIUR_PROFILES_FILE \
  AIUR_RELEASE_NODE AIUR_DEFAULT_DASHBOARD_HOST AIUR_AGENT_BIN AIUR_AGENT_QUOTA_STATE_PATH \
  AIUR_AGENT_TMPFILE AIUR_ALERT_LEDGER_PATH_FILE AIUR_REPO_STATE_PATH AIUR_SESSION_TMPFILE \
  AIUR_WORKSPACE_ROOT_FILE AIUR_TMUX_CONF AIUR_TMUX_SESSION AIUR_TMUX_SOCKET \
  AIUR_CONTROL_RELEASE_RETRYABLE AIUR_CONTROL_RELEASE_RETRY_SIGNAL
# Fixture guards install their own repo, labels, credentials and budget context.
for name in "${!AIUR_GITHUB_@}"; do unset "$name"; done
unset GH_TOKEN GITHUB_TOKEN

export HOME="$scratch/home" XDG_CONFIG_HOME="$scratch/config"
export TMPDIR="$scratch/tmp" TMP="$scratch/tmp" TEMP="$scratch/tmp"
"$@"

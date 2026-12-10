#!/usr/bin/env bash
# shellcheck shell=bash
#
# The rebuild lock that serializes concurrent aiurdev builds. Sourced by
# scripts/aiurdev; functions share that shim's variables (build_lock_dir,
# build_lock_stale_seconds).

# Tracks whether THIS process acquired the lock, so the crash-net trap can only
# ever remove a lock it actually owns. `release_build_lock` also re-verifies the
# recorded owner before removing, so a stale-reclaim takeover by another
# invocation (whose owner PID may look live in PID-isolated shells) is never
# deleted out from under it.
build_lock_held=0

build_lock_reclaim_held=0

build_lock_path_is_stale() {
  local now modified

  now="$(date +%s)"
  modified="$(stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null || printf '%s' "$now")"
  [ "$((now - modified))" -ge "$build_lock_stale_seconds" ]
}

ownerless_lock_is_stale() {
  build_lock_path_is_stale "$build_lock_dir"
}

# Two waiters can both see the same dead owner. Without a guard the slower one
# deletes the lock the faster one has just taken, and both build at once. Only
# the waiter that holds the reclaim guard removes the lock, and only while the
# owner file still names the dead pid. The lock is renamed to a unique tombstone
# first, so it leaves its path in one atomic step. Returns 1 while another
# waiter holds the guard, so the caller sleeps instead of spinning.
#
# The guard records its holder's pid. A guard is cleared only when that holder
# is dead, never by age: a live holder that stalls must keep it, or a second
# reclaimer could clear the lock and the stalled one would then move a newer
# live lock into its tombstone. Age applies only to a guard with no pid yet.
reclaim_dead_build_lock() {
  local dead_pid="$1" guard="${build_lock_dir}.reclaim" tombstone="${build_lock_dir}.dead.$$" holder

  if ! mkdir "$guard" 2>/dev/null; then
    holder="$(cat "$guard/pid" 2>/dev/null || true)"
    if [ -n "$holder" ]; then
      # ponytail: two waiters clearing the same dead holder's guard at once is
      # not guarded; it needs a holder to die inside this short section.
      kill -0 "$holder" 2>/dev/null || release_reclaim_guard
    elif build_lock_path_is_stale "$guard"; then
      rmdir "$guard" 2>/dev/null || true
    fi
    return 1
  fi
  build_lock_reclaim_held=1
  printf '%s\n' "$$" >"$guard/pid"
  if [ "$(awk '{print $1}' "$build_lock_dir/owner" 2>/dev/null || true)" = "$dead_pid" ] &&
    mv "$build_lock_dir" "$tombstone" 2>/dev/null; then
    rm -rf "$tombstone"
  fi
  rm -f "$guard/pid"
  build_lock_reclaim_held=0
  rmdir "$guard" 2>/dev/null || true
}

release_reclaim_guard() {
  rm -f "${build_lock_dir}.reclaim/pid"
  rmdir "${build_lock_dir}.reclaim" 2>/dev/null || true
}

exit_on_build_lock_signal() {
  local exit_code="$1"

  release_build_lock
  trap - EXIT
  exit "$exit_code"
}

acquire_build_lock() {
  local owner_pid waited=0 owner_tmp

  build_lock_held=0
  trap 'release_build_lock' EXIT
  trap 'exit_on_build_lock_signal 130' INT
  trap 'exit_on_build_lock_signal 143' TERM
  mkdir -p "$elixir_dir/_build"
  owner_tmp="${build_lock_dir}.owner.$$"
  printf '%s %s\n' "$$" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$owner_tmp"
  while :; do
    if mkdir "$build_lock_dir" 2>/dev/null; then
      build_lock_held=1
      if ln "$owner_tmp" "$build_lock_dir/owner" 2>/dev/null; then
        rm -f "$owner_tmp"
        return 0
      fi
      rmdir "$build_lock_dir" 2>/dev/null || true
    fi

    if [ "$waited" -eq 0 ]; then
      echo "⏳ waiting for aiurdev rebuild lock" >&2
      waited=1
    fi

    if [ -r "$build_lock_dir/owner" ]; then
      owner_pid="$(awk '{print $1}' "$build_lock_dir/owner" 2>/dev/null || true)"
      if [ -n "$owner_pid" ] && ! kill -0 "$owner_pid" 2>/dev/null && reclaim_dead_build_lock "$owner_pid"; then
        continue
      fi
    else
      if ownerless_lock_is_stale; then
        rmdir "$build_lock_dir" 2>/dev/null || true
        continue
      fi
    fi

    sleep 0.2
  done
}

release_build_lock() {
  local owner_pid

  # A waiter interrupted before it took the lock still owns its staged owner file.
  rm -f "${build_lock_dir}.owner.$$"
  if [ "$build_lock_reclaim_held" -eq 1 ]; then
    rm -rf "${build_lock_dir}.dead.$$"
    build_lock_reclaim_held=0
    release_reclaim_guard
  fi
  [ "$build_lock_held" -eq 1 ] || return 0
  owner_pid="$(awk '{print $1}' "$build_lock_dir/owner" 2>/dev/null || true)"
  if [ "$owner_pid" = "$$" ]; then
    rm -rf "$build_lock_dir"
  fi
  build_lock_held=0
}

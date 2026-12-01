# Build privately and install only after the daemon has stopped.
aiur_restart_build_root=""
aiur_restart_candidate=""
aiur_restart_build_lock=""

aiur_restart_cleanup_build() {
  [ -z "$aiur_restart_build_root" ] || rm -rf "$aiur_restart_build_root" || true
  release_aiur_launch_lock "$aiur_restart_build_lock"
}

# A successful build must attest to this candidate, even when the build
# command can run successfully against a different checkout.
verify_restart_build() {
  local receipt="$1" candidate="$2"
  local built_dir built_sha stamped_sha stamp target_dir

  if [ ! -s "$receipt" ]; then
    echo "aiur: the rebuild left no build receipt, so restart cannot confirm which" >&2
    echo "      release it produced" >&2
    return 1
  fi

  built_dir="$(sed -n 's/^release_dir=//p' "$receipt" | head -n 1)"
  built_sha="$(sed -n 's/^source_sha=//p' "$receipt" | head -n 1)"

  # Fail on the missing field rather than on whatever an empty one happens to
  # compare equal to further down.
  if [ -z "$built_dir" ] || [ -z "$built_sha" ]; then
    echo "aiur: the build receipt is malformed; restart cannot confirm what was built" >&2
    return 1
  fi

  # Compare canonical paths: the builder and this engine can reach the same
  # release through different symlinked parents.
  built_dir="$(cd -P "$built_dir" 2>/dev/null && pwd || printf '%s' "$built_dir")"
  target_dir="$(cd -P "$candidate" 2>/dev/null && pwd || printf '%s' "$candidate")"

  if [ "$built_dir" != "$target_dir" ]; then
    echo "aiur: the rebuild targeted a different release than the one about to boot" >&2
    echo "      rebuilt : $built_dir" >&2
    echo "      booting : $target_dir" >&2
    return 1
  fi

  stamp="$target_dir/AIUR_BUILD_STAMP"
  if [ ! -r "$stamp" ]; then
    echo "aiur: the release carries no build stamp, so restart cannot confirm it is" >&2
    echo "      the one just built ($stamp)" >&2
    return 1
  fi

  stamped_sha="$(sed -n 's/^source_sha=//p' "$stamp" | head -n 1)"
  if [ "$stamped_sha" != "$built_sha" ]; then
    echo "aiur: the release on disk was not built from the commit the rebuild reported" >&2
    echo "      rebuild reported : $built_sha" >&2
    echo "      release stamped  : $stamped_sha" >&2
    return 1
  fi

  # Say what was actually established. "verified ... built from unknown" would be
  # a silent-pass guard reporting success over a release it cannot identify, and
  # a dirty tree means the SHA is a floor rather than an identity.
  if [ "$stamped_sha" = "unknown" ]; then
    echo "aiur: release $target_dir matches the rebuild, but its source commit is" >&2
    echo "      unknown (built outside a git work tree) — provenance unverified" >&2
    return 0
  fi

  if [ "$(sed -n 's/^dirty=//p' "$stamp" | head -n 1)" = "yes" ]; then
    echo "aiur: release $target_dir built from $stamped_sha with uncommitted changes" >&2
    return 0
  fi

  echo "aiur: verified release $target_dir built from $stamped_sha" >&2
}

lock_restart_build() {
  local lock holder age
  lock="$(dirname "${AIUR_RELEASE_DIR:?restart build requires AIUR_RELEASE_DIR}")/.aiur-restart-build.lock"
  if ! acquire_aiur_launch_lock "$lock"; then
    holder="$(sed -n '1p' "$lock/owner" 2>/dev/null || true)"
    age="$(aiur_lock_age_seconds "$lock")"
    [[ "$holder" =~ ^[0-9]+$ ]] || holder=unknown
    if [ -n "$age" ]; then age="${age}s"; else age=unknown; fi
    die "cannot lock the restart build (holder PID $holder, lock age $age)"
  fi
  aiur_restart_build_lock="$lock"
}

check_restart_build_space() {
  local parent="$1" release_kib available_kib needed_kib
  # A first build has no installed release from which to estimate disk usage.
  [ -d "$AIUR_RELEASE_DIR" ] || return 0
  release_kib="$(du -sk "$AIUR_RELEASE_DIR/." | awk 'NR == 1 {print $1}')" ||
    die "cannot measure the installed release at $AIUR_RELEASE_DIR"
  available_kib="$(df -Pk "$parent" | awk 'NR == 2 {print $4}')" ||
    die "cannot measure free space for the staged restart build at $parent"
  [[ "$release_kib" =~ ^[0-9]+$ && "$available_kib" =~ ^[0-9]+$ ]] ||
    die "cannot measure free space for the staged restart build at $parent"
  needed_kib=$((release_kib * 3))
  [ "$available_kib" -ge "$needed_kib" ] ||
    die "not enough free space for three releases at $parent (${available_kib} KiB available, ${needed_kib} KiB required)"
}

stage_restart_build() {
  local status=0 receipt source_sha repo_root="${AIUR_RESTART_REPO_ROOT:-}"
  [ -n "$aiur_restart_build_lock" ] || lock_restart_build
  local parent="${aiur_restart_build_lock%/*}"
  check_restart_build_space "$parent"
  aiur_restart_build_root="$(mktemp -d "$parent/.aiur-restart-build.XXXXXX")"
  aiur_restart_candidate="$aiur_restart_build_root/release"
  receipt="$aiur_restart_build_root/receipt"
  source_sha=""
  if [ -n "$repo_root" ]; then
    source_sha="$(git -C "$repo_root" rev-parse --verify HEAD 2>/dev/null || true)"
  fi

  mkdir "$aiur_restart_candidate"
  if [ -d "$AIUR_RELEASE_DIR" ]; then
    cp -a "$AIUR_RELEASE_DIR/." "$aiur_restart_candidate/"
  fi

  local -a build_status
  if AIUR_RELEASE_DIR="$aiur_restart_candidate" AIUR_RESTART_STAGE="$aiur_restart_candidate" \
    AIUR_RESTART_BUILD_RECEIPT="$receipt" bash -c "$AIUR_RESTART_BUILD_CMD" 2>&1 |
    tee "$aiur_restart_build_root/build.log" >&2; then
    :
  else
    build_status=("${PIPESTATUS[@]}")
    status="${build_status[0]}"
    [ "$status" -ne 0 ] || status="${build_status[1]}"
  fi
  if [ "$status" -ne 0 ]; then
    restart_build_failed "$source_sha" "rebuild_failed_exit_$status" "$status"
  fi

  if [ "${AIUR_RESTART_BUILD_VERIFIES:-0}" = "1" ]; then
    if ! verify_restart_build "$receipt" "$aiur_restart_candidate"; then
      echo "aiur: the staged rebuild could not be verified" >&2
      echo "   rebuild command: ${AIUR_RESTART_BUILD_CMD}" >&2
      restart_build_failed "$source_sha" "rebuild_verification_failed" 70
    fi
  else
    echo "aiur: UNVERIFIED rebuild — this builder reports no receipt" >&2
  fi
  if [ ! -x "$aiur_restart_candidate/bin/aiur" ]; then
    restart_build_failed "$source_sha" "rebuild_missing_launcher" 70
  fi
}

restart_build_failed() {
  local sha="$1" reason="$2" status="$3"
  echo "aiur: restart aborted before stop: the rebuild failed or could not be verified ($reason); daemon and live release left untouched" >&2
  if [ -n "${AIUR_RESTART_REPO_ROOT:-}" ] && ! record_restart_build_failure "$AIUR_RESTART_REPO_ROOT" "$sha" "$reason"; then
    echo "aiur: could not record the restart repair issue for ${sha:-unknown}; check the GitHub origin and CLI credentials" >&2
  fi
  exit "$status"
}

install_restart_build() {
  local live="$1" previous="$aiur_restart_build_root/previous"
  RESTART_PREVIOUS_SHA="unknown"
  if [ -e "$live" ]; then
    RESTART_PREVIOUS_SHA="$(sed -n 's/^source_sha=//p' "$live/AIUR_BUILD_STAMP" 2>/dev/null | head -n 1 || true)"
    mv "$live" "$previous" || die "could not move the previous release aside"
  fi

  if ! mv "$aiur_restart_candidate" "$live" ||
     { [ -f "$aiur_restart_build_root/launcher" ] && ! mv -f "$aiur_restart_build_root/launcher" "${AIUR_RESTART_REPO_ROOT:?}/src/bin/aiur"; }; then
    if [ -d "$previous" ]; then
      rm -rf "$live"
      if ! mv "$previous" "$live"; then
        echo "aiur: previous release retained at $previous" >&2
        aiur_restart_build_root=""
      fi
    fi
    die "could not install the staged release"
  fi

  RESTART_PREVIOUS_SHA="${RESTART_PREVIOUS_SHA:-unknown}"
  if [ -d "$previous" ]; then
    aiur_restart_previous_release="$previous"
    aiur_restart_snapshot_dir="$previous"
  fi
}

format_restart_build_excerpt() {
  local name value line
  local -a secrets=()
  while IFS= read -r name; do
    case "$name" in
      *_TOKEN|*_API_KEY|*_API_KEY__*|*_PASSWORD|*_SECRET|*_SECRET_KEY|*_SECRET_KEY_BASE|*_PRIVATE_KEY|*_COOKIE|AIUR_LEASE_DATABASE_URL|FAL_KEY|OPENROUTER_MANAGEMENT_KEY)
        while IFS= read -r value; do
          [ -z "$value" ] || secrets+=("$value")
        done <<<"${!name-}"
        ;;
    esac
  done < <(compgen -e)
  while IFS= read -r line || [ -n "$line" ]; do
    for value in ${secrets[@]+"${secrets[@]}"}; do
      line="${line//"$value"/[redacted]}"
    done
    printf '    %s\n' "$line"
  done
}

record_restart_build_failure() {
  local root="$1" sha="$2" reason="$3" remote repo api title number deadline
  local body_file="$aiur_restart_build_root/repair-body"
  local -x GH_PROMPT_DISABLED=1
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || return 1
  remote="$(git -C "$root" remote get-url origin)" || return 1
  case "$remote" in
    https://github.com/*) repo="${remote#https://github.com/}" ;;
    git@github.com:*) repo="${remote#git@github.com:}" ;;
    ssh://git@github.com/*) repo="${remote#ssh://git@github.com/}" ;;
    *) return 1 ;;
  esac
  repo="${repo%.git}"
  [[ "$repo" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]] || return 1
  api="repos/$repo"
  title="Restart build failed for $sha"
  printf 'Restart left the running release untouched. Build attempt failed with `%s` at %s.\n' \
    "$reason" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$body_file" || return 1
  if [ -s "$aiur_restart_build_root/build.log" ]; then
    printf '\nLast 50 lines of build output:\n\n' >>"$body_file" || return 1
    tail -n 50 "$aiur_restart_build_root/build.log" | format_restart_build_excerpt >>"$body_file" || return 1
  fi

  if command -v timeout >/dev/null; then deadline=timeout
  elif command -v gtimeout >/dev/null; then deadline=gtimeout
  else return 1
  fi

  # Read through REST so a repeat finds an issue even before search indexes it.
  number="$("$deadline" 30 gh api --hostname github.com "$api/issues?state=all&labels=release-fix&per_page=100" --paginate \
    --jq ".[] | select(.title == \"$title\" and .pull_request == null) | .number")" || return 1
  number="${number%%$'\n'*}"

  if [ -n "$number" ]; then
    [[ "$number" =~ ^[0-9]+$ ]] || return 1
    "$deadline" 30 gh api --hostname github.com "$api/issues/$number/comments" -F "body=@$body_file" --jq .html_url
  else
    local label
    for label in release-fix agent:todo priority:1 complexity:2; do
      "$deadline" 30 gh api --hostname github.com "$api/labels/$label" >/dev/null 2>&1 ||
        "$deadline" 30 gh api --hostname github.com "$api/labels" -f "name=$label" -f color=b60205 >/dev/null ||
        "$deadline" 30 gh api --hostname github.com "$api/labels/$label" >/dev/null || return 1
    done
    "$deadline" 30 gh api --hostname github.com "$api/issues" -f title="$title" -F "body=@$body_file" \
      -f 'labels[]=release-fix' -f 'labels[]=agent:todo' -f 'labels[]=priority:1' -f 'labels[]=complexity:2' --jq .html_url
  fi
}

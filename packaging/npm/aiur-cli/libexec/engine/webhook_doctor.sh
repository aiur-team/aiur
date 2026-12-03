# Read-only inspection using the operator's gh credential.
run_webhook_doctor() (
  set -euo pipefail

  required=(issues issue_comment pull_request pull_request_review pull_request_review_comment pull_request_review_thread check_run check_suite push branch_protection_rule repository_ruleset repository)
  url=${1:-}

  if [[ $# -lt 2 || ! $url =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/api/v1/github/webhook$ ]]; then
    echo 'usage: aiur doctor --webhooks HTTPS_INGRESS_URL OWNER/REPO [OWNER/REPO ...]' >&2
    exit 64
  fi
  shift
  for repo in "$@"; do
    if [[ ! $repo =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
      echo 'aiur doctor: expected OWNER/REPO' >&2
      exit 64
    fi
  done
  command -v gh >/dev/null || { echo 'aiur doctor --webhooks requires gh' >&2; exit 69; }

  check_deliveries() {
    local repo=$1 id=$2 recent latest at code
    if ! recent=$(gh api --method GET "repos/$repo/hooks/$id/deliveries?per_page=10" \
      --jq 'sort_by(.delivered_at) | reverse | .[] | [.delivered_at, (.status_code // "unknown")] | @tsv'); then
      printf 'WEBHOOKS %s: delivery status unavailable\n' "$repo"
      return 1
    fi
    latest=${recent%%$'\n'*}
    if [[ -z $latest ]]; then
      printf 'WEBHOOKS %s: no recent deliveries\n' "$repo"
      return 1
    fi
    IFS=$'\t' read -r at code <<<"$latest"
    printf 'WEBHOOKS %s: latest delivery %s HTTP %s\n' "$repo" "$at" "$code"
    [[ $code =~ ^2[0-9][0-9]$ ]]
  }

  check_repo() {
    local repo=$1 hooks id active target events content event matched=0 ok=0 reason=
    if ! hooks=$(gh api --method GET --paginate "repos/$repo/hooks?per_page=100" \
      --jq '.[] | [.id, .active, .config.url, (.events | join(",")), .config.content_type] | @tsv'); then
      printf 'WEBHOOKS %s: hook list unavailable (requires Webhooks read access)\n' "$repo"
      return 1
    fi

    while IFS=$'\t' read -r id active target events content; do
      [[ $target == "$url" && $id =~ ^[0-9]+$ ]] || continue
      matched=1
      [[ $active == true ]] || { reason="hook disabled"; continue; }
      [[ $content == json ]] || { reason="content type must be application/json"; continue; }
      local missing=()
      for event in "${required[@]}"; do
        [[ ",$events," == *",$event,"* || ",$events," == *",*,"* ]] || missing+=("$event")
      done
      if (( ${#missing[@]} )); then
        reason="missing events: ${missing[*]}"
      elif check_deliveries "$repo" "$id"; then
        ok=1
      fi
    done <<<"$hooks"

    if (( ! matched )); then
      printf 'WEBHOOKS %s: expected ingress hook missing\n' "$repo"
    elif [[ -n $reason ]]; then
      printf 'WEBHOOKS %s: %s\n' "$repo" "$reason"
    fi
    (( ok ))
  }

  result=0
  for repo in "$@"; do
    check_repo "$repo" || result=1
  done
  exit "$result"
)

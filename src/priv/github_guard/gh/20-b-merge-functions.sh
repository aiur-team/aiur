# Fragment of the assembled `gh` guard (Aiur.AgentGitHubGuard.Script); not a standalone script.
# `--approve` is not a single spelling. gh accepts `--approve=true`, the short
# `-a`, and short clusters such as `-ab body`, so an exact-literal comparison
# refuses only the most obvious form. The scan must also skip the VALUES of
# value-taking flags, or `gh pr review --comment --body --approve` — a comment
# whose text happens to be `--approve` — is refused as an approval.
approve_flag_in_arguments() {
  approve_options=1
  approve_expect_value=0

  for approve_argument in "$@"; do
    [ "$approve_options" -eq 1 ] || continue

    if [ "$approve_expect_value" -eq 1 ]; then
      approve_expect_value=0
      continue
    fi

    case "$approve_argument" in
      --) approve_options=0 ;;
      --approve|--approve=*)
        unset approve_options approve_expect_value approve_argument approve_cluster
        return 0
        ;;
      --body|--body-file|--repo) approve_expect_value=1 ;;
      --*) : ;;
      -?*)
        # Walk the cluster one letter at a time. A value-taking letter consumes
        # the remainder of the cluster as its inline value (`-Rowner/aiur`), so
        # stop there instead of reading that value as more flags.
        approve_cluster=${approve_argument#-}
        while [ -n "$approve_cluster" ]; do
          case "$approve_cluster" in
            a*)
              unset approve_options approve_expect_value approve_argument approve_cluster
              return 0
              ;;
            b*|F*|R*)
              approve_cluster=${approve_cluster#?}
              [ -n "$approve_cluster" ] || approve_expect_value=1
              approve_cluster=
              ;;
            *) approve_cluster=${approve_cluster#?} ;;
          esac
        done
        ;;
    esac
  done

  unset approve_options approve_expect_value approve_argument approve_cluster
  return 1
}

# gh reads a GraphQL document from a file or standard input as readily as from
# argv. When it does, this process never sees the document, so the mutation-name
# scan below has nothing to match and would admit `addPullRequestReview` with
# the agent's PAT — an approval branch protection does not stop. The guard can
# only permit what it can read, so an unreadable body is a denial.
graphql_body_is_hidden() {
  for deny_argument in "$@"; do
    case "$deny_argument" in
      --input|--input=*|-|query=@*|-Fquery=@*|-F=query=@*|-fquery=@*|-f=query=@*|--field=query=@*|--raw-field=query=@*)
        unset deny_argument
        return 0
        ;;
    esac
  done
  unset deny_argument
  return 1
}

merge_or_approve_command() {
  case "${1:-} ${2:-}" in
    "pr merge") return 0 ;;
    "pr review") approve_flag_in_arguments "$@" && return 0 ;;
    # A manually dispatched workflow runs with `GITHUB_TOKEN` and whatever
    # permissions its YAML claims, entirely outside this guard — including
    # `contents: write`. Dispatching one is a way to ask GitHub to perform the
    # merge on the agent's behalf, so it is the same act as merging.
    "workflow run") return 0 ;;
  esac

  [ "${1:-}" = api ] || return 1

  if [ "$resource" = graphql ]; then
    # This check precedes the read/write gate on purpose: a hidden body makes
    # `direction` unknowable, and it is computed as `read` by default, so
    # gating on it here would skip the denial entirely.
    graphql_body_is_hidden "$@" && return 0
    [ "$direction" = write ] || return 1

    for deny_argument in "$@"; do
      case "$deny_argument" in
        *mergePullRequest*|*enqueuePullRequest*|*addPullRequestReview*|*submitPullRequestReview*|*enablePullRequestAutoMerge*)
          unset deny_argument
          return 0
          ;;
      esac
    done
    unset deny_argument
    return 1
  fi

  # A GET of `.../pulls/N/reviews` is how an agent checks whether review
  # happened; only the write forms are the gate bypass.
  [ "$direction" = write ] || return 1

  deny_endpoint=$(api_command_endpoint "$@") || deny_endpoint=
  deny_endpoint=${deny_endpoint%%\?*}
  deny_endpoint=${deny_endpoint%%\#*}
  deny_endpoint=${deny_endpoint%/}
  case "$deny_endpoint" in
    # `pulls/N/merge` and `pulls/N/reviews` are the direct forms. The rest reach
    # the same result without a pull request at all: `merges` commits a merge
    # onto a branch, a write to `git/refs` moves the protected branch to any
    # commit, and `update-branch` writes to the PR's base-tracking ref.
    */pulls/*/merge|*/pulls/*/reviews|*/pulls/*/reviews/*|*/pulls/*/update-branch|*/merges|*/git/refs|*/git/refs/*)
      unset deny_endpoint
      return 0
      ;;
    # Disarming the gate is as good as passing it. Branch protection and
    # rulesets are what make an agent's bot PAT unable to merge in the first
    # place, so an agent that can rewrite them has removed the control every
    # other denial here depends on.
    */branches/*/protection|*/branches/*/protection/*|*/rulesets|*/rulesets/*)
      unset deny_endpoint
      return 0
      ;;
    # The REST forms of the workflow dispatch denied above, plus
    # `repos/{o}/{r}/dispatches`, which triggers a `repository_dispatch`
    # workflow the same way.
    */actions/workflows/*/dispatches|*/dispatches)
      unset deny_endpoint
      return 0
      ;;
  esac
  unset deny_endpoint
  return 1
}


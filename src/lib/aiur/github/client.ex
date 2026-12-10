defmodule Aiur.GitHub.Client do
  @moduledoc """
  GitHub REST API client for issue tracking via labels.
  """

  alias Aiur.{Issue, TestTicketScope, TicketBranch}

  alias Aiur.GitHub.{Access, Comments, CompareStatus, DependenciesApi, HumanReviewGate, Issues, IssueState, LandingWithdrawal, PullRequests, RepoEvents, ReviewThreads, Teams}

  alias Aiur.GitHub.Access.OpenPullRequestListing
  alias Aiur.GitHub.CiReadiness
  alias Aiur.GitHub.Issues.LabelPages
  alias Aiur.GitHub.PullRequests.Create

  @spec preflight_auth(keyword()) :: :ok | {:error, term()}
  def preflight_auth(opts \\ []), do: Access.preflight_auth(opts)

  @spec ensure_preflight(keyword()) :: :ok | {:error, term()}
  def ensure_preflight(opts \\ []), do: Access.ensure_preflight(opts)

  @spec check_ci_readiness(keyword()) :: {:ok, CiReadiness.result()} | {:error, term()}
  def check_ci_readiness(opts \\ []), do: CiReadiness.check(opts)

  @spec format_auth_preflight_error(term()) :: String.t()
  def format_auth_preflight_error(reason), do: Access.format_auth_preflight_error(reason)

  @type classification :: Access.classification()

  @doc """
  Classifies a GitHub transport failure or HTTP response into the structured
  error taxonomy `{:github, classification, detail}`.

  Accepts either:

    * `{:error, reason}` — a transport failure, where `reason` is a
      `Req.TransportError`/`Mint.TransportError` (or bare reason). DNS
      (`:nxdomain`) → `:dns`; connectivity (`:timeout`/`:closed`/`:econnrefused`
      …) → `:timeout`; TLS alerts → `:tls`; anything else → `:transport`.
    * an HTTP response map `%{status: ...}` — 401 → `:auth`; a 403 carrying a
      rate-limit signal → `:rate_limited`; any other status → `:http`.

  `detail` is a map (`%{reason: ...}` for transport, `%{status: ...}` for HTTP,
  plus `:retry_after`/`:poll_interval` for rate-limit) so callers can both
  pattern-match the classification and recover the specifics.
  """
  @spec classify_error({:error, term()} | map()) :: {:github, classification(), map()}
  def classify_error(error), do: Access.classify_error(error)

  @spec fetch_candidate_issues(keyword()) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_candidate_issues(opts \\ []), do: Issues.fetch_candidate_issues(opts) |> TestTicketScope.filter_result()

  @spec fetch_candidate_issues_conditional(map(), keyword()) ::
          {:ok, [Issue.t()], map()} | {:error, term()}
  def fetch_candidate_issues_conditional(cache, opts \\ []),
    do: Issues.fetch_candidate_issues_conditional(cache, opts) |> TestTicketScope.filter_result()

  @spec fetch_issues_by_states([String.t()], keyword()) :: {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issues_by_states(state_names, opts \\ []),
    do: Issues.fetch_issues_by_states(state_names, opts) |> TestTicketScope.filter_result()

  @spec fetch_issues_by_states_conditional([String.t()], map(), keyword()) ::
          {:ok, [Issue.t()], map()} | {:error, term()}
  def fetch_issues_by_states_conditional(state_names, cache, opts \\ []) do
    Issues.fetch_issues_by_states_conditional(state_names, cache, opts) |> TestTicketScope.filter_result()
  end

  @spec fetch_issue_states_by_ids([String.t()], keyword()) ::
          {:ok, [Issue.t()]} | {:error, term()}
  def fetch_issue_states_by_ids(issue_ids, opts \\ []),
    do: Issues.fetch_issue_states_by_ids(issue_ids, opts) |> TestTicketScope.filter_result()

  @spec fetch_issue_states_by_ids_conditional([String.t()], map(), keyword()) ::
          {:ok, [Issue.t()], map()} | {:error, term()} | {:error, term(), map()}
  def fetch_issue_states_by_ids_conditional(issue_ids, cache, opts \\ []) do
    Issues.fetch_issue_states_by_ids_conditional(issue_ids, cache, opts) |> TestTicketScope.filter_result()
  end

  @spec create_comment(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def create_comment(issue_number, body, opts \\ []), do: Comments.create_comment(issue_number, body, opts)

  @spec fetch_repo_events(keyword()) ::
          {:ok,
           {:events, [map()], String.t() | nil, pos_integer()}
           | {:not_modified, String.t() | nil, pos_integer()}}
          | {:error, term()}
  def fetch_repo_events(opts \\ []), do: RepoEvents.fetch_repo_events(opts)

  @spec fetch_blocked_by(integer() | String.t(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_blocked_by(issue_number, opts \\ []), do: DependenciesApi.fetch_blocked_by(issue_number, opts)

  @spec fetch_blocking(integer() | String.t(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_blocking(issue_number, opts \\ []), do: DependenciesApi.fetch_blocking(issue_number, opts)

  @doc """
  Hydrates `blocked_by` on a GitHub `Issue.t()` from the native Issue
  Dependencies API. Only meaningful for issues that are actually being
  considered for dispatch (see `Aiur.GitHub.Issues.hydrate_blocked_by/1`).

  The one-argument form is the dispatch gate's entry point
  (`Tracker.hydrate_blocked_by/1`), so it must reach the *revalidating*
  `Issues.hydrate_blocked_by/1`. An `opts \\ []` default here used to turn it
  into `Issues.hydrate_blocked_by(issue, [])`, which serves the held
  `:issue_blocked_by` body with no request at all: a blocker that closed after
  the list was stored held its dependents at `dispatch_decline=:dependency`
  indefinitely (#2709, a regression path around the #2550 fix).
  """
  @spec hydrate_blocked_by(Issue.t()) :: {:ok, Issue.t()} | {:error, term()}
  def hydrate_blocked_by(issue), do: Issues.hydrate_blocked_by(issue)

  @spec hydrate_blocked_by(Issue.t(), keyword()) :: {:ok, Issue.t()} | {:error, term()}
  def hydrate_blocked_by(issue, opts), do: Issues.hydrate_blocked_by(issue, opts)

  @spec add_dependency(integer() | String.t(), integer(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def add_dependency(blocked_issue_number, blocker_issue_id, opts \\ []),
    do: DependenciesApi.add_dependency(blocked_issue_number, blocker_issue_id, opts)

  @spec remove_dependency(integer() | String.t(), integer(), keyword()) ::
          {:ok, :removed} | {:error, term()}
  def remove_dependency(blocked_issue_number, blocker_issue_id, opts \\ []),
    do: DependenciesApi.remove_dependency(blocked_issue_number, blocker_issue_id, opts)

  @spec fetch_issue_raw_conditional(integer() | String.t(), keyword()) ::
          {:ok, map(), :fresh | :not_modified | :fetched} | {:error, term()}
  def fetch_issue_raw_conditional(issue_number, opts \\ []),
    do: Issues.fetch_issue_raw_conditional(issue_number, opts)

  @spec fetch_team_members(String.t(), String.t(), keyword()) ::
          {:ok, [String.t()]} | {:error, term()}
  def fetch_team_members(org, team_slug, opts \\ []), do: Teams.fetch_team_members(org, team_slug, opts)

  @spec fetch_pull_request_changed_paths(String.t() | integer(), keyword()) ::
          {:ok, [String.t()]} | {:error, term()}
  def fetch_pull_request_changed_paths(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_changed_paths(pr_number, opts)

  @doc "Strictly fresh formal reviews of a PR."
  @spec fetch_pull_request_reviews(String.t() | integer(), keyword()) ::
          {:ok, [map()], String.t() | nil}
          | {:not_modified, String.t() | nil}
          | {:error, term()}
  def fetch_pull_request_reviews(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_reviews_conditional(pr_number, opts)

  @doc "Arms auto-merge on a PR, pinned to `head`."
  @spec enable_auto_merge(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def enable_auto_merge(node_id, head, opts \\ []), do: LandingWithdrawal.enable_auto_merge(node_id, head, opts)

  @spec create_pull_request(String.t(), String.t(), String.t(), String.t(), String.t(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def create_pull_request(head_sha, head, base, title, body, opts \\ []),
    do: Create.create(head_sha, head, base, title, body, opts)

  @doc false
  @spec mark_pull_request_ready(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  defdelegate mark_pull_request_ready(node_id, head, opts), to: LandingWithdrawal

  @spec fetch_pull_request_review_comments(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_pull_request_review_comments(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_review_comments(pr_number, opts)

  @doc false
  defdelegate fetch_merge_closing_evidence(repository, number, opts), to: PullRequests.MergeClosingEvidence, as: :fetch

  @spec fetch_pull_request_reviews_conditional(String.t() | integer(), keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_pull_request_reviews_conditional(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_reviews_conditional(pr_number, opts)

  @spec fetch_open_pull_request_for_branch(String.t() | integer(), keyword()) ::
          {:ok, map() | nil} | {:error, term()}
  def fetch_open_pull_request_for_branch(issue_number, opts \\ []) do
    freshness = listing_freshness(opts)
    repo = repo_full_name(opts)

    Access.cycle_fetch({:open_pull_request_for_branch, repo, freshness, to_string(issue_number)}, fn ->
      Access.cycle_fetch({:open_pull_request_listing, repo, freshness}, fn ->
        fetch_open_pull_request_listing_stored(opts, freshness)
      end)
      |> case do
        {:ok, pull_requests} -> {:ok, Enum.find(pull_requests, &ticket_pull_request?(&1, issue_number))}
        {:error, :resource_refused} when freshness != :strict -> poll_branch_fallback(repo, issue_number, opts, freshness)
        {:error, _reason} = error -> error
      end
    end)
  end

  @spec fetch_open_pull_requests_for_branches([String.t() | integer()], keyword()) ::
          {:ok, %{optional(String.t()) => map() | nil}} | {:error, term()}
  def fetch_open_pull_requests_for_branches(issue_numbers, opts \\ []) when is_list(issue_numbers) do
    case fetch_open_pull_request_listing_stored(opts, listing_freshness(opts)) do
      {:ok, pull_requests} ->
        {:ok, Map.new(issue_numbers, &{to_string(&1), Enum.find(pull_requests, fn pr -> ticket_pull_request?(pr, &1) end)})}

      {:error, _reason} = error ->
        error
    end
  end

  # Polling discovers candidates. Callers that make decisions about a PR's
  # identity or state continue to request a strict read.
  defp listing_freshness(opts) do
    if opts[:poll_open_pull_requests], do: {:max_age_ms, 30_000}, else: Access.resource_decision()
  end

  defp poll_branch_fallback(repo, issue_number, opts, freshness) do
    key = Access.key_for_repo(:poll_branch_pull_request, repo, issue_number)

    fetch = fn _ ->
      with {:ok, pr} <- PullRequests.fetch_open_pull_request_for_branch(issue_number, opts), do: {:ok, %{"pull" => pr}}
    end

    with {:ok, %{"pull" => pr}, _meta} <- Access.resource_need(key, fetch, freshness: freshness, reason: "poll branch fallback"),
         do: {:ok, pr}
  end

  @spec fetch_merged_pull_request_for_branch(String.t(), keyword()) :: {:ok, map() | nil} | {:error, term()}
  def fetch_merged_pull_request_for_branch(branch, opts \\ []), do: PullRequests.fetch_merged_pull_request_for_branch(branch, opts)

  @doc "Searches merged PRs mentioning ticket `number`; callers must check whether the body actually links it."
  @spec search_merged_pull_requests_for_ticket(pos_integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def search_merged_pull_requests_for_ticket(number, opts \\ []), do: PullRequests.search_merged_pull_requests_for_ticket(number, opts)

  @spec search_terminal_pull_requests_for_ticket(pos_integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  defdelegate search_terminal_pull_requests_for_ticket(number, opts), to: Aiur.GitHub.MergedPullRequestSearch

  @spec fetch_open_pull_requests_for_branch(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_open_pull_requests_for_branch(issue_number, opts \\ []) do
    Access.cycle_fetch({:open_pull_requests_for_branch, to_string(issue_number)}, fn ->
      PullRequests.fetch_open_pull_requests_for_branch(issue_number, opts)
    end)
  end

  @doc "Reads the shared repository-wide open pull request listing."
  @spec fetch_open_pull_request_listing_stored(keyword(), Access.freshness(), String.t()) :: {:ok, [map()]} | {:error, term()}
  def fetch_open_pull_request_listing_stored(opts, freshness \\ Access.resource_decision(), caller \\ "open_pull_request_for_branch") do
    OpenPullRequestListing.fetch(repo_full_name(opts), opts, freshness, caller)
  end

  defp ticket_pull_request?(%{"head" => %{"ref" => branch}}, issue_number) when is_binary(branch),
    do: TicketBranch.ticket_branch?(branch, issue_number)

  defp ticket_pull_request?(_pull_request, _issue_number), do: false

  defp repo_full_name(opts) do
    case Keyword.get(opts, :repo) do
      repo when is_binary(repo) and repo != "" ->
        repo

      _other ->
        case Access.parse_repo() do
          {:ok, {owner, repo}} -> "#{owner}/#{repo}"
          _other -> nil
        end
    end
  end

  @spec fetch_commit_ci_status(String.t(), keyword()) ::
          {:ok, %{check_runs: [map()], commit_status: map()}} | {:error, term()}
  def fetch_commit_ci_status(sha, opts \\ []), do: PullRequests.fetch_commit_ci_status(sha, opts)

  @doc "Cancelled workflow runs on `branch` (0 when unreadable)."
  @spec fetch_cancelled_run_count(String.t(), keyword()) :: non_neg_integer()
  defdelegate fetch_cancelled_run_count(branch, opts \\ []), to: Aiur.GitHub.CancelledRuns, as: :count

  @spec fetch_commit_timestamp(String.t(), keyword()) :: {:ok, DateTime.t() | nil} | {:error, term()}
  def fetch_commit_timestamp(sha, opts \\ []), do: PullRequests.fetch_commit_timestamp(sha, opts)

  @spec fetch_open_pull_requests_by_label(String.t(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_open_pull_requests_by_label(label, opts \\ []),
    do: PullRequests.fetch_open_pull_requests_by_label(label, opts)

  @spec fetch_open_pull_requests(keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_open_pull_requests(opts \\ []),
    do: PullRequests.fetch_open_pull_requests(opts)

  @spec fetch_recent_repo_review_comments(keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_recent_repo_review_comments(opts \\ []), do: Comments.fetch_recent_repo_review_comments(opts)

  @spec fetch_recent_repo_review_comments_conditional(keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_recent_repo_review_comments_conditional(opts \\ []), do: Comments.fetch_recent_repo_review_comments_conditional(opts)

  @spec fetch_recent_repo_issue_comments(keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_recent_repo_issue_comments(opts \\ []), do: Comments.fetch_recent_repo_issue_comments(opts)

  @spec fetch_recent_repo_issue_comments_conditional(keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_recent_repo_issue_comments_conditional(opts \\ []), do: Comments.fetch_recent_repo_issue_comments_conditional(opts)

  @spec fetch_issue_comments_conditional(String.t() | integer(), keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_issue_comments_conditional(issue_number, opts \\ []) do
    Access.cycle_fetch({:issue_comments_conditional, to_string(issue_number), comment_cursor_key(opts)}, fn ->
      Comments.fetch_issue_comments_conditional(issue_number, opts)
    end)
  end

  @spec fetch_pull_request_was_draft(String.t() | integer(), keyword()) :: {:ok, boolean()} | {:error, term()}
  def fetch_pull_request_was_draft(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_was_draft(pr_number, opts)

  @spec fetch_pull_request_head_ref(String.t() | integer(), keyword()) ::
          {:ok, String.t()} | {:error, term()}
  def fetch_pull_request_head_ref(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_head_ref(pr_number, opts)

  @spec fetch_pull_request_head_ref_conditional(String.t() | integer(), keyword()) ::
          {:ok, String.t(), String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_pull_request_head_ref_conditional(pr_number, opts \\ []),
    do: PullRequests.fetch_pull_request_head_ref_conditional(pr_number, opts)

  @spec fetch_open_pull_request(String.t() | integer(), keyword()) ::
          {:ok, map() | nil} | {:error, term()}
  def fetch_open_pull_request(pr_number, opts \\ []) do
    fetch_open_pull_request_stored(pr_number, opts)
  end

  # Row 5 of #2352: the `/pulls/{n}` read was unconditional, with no validator
  # at all, so every repeat was pure waste rather than a cheap revalidation.
  # The transport read cache's `:pull` TTL owns the within-window repeats: the
  # cache key is `{method, url, body}` and does not include the validator, so
  # while a `:pull` entry is live a repeat is served the held body and
  # `If-None-Match` is *not* sent — that is the cache hit row 5's TTL exists to
  # produce. Once the entry expires, the conditional read sends the held
  # validator and GitHub's `304` is the free post-expiry backstop. On a
  # webhook-backed repo the window is bounded by the delivery, not the clock: a
  # `pull_request` delivery retires the `:pull` entry immediately, so the
  # routing decision (PR-anchored vs legacy, takeover snapshots) is stale only
  # for a missed delivery, never for one that arrived. `:strict` on the
  # `ResourceFetch` store means the store itself is never read for the answer —
  # it only holds the validator for the post-expiry read (see the `:pull`
  # moduledoc paragraph in `ReadCache.Policy`).
  defp fetch_open_pull_request_stored(pr_number, opts) do
    key = Access.key_for_repo(:pull_request, repo_full_name(opts), pr_number)

    fetcher = fn fetch_opts ->
      PullRequests.fetch_open_pull_request_conditional(
        pr_number,
        Keyword.merge(opts,
          etag: Keyword.get(fetch_opts, :etag),
          caller: "open_pull_request"
        )
      )
    end

    case Access.resource_need(key, fetcher, freshness: Access.resource_decision(), reason: "open pull request") do
      {:ok, pull_request, _meta} -> {:ok, pull_request}
      {:error, reason} -> {:error, reason}
    end
  end

  @spec fetch_open_pull_request_conditional(String.t() | integer(), keyword()) ::
          {:ok, map() | nil, String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_open_pull_request_conditional(pr_number, opts \\ []),
    do: PullRequests.fetch_open_pull_request_conditional(pr_number, opts)

  @spec fetch_compare_files(String.t(), String.t(), keyword()) ::
          {:ok, [{String.t(), String.t()}]} | {:error, term()}
  def fetch_compare_files(base_sha, head_sha, opts \\ []),
    do: PullRequests.fetch_compare_files(base_sha, head_sha, opts)

  @spec fetch_compare_status(String.t(), String.t(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def fetch_compare_status(base_sha, head_sha, opts \\ []),
    do: CompareStatus.fetch(base_sha, head_sha, opts)

  @spec ensure_pull_request_base(map(), String.t(), keyword()) ::
          {:ok, :unchanged | {:repaired, String.t()}} | {:error, term()}
  def ensure_pull_request_base(pr, expected_base, opts \\ []),
    do: PullRequests.ensure_base_branch(pr, expected_base, opts)

  @spec fetch_classified_pr_review_comments(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_classified_pr_review_comments(pr_number, opts \\ []),
    do: PullRequests.fetch_classified_pr_review_comments(pr_number, opts)

  @spec fetch_classified_pr_reviews(String.t() | integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def fetch_classified_pr_reviews(pr_number, opts \\ []),
    do: PullRequests.fetch_classified_pr_reviews(pr_number, opts)

  @spec fetch_unaddressed_pr_review_thread_comments(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_unaddressed_pr_review_thread_comments(pr_number, opts \\ []) do
    Access.cycle_fetch({:review_thread_comments, to_string(pr_number)}, fn ->
      ReviewThreads.fetch_unaddressed_pr_review_thread_comments(pr_number, opts)
    end)
  end

  defp comment_cursor_key(opts), do: {Keyword.get(opts, :since), Keyword.get(opts, :etag)}

  @spec reply_to_review_thread(String.t(), String.t(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def reply_to_review_thread(review_thread_id, body, opts \\ []),
    do: ReviewThreads.Reply.reply_to_review_thread(review_thread_id, body, opts)

  @spec resolve_review_thread(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def resolve_review_thread(review_thread_id, opts \\ []),
    do: ReviewThreads.Resolution.resolve_review_thread(review_thread_id, opts)

  @spec verify_human_review_ready(String.t() | integer(), keyword()) :: :ok | {:error, term()}
  def verify_human_review_ready(issue_number, opts \\ []),
    do: HumanReviewGate.verify_human_review_ready(issue_number, opts)

  @spec pull_request_approved_and_queued?(integer(), keyword()) :: {:ok, boolean()} | {:error, term()}
  def pull_request_approved_and_queued?(pr_number, opts \\ []),
    do: HumanReviewGate.approved_and_queued?(pr_number, opts)

  @spec pull_request_mergeability(integer(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def pull_request_mergeability(pr_number, opts \\ []),
    do: HumanReviewGate.pull_request_mergeability(pr_number, opts)

  @spec publication_status(integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def publication_status(pr_number, opts \\ []), do: HumanReviewGate.publication_status(pr_number, opts)

  @spec pull_request_approved_at_head?(integer(), keyword()) :: {:ok, boolean()} | {:error, term()}
  def pull_request_approved_at_head?(pr_number, opts \\ []),
    do: HumanReviewGate.pull_request_approved_at_head?(pr_number, opts)

  @spec pull_request_approval(integer(), keyword()) :: {:ok, {String.t(), String.t() | nil}} | {:error, term()}
  def pull_request_approval(pr_number, opts \\ []),
    do: HumanReviewGate.pull_request_approval(pr_number, opts)

  @spec fetch_classified_issue_comments(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_classified_issue_comments(issue_number, opts \\ []),
    do: Comments.fetch_classified_issue_comments(issue_number, opts)

  @spec update_issue_state(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def update_issue_state(issue_number, state_name, opts \\ [])
      when is_binary(issue_number) and is_binary(state_name),
      do: IssueState.update_issue_state(issue_number, state_name, opts)

  @doc "Lists open tickets carrying any of the supplied labels for a one-time migration."
  @spec list_open_issues_by_labels([String.t()], String.t()) :: {:ok, [Issue.t()]} | {:error, term()}
  def list_open_issues_by_labels(labels, prefix) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      read = fn -> LabelPages.fetch_issues_for_each_label(labels, &Access.default_request_fun/1, token, owner, repo, prefix) end
      Access.with_transient_retry(read, wait_for_hold_reset: true) |> TestTicketScope.filter_result()
    end
  end

  @doc "Removes a retired issue marker after any short or scheduled local budget hold clears."
  @spec retire_issue_label(String.t(), String.t()) :: :ok | {:error, term()}
  def retire_issue_label(identifier, label),
    do: Access.with_transient_retry(fn -> remove_label(identifier, label) end, wait_for_hold_reset: true)

  @spec add_label(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def add_label(issue_number, label, opts \\ [])
      when is_binary(issue_number) and is_binary(label),
      do: IssueState.add_label(issue_number, label, opts)

  @spec remove_label(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def remove_label(issue_number, label, opts \\ [])
      when is_binary(issue_number) and is_binary(label),
      do: IssueState.remove_label(issue_number, label, opts)
end

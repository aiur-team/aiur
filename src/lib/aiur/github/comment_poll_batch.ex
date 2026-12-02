defmodule Aiur.GitHub.CommentPollBatch do
  @moduledoc """
  GraphQL batch for the comment poll's **pull request discovery**.

  This used to fetch comments too, and that is what made it the daemon's single
  largest GraphQL consumer. The cost was not in reading comments for pull
  requests the poller cares about; it was in reading them for pull requests it
  had not identified yet. Each target contributes up to two `headRefName`
  lookups asking for `first: 5` candidate pull requests, and every one of those
  candidates carried the full field set — `comments(last: 100)` plus
  `reviewThreads(first: 100) { comments(last: 20) }`, about 2,100 nodes each.
  Discovering one pull request therefore paid for the complete contents of up to
  ten, and GitHub's GraphQL budget is scored on nodes requested, not on nodes
  used.

  So the two jobs are now separated by cost. Identity is cheap and speculative:
  branch candidates ask for numbers and review context only. Content is
  expensive and never speculative: comments come from
  `Aiur.GitHub.Comments.fetch_issue_comments_conditional/2`, where an unchanged
  list answers `304` and costs nothing against the primary REST limit, and
  review threads are fetched for the one pull request that actually resolved.

  What this module still answers, and why each has to stay here:

    * `:open_pull_request` — the number, head/base refs, review and merge
      readiness, ready-for-review time, and head commit date. These facts are
      stored in the existing branch-PR cache for the Executor sweep. REST has
      no single call that returns review decision, and branch-to-PR discovery
      over REST is a `?head=` query plus a paginated scan of every open pull
      request when the branch is not the legacy one.
    * `:review_thread_comments` — resolution state per inline thread, which the
      REST review-comment endpoints do not expose. Emitted only for a target
      whose threads were actually part of the query; a target discovered
      through a branch alias omits the key entirely so the poller falls back to
      a per-pull-request read rather than mistaking "not asked for" for "none".

  Every batch call reports its document, variables, estimated shape cost and
  measured `rateLimit { cost }` at debug level, so a connection-size change is
  observable per call (see `report_batch_cost/3`). Measured against real GitHub
  on a 33-target batch of this repository's open pull requests, `last: 20` and
  `last: 1` on the nested comment connections bill identically (35 points
  either way): GitHub prices requested connection capacity, and the comment
  connections resolve under empty thread pages. The lever that moves the bill
  is the thread page itself — `reviewThreads(first: 100)` billed 35 points
  where `first: 20` bills 8 (#2355).

  On "does it run against every target every tick": yes, and it must. A target
  whose thread state no free source holds — no delivery-fresh webhook snapshot,
  no direct PR identity — has to be asked, because omitting the question reads
  as "no unresolved threads" to the poller. What already gates it is the
  `cached_threads` skip (a delivery-fresh snapshot drops the thread-bearing
  aliases for that target, leaving identity only) and the identity-only branch
  aliases; the thread-bearing aliases are exactly the gap no free source
  covers, and per-call cost is the lever this module can move.

  ## A free side effect: the comment→thread map

  Every thread this document parses also deposits its comment→thread mapping
  (`:pr_review_comment_thread`, keyed by comment `databaseId`) into the shared
  store. A `pull_request_review_comment` webhook delivery consults that map
  before paying for a GraphQL node lookup (`Aiur.Events.GithubWebhook.ThreadResolver`),
  so a comment the batch has already seen never costs a point on delivery
  (#2326). A comment's thread is immutable, so the mapping never goes stale and
  a repeat deposit of the same value is declined inside the store's swap.
  """

  require Logger

  alias Aiur.GitHub.{Access, DeliveredPullRequest, ExecutorSweepPRCache, PollSnapshots, ReviewThreads}
  alias Aiur.GitHub.CommentPollBatch.Query
  alias Aiur.TicketBranch

  # Each target contributes an issueOrPullRequest alias plus up to two
  # headRefName-keyed pullRequests lookups (the generated `aiur/<id>-<slug>`
  # branch and the legacy `aiur/<id>` one), so 33 targets keeps every call at
  # or under 100 aliases without ever scanning the repository's open PR list.
  @targets_per_query 33

  @spec fetch([String.t()], keyword()) :: {:ok, map()} | {:error, term()}
  def fetch(targets, opts \\ []) when is_list(targets) do
    targets = targets |> Enum.map(&to_string/1) |> Enum.uniq() |> Enum.filter(&positive_number?/1)

    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      repo_identity = owner <> "/" <> repo
      started_at_ms = System.system_time(:millisecond)

      chunks =
        targets
        |> Enum.map(&target_entry(&1, owner, repo, opts, repo_identity, started_at_ms))
        |> Enum.chunk_every(@targets_per_query)

      if length(chunks) > 1 do
        Logger.warning("Github comment GraphQL batch alias overflow: targets=#{length(targets)} calls=#{length(chunks)}")
      end

      chunks
      |> Enum.reduce_while({:ok, %{}}, fn chunk, {:ok, acc} ->
        reduce_comment_chunk(request_fun, token, owner, repo, chunk, opts, acc)
      end)
    end
  end

  defp reduce_comment_chunk(request_fun, token, owner, repo, chunk, opts, acc) do
    case fetch_target_chunk(request_fun, token, owner, repo, chunk, opts) do
      {:ok, batch} -> {:cont, {:ok, Map.merge(acc, batch)}}
      {:error, reason} -> {:halt, {:error, reason}}
    end
  end

  # DeliveredPullRequest owns exact identity freshness. The review-thread
  # snapshot composes onto that result, or onto the already-known PR number
  # supplied by orchestration when delivery identity is unavailable.
  defp target_entry(target, owner, repo, opts, repo_identity, started_at_ms) do
    entry =
      case DeliveredPullRequest.number_for_target(target, owner, repo, opts) do
        number when is_integer(number) -> %{target: target, pull_request_number: number}
        nil -> branch_target_entry(target, opts)
      end

    snapshot_pr_number = Map.get(entry, :pull_request_number) || known_pull_request_number(target, opts)

    cached_threads =
      case PollSnapshots.review_threads(repo_identity, snapshot_pr_number, opts) do
        {:ok, threads} -> threads
        :miss -> nil
      end

    Map.merge(entry, %{
      cached_threads: cached_threads,
      repo_identity: repo_identity,
      snapshot_pr_number: snapshot_pr_number,
      started_at_ms: started_at_ms
    })
  end

  defp known_pull_request_number(target, opts) do
    case opts |> Keyword.get(:open_pull_requests_by_target, %{}) |> Map.get(target) do
      %{"number" => number} when not is_nil(number) -> number
      # No known PR for this target. The ticket id is *not* a substitute: it
      # would key the snapshot of whichever pull request happens to carry that
      # number. `cached_threads_match?/2` re-checks the number before use, so
      # the wrong key only wasted a lookup, but a nil key cannot be wrong.
      _other -> nil
    end
  end

  defp branch_target_entry(target, opts) do
    case known_branch(target, opts) do
      nil -> %{target: target, branches: guessed_branches(target, opts), known_branch: false}
      branch -> %{target: target, branches: [branch], known_branch: true}
    end
  end

  # GitHub issues carry no branch name (`Issues.normalize_issue/5` sets
  # `branch_name: nil`), so without the title-derived candidate every target
  # whose PR is not already known would guess the legacy `aiur/<id>` branch and
  # miss the real `aiur/<id>-<slug>` one.
  defp guessed_branches(target, opts) do
    title = opts |> Keyword.get(:titles_by_target, %{}) |> Map.get(target)
    legacy = TicketBranch.legacy_branch_name(target)

    case TicketBranch.branch_name(target, title) do
      ^legacy -> [legacy]
      generated -> [generated, legacy]
    end
  end

  defp known_branch(target, opts) do
    branch =
      opts |> Keyword.get(:branch_names_by_target, %{}) |> Map.get(target) ||
        opts |> Keyword.get(:open_pull_requests_by_target, %{}) |> open_pull_request_head_ref(target)

    if is_binary(branch) and branch != "", do: branch, else: nil
  end

  defp open_pull_request_head_ref(%{} = open_pull_requests, target) do
    case Map.get(open_pull_requests, target) do
      %{} = pull_request -> get_in(pull_request, ["head", "ref"])
      _other -> nil
    end
  end

  defp open_pull_request_head_ref(_open_pull_requests, _target), do: nil

  defp fetch_target_chunk(request_fun, token, owner, repo, entries, opts) do
    indexed = Enum.with_index(entries)
    query = Query.build(indexed)
    variables = %{"owner" => owner, "repo" => repo}

    case Access.github_graphql(request_fun, token, query, variables, caller: :comment_poll_batch) do
      {:ok, body} ->
        report_batch_cost(query, variables, body)

        case get_in(body, ["data", "repository"]) do
          %{} = repository ->
            deposit_comment_thread_map(owner, repo, repository)
            {:ok, build_target_batch(indexed, repository, opts)}

          _other ->
            {:error, :comment_poll_batch_missing}
        end

      {:error, reason} ->
        {:error, reason}
    end
  end

  # One debug line per call, so the before/after of any connection-size change
  # is observable without reading the quota ledger. The estimate is the shape
  # cost computed before sending (`Access.estimate_graphql_cost/1`); the measured cost
  # is GitHub's own `rateLimit { cost }` from the response, which the transport
  # injects on every document. A batch call is one document over up to 33
  # targets, so this fires at most once per poll cycle per chunk — not per
  # target, and not per comment.
  defp report_batch_cost(query, variables, body) do
    estimate = Access.estimate_graphql_cost(query)
    measured = Access.reported_graphql_cost(%{body: body})

    Logger.debug(fn ->
      "comment_poll_batch cost report " <>
        "estimated_points=#{estimate.points} estimated_nodes=#{estimate.nodes} " <>
        "measured_points=#{inspect(measured && measured[:cost])} " <>
        "variables=#{inspect(variables)} document=#{query}"
    end)
  end

  # This document parses `reviewThreads { comments { databaseId } }` on every
  # cycle — the same fact a `pull_request_review_comment` webhook delivery pays a
  # GraphQL point to learn (`Aiur.Events.GithubWebhook.ThreadResolver`). Depositing
  # the comment→thread mapping here means the delivery resolves from the store
  # instead (#2326). The nodes are only the ones this document actually included
  # (delivered-number and issueOrPullRequest aliases); a comment's thread is
  # immutable, so a stored mapping never goes stale.
  defp deposit_comment_thread_map(owner, repo, repository) do
    repository
    |> Enum.flat_map(fn {_alias, node} -> batch_threads(node) end)
    |> Enum.each(&deposit_thread_mapping(owner, repo, &1))
  end

  defp batch_threads(%{"reviewThreads" => %{"nodes" => nodes}}) when is_list(nodes), do: nodes
  defp batch_threads(_node), do: []

  defp deposit_thread_mapping(owner, repo, thread) do
    with thread_id when is_binary(thread_id) and thread_id != "" <- Map.get(thread, "id"),
         nodes when is_list(nodes) <- get_in(thread, ["comments", "nodes"]) do
      Enum.each(nodes, &deposit_thread_comment(owner, repo, thread_id, &1))
    else
      _other -> :ok
    end
  end

  defp deposit_thread_comment(owner, repo, thread_id, comment) do
    with database_id when is_integer(database_id) <- Map.get(comment, "databaseId"),
         key when not is_nil(key) <- Access.key(:pr_review_comment_thread, owner, repo, database_id) do
      remember_comment_thread(key, thread_id)
    else
      _other -> :ok
    end
  end

  # The mapping is a constant fact, so a repeat deposit of the same value is
  # declined inside the store's swap rather than re-stamped every cycle.
  defp remember_comment_thread(key, thread_id) do
    Access.update_resource(
      key,
      fn
        ^thread_id -> :unchanged
        _held -> thread_id
      end,
      source: :poll
    )
  end

  defp build_target_batch(indexed, repository, opts) do
    Enum.reduce(indexed, %{}, fn {entry, index}, acc ->
      direct = direct_node(repository, index)

      case pull_request_for_entry(entry, direct, repository, index) do
        {:ok, pull_request} ->
          Map.put(acc, entry.target, target_batch(entry, direct, pull_request, opts))

        :unknown ->
          # The PR lookup was inconclusive (overflowed branch listing or a
          # legacy-branch guess with no match). Leave the target out entirely
          # so the poller falls back to complete REST reads for it.
          acc
      end
    end)
  end

  defp direct_node(repository, index) do
    case Map.get(repository, "target_#{index}") do
      %{} = node -> normalize_issue_or_pull_request(node)
      _other -> %{}
    end
  end

  defp pull_request_for_entry(_entry, %{kind: :pull_request} = direct, _repository, _index), do: {:ok, direct}

  # The delivered number is an identity claim, and this is where GitHub either
  # confirms it or does not. A pull request that has since closed is *not*
  # answered as "no open pull request for this ticket" — a closed one is exactly
  # the state in which a newer one may exist — so the target falls out to the
  # poller's own lookup for this cycle. The next `pull_request` delivery
  # overwrites the store entry with `"state" => "closed"` and the identity stops
  # being offered at all.
  defp pull_request_for_entry(%{pull_request_number: _number} = entry, _direct, repository, index) do
    case Map.get(repository, "delivered_#{index}") do
      %{"headRefName" => _ref} = node ->
        if open_pull_request_node?(node),
          do: {:ok, normalize_pull_request(node, Map.has_key?(node, "reviewThreads"))},
          else: :unknown

      _other ->
        Logger.warning("Github comment GraphQL batch alias missing: target=#{entry.target}")
        :unknown
    end
  end

  defp pull_request_for_entry(entry, _direct, repository, index) do
    connections =
      entry.branches
      |> Enum.with_index()
      |> Enum.map(fn {_branch, candidate} -> Map.get(repository, "branch_#{index}_#{candidate}") end)

    if Enum.all?(connections, &match?(%{"nodes" => nodes} when is_list(nodes), &1)) do
      branch_pull_request_from_candidates(entry, connections)
    else
      Logger.warning("Github comment GraphQL batch alias missing: target=#{entry.target}")
      :unknown
    end
  end

  # The first candidate branch that resolves to an open PR wins; an overflowed
  # connection is inconclusive and must not be trusted.
  defp branch_pull_request_from_candidates(entry, connections) do
    cond do
      Enum.any?(connections, &(get_in(&1, ["pageInfo", "hasNextPage"]) == true)) ->
        Logger.warning("Github comment GraphQL batch overflow: head_ref_pull_requests target=#{entry.target}")
        :unknown

      connection = Enum.find(connections, fn %{"nodes" => nodes} -> nodes != [] end) ->
        branch_pull_request(entry, Map.get(connection, "nodes"))

      true ->
        branch_pull_request(entry, [])
    end
  end

  defp open_pull_request_node?(node), do: node |> Map.get("state") |> to_string() |> String.downcase() == "open"

  defp branch_pull_request(%{known_branch: false}, []), do: :unknown
  defp branch_pull_request(_entry, []), do: {:ok, nil}
  defp branch_pull_request(_entry, [node | _rest]), do: {:ok, normalize_pull_request(node, false)}

  # No `:issue_comments` or `:pr_issue_comments` key is ever emitted now, so the
  # poller's `batch_value/3` answers `:missing` for both and every comment read
  # goes through the conditional REST path. That is the inversion: the priced
  # request is no longer the default and the free one no longer the error
  # handler.
  defp target_batch(entry, _direct, pull_request, opts) do
    batch = %{open_pull_request: pull_request_payload(pull_request)}

    if is_map(pull_request), do: ExecutorSweepPRCache.capture(entry.repo_identity, entry.target, pull_request_payload(pull_request))

    cond do
      cached_threads_match?(entry, pull_request) ->
        Map.put(batch, :review_thread_comments, ReviewThreads.unaddressed_thread_comments(entry.cached_threads, opts))

      not threads_included?(pull_request) ->
        # Identity came from a branch alias, which does not carry threads.
        # Omitting the key is the whole point: an empty list here would read as
        # "this pull request has no unaddressed threads" and silently drop
        # every inline review comment on it.
        batch

      review_threads_overflow?(pull_request) ->
        Logger.warning("Github comment GraphQL batch overflow: review_threads target=#{entry.target}")
        batch

      true ->
        PollSnapshots.put_review_threads(
          entry.repo_identity,
          Map.get(pull_request, "number"),
          Map.get(pull_request, :review_threads, []),
          started_at_ms: entry.started_at_ms
        )

        Map.put(
          batch,
          :review_thread_comments,
          ReviewThreads.unaddressed_thread_comments(Map.get(pull_request, :review_threads, []), opts)
        )
    end
  end

  defp cached_threads_match?(%{cached_threads: threads, snapshot_pr_number: pr_number}, %{} = pull_request) when is_list(threads) do
    to_string(Map.get(pull_request, "number")) == to_string(pr_number)
  end

  defp cached_threads_match?(_entry, _pull_request), do: false

  defp threads_included?(%{threads_included?: true}), do: true
  defp threads_included?(_pull_request), do: false

  # The comments poller reads PR identity (number/head/state) from the
  # open_pull_request value; strip the batch-internal normalization keys.
  defp pull_request_payload(nil), do: nil

  defp pull_request_payload(%{} = pull_request) do
    Map.drop(pull_request, [:kind, :threads_included?, :review_threads, :review_threads_page_info])
  end

  defp normalize_issue_or_pull_request(%{"headRefName" => _} = pull_request),
    do: normalize_pull_request(pull_request, Map.has_key?(pull_request, "reviewThreads"))

  defp normalize_issue_or_pull_request(_issue), do: %{kind: :issue}

  defp normalize_pull_request(pull_request, threads_included?) do
    Map.merge(
      %{
        :kind => :pull_request,
        :threads_included? => threads_included?,
        "number" => Map.get(pull_request, "number"),
        "state" => String.downcase(to_string(Map.get(pull_request, "state", "open"))),
        "head" => %{"ref" => Map.get(pull_request, "headRefName"), "sha" => Map.get(pull_request, "headRefOid")},
        "base" => %{"ref" => Map.get(pull_request, "baseRefName")},
        # The draft flag feeds poll-side draft-to-ready detection (#2707). A
        # scalar on a node the query already selects adds no rate-limit points.
        "draft" => Map.get(pull_request, "isDraft"),
        "body" => Map.get(pull_request, "body"),
        # Review-staleness context for the rework gate (#1756). `reviewDecision`
        # is nil until the first review lands; `head_committed_at` is the commit
        # date of the head commit the reviews are (or are not) talking about.
        # Both stay on the identity field set, so a branch-discovered pull request
        # keeps full review-freshness context and the gate never goes inert
        # because of the comment inversion.
        "review_decision" => Map.get(pull_request, "reviewDecision"),
        "head_committed_at" => ExecutorSweepPRCache.head_committed_at(pull_request),
        review_threads: review_thread_nodes(pull_request),
        review_threads_page_info: review_thread_page_info(pull_request)
      },
      ExecutorSweepPRCache.normalize(pull_request)
    )
  end

  defp review_thread_nodes(pull_request) do
    case Map.get(pull_request, "reviewThreads") do
      %{} = threads -> Map.get(threads, "nodes", [])
      _other -> []
    end
  end

  defp review_thread_page_info(pull_request) do
    case Map.get(pull_request, "reviewThreads") do
      %{} = threads -> Map.get(threads, "pageInfo", %{})
      _other -> %{}
    end
  end

  defp review_threads_overflow?(%{review_threads_page_info: %{} = page_info}),
    do: Map.get(page_info, "hasNextPage") == true

  defp review_threads_overflow?(_pull_request), do: false

  defp positive_number?(target) do
    case Integer.parse(target) do
      {number, ""} when number > 0 -> true
      _ -> false
    end
  end
end

defmodule Aiur.LandingWatch.Observer do
  @moduledoc "Governed GraphQL observation for open PR approval, CI and queue state."

  alias Aiur.GitHub.{Access, Client}
  alias Aiur.LandingWatch.Classifier

  @actions_app_id 15_368

  @spec observe(keyword()) :: {:ok, [map()]} | {:error, term()}
  def observe(opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, prs} <- Client.fetch_open_pull_requests(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      observe_chunks(prs, owner, repo, token, request_fun)
    end
  end

  @doc false
  @spec refresh_queue([map()], keyword()) :: {:ok, [map()]} | {:error, term()}
  def refresh_queue(observations, opts) when is_list(observations) do
    candidates = Enum.filter(observations, &queue_candidate?/1)

    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      observe_chunks(Enum.map(candidates, &Map.get(&1, :rest)), owner, repo, token, request_fun)
    end
  end

  def refresh_queue(_, _), do: {:error, :invalid_queue_observations}

  @doc false
  @spec prs_ahead(map(), keyword()) :: {:ok, [pos_integer()]} | {:error, term()}
  def prs_ahead(%{number: number, merge_queue_entry: %{"position" => position}}, opts)
      when is_integer(number) and is_integer(position) and position > 1 do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, %{"data" => %{"repository" => %{"pullRequest" => %{"mergeQueue" => %{"entries" => %{"nodes" => nodes}}}}}}} <-
           Access.github_graphql(
             Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
             token,
             "query($owner:String!,$repo:String!,$number:Int!,$limit:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$number){mergeQueue{entries(first:$limit){nodes{position pullRequest{number}}}}}}}",
             %{owner: owner, repo: repo, number: number, limit: position - 1},
             caller: "landing_watch_conflict_queue_ahead"
           ) do
      {:ok, nodes |> Enum.filter(&(is_integer(&1["position"]) and &1["position"] < position)) |> Enum.map(&get_in(&1, ["pullRequest", "number"])) |> Enum.filter(&is_integer/1)}
    else
      {:error, _} = error -> error
      _ -> {:error, :invalid_merge_queue_entries}
    end
  end

  def prs_ahead(_, _), do: {:error, :invalid_merge_queue_position}

  @doc false
  @spec current_queue_prs(keyword()) :: {:ok, [pos_integer()]} | {:error, term()}
  def current_queue_prs(opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, %{"data" => %{"repository" => %{"mergeQueue" => %{"entries" => %{"nodes" => nodes, "pageInfo" => %{"hasNextPage" => false}}}}}}} <-
           Access.github_graphql(
             Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
             token,
             "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){mergeQueue{entries(first:100){nodes{position pullRequest{number}} pageInfo{hasNextPage}}}}}",
             %{owner: owner, repo: repo},
             caller: "landing_watch_conflict_queue_snapshot"
           ) do
      {:ok, nodes |> Enum.sort_by(& &1["position"]) |> Enum.map(&get_in(&1, ["pullRequest", "number"])) |> Enum.filter(&is_integer/1)}
    else
      {:error, _} = error -> error
      _ -> {:error, :invalid_merge_queue_entries}
    end
  end

  @doc false
  @spec revalidate_approved_head(pos_integer(), String.t(), keyword()) :: :ok | {:hold, term()} | {:error, term()}
  def revalidate_approved_head(number, expected_head, opts) when is_integer(number) and number > 0 and is_binary(expected_head) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, %{"data" => %{"repository" => %{"pullRequest" => pr}}}} <-
           Access.github_graphql(
             Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
             token,
             "query($owner:String!,$repo:String!,$number:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$number){state isDraft headRefOid reviewDecision mergeable mergeStateStatus autoMergeRequest{enabledAt} mergeQueueEntry { id } reviews(states:APPROVED,last:1){nodes{commit{oid}}}}}}",
             %{owner: owner, repo: repo, number: number},
             caller: "landing_watch_revalidate"
           ),
         true <-
           Map.get(pr, "headRefOid") == expected_head and
             Classifier.approved_at_head?(pr) and
             is_nil(Map.get(pr, "mergeQueueEntry")) and is_nil(Map.get(pr, "autoMergeRequest")) do
      mergeability_verdict(pr)
    else
      {:error, _} = error -> error
      false -> {:error, :approval_or_head_changed}
      _ -> {:error, :invalid_approval_revalidation}
    end
  end

  def revalidate_approved_head(_, _, _), do: {:error, :invalid_approval_revalidation}

  defp mergeability_verdict(%{"mergeable" => "MERGEABLE", "mergeStateStatus" => state}) when state in ["CLEAN", "UNSTABLE"], do: :ok
  defp mergeability_verdict(%{"mergeable" => "CONFLICTING"}), do: {:error, :merge_conflict}
  defp mergeability_verdict(%{"mergeable" => "UNKNOWN"}), do: {:hold, :mergeability_unknown}
  defp mergeability_verdict(_), do: {:error, :mergeability_unavailable}

  defp observe_chunks(prs, owner, repo, token, request_fun) do
    prs
    |> Enum.chunk_every(25)
    |> Enum.reduce_while({:ok, []}, fn chunk, {:ok, acc} -> append_observations(chunk, acc, owner, repo, token, request_fun) end)
  end

  defp append_observations(chunk, acc, owner, repo, token, request_fun) do
    case observe_batch(chunk, owner, repo, token, request_fun) do
      {:ok, observations} -> {:cont, {:ok, acc ++ observations}}
      {:error, reason} -> {:halt, {:error, reason}}
    end
  end

  defp observe_batch([], _owner, _repo, _token, _request_fun), do: {:ok, []}

  defp observe_batch(prs, owner, repo, token, request_fun) do
    if Enum.any?(prs, &(not (is_integer(&1["number"]) and &1["number"] > 0))) do
      {:error, :invalid_pull_request_number}
    else
      observe_valid_batch(prs, owner, repo, token, request_fun)
    end
  end

  defp observe_valid_batch(prs, owner, repo, token, request_fun) do
    aliases = prs |> Enum.with_index() |> Enum.map_join("\n", fn {pr, i} -> "pr_#{i}: pullRequest(number: #{pr["number"]}) { " <> fields() <> " }" end)

    query = "query AiurLandingWatch($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { #{aliases} } }"

    with {:ok, %{"data" => %{"repository" => repository}}} <-
           Access.github_graphql(request_fun, token, query, %{"owner" => owner, "repo" => repo}, caller: "landing_watch_observation"),
         true <- is_map(repository) do
      observations = prs |> Enum.with_index() |> Enum.map(fn {rest, i} -> normalize(rest, Map.get(repository, "pr_#{i}")) end)
      if Enum.all?(observations, &is_map/1), do: {:ok, observations}, else: {:error, :incomplete_landing_observation}
    else
      {:error, _reason} = error -> error
      _ -> {:error, :invalid_landing_observation}
    end
  end

  defp normalize(rest, %{} = pr) do
    commit = pr |> get_in(["commits", "nodes"]) |> List.wrap() |> List.last() || %{}

    %{
      node_id: Map.get(pr, "id"),
      number: Map.get(rest, "number"),
      rest: rest,
      raw: pr,
      head: Map.get(pr, "headRefOid"),
      head_committed_at: get_in(commit, ["commit", "committedDate"]),
      head_parents: (get_in(commit, ["commit", "parents", "nodes"]) || []) |> Enum.map(& &1["oid"]),
      state: Map.get(pr, "state"),
      ci_rollup: get_in(commit, ["commit", "statusCheckRollup", "state"]),
      base: Map.get(pr, "baseRefName"),
      base_oid: Map.get(pr, "baseRefOid"),
      draft?: Map.get(pr, "isDraft"),
      review_decision: Map.get(pr, "reviewDecision"),
      reviews: get_in(pr, ["reviews", "nodes"]),
      mergeable: Map.get(pr, "mergeable"),
      merge_state_status: Map.get(pr, "mergeStateStatus"),
      merge_queue_entry: Map.get(pr, "mergeQueueEntry"),
      auto_merge_request: Map.get(pr, "autoMergeRequest")
    }
  end

  defp normalize(_rest, _pr), do: nil

  defp queue_candidate?(%{merge_queue_entry: entry}) when is_map(entry), do: true

  defp queue_candidate?(%{raw: raw}), do: Classifier.approved_at_head?(raw)
  defp queue_candidate?(_), do: false

  @doc false
  @spec actions_check_suites(String.t(), keyword()) :: {:ok, [String.t()]} | {:error, term()}
  def actions_check_suites(group, opts) do
    parse_repo = Keyword.get(opts, :parse_repo_fun, &Access.parse_repo/0)

    with true <- Regex.match?(~r/\A[0-9a-f]{40}\z/, group),
         {:ok, {owner, repo}} <- parse_repo.(),
         {:ok, token} <- Access.require_token(opts) do
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Keyword.get(opts, :base_url, Access.base_url())}/repos/#{owner}/#{repo}/commits/#{group}/check-suites?app_id=#{@actions_app_id}&per_page=100"
      check_suite_response(request.(%{method: :get, url: url, token: token, caller: "landing_watch_queue_head_suites"}))
    else
      false -> {:error, :invalid_merge_group_sha}
      {:error, _} = error -> error
    end
  end

  defp check_suite_response({:ok, %{status: 200, body: %{"total_count" => count, "check_suites" => suites}}})
       when is_list(suites) and count == length(suites) do
    if Enum.all?(suites, &match?(%{"app" => %{"slug" => "github-actions"}, "status" => status} when is_binary(status), &1)) do
      {:ok, suites |> Enum.map(& &1["status"]) |> Enum.uniq() |> Enum.sort()}
    else
      {:error, :invalid_actions_check_suites}
    end
  end

  defp check_suite_response({:error, _} = error), do: error
  defp check_suite_response(_), do: {:error, :unconfirmed_actions_check_suites}

  defp fields do
    "number id state headRefOid baseRefName baseRefOid isDraft reviewDecision mergeable " <>
      "mergeStateStatus autoMergeRequest { enabledAt } mergeQueueEntry { id state position enqueuedAt headCommit { oid committedDate } pullRequest { id number headRefOid } } " <>
      "reviews(states: APPROVED, last: 1) { nodes { commit { oid } } } " <>
      "commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state } parents(first: 2) { nodes { oid } } } } }"
  end
end

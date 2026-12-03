defmodule Aiur.Events.GithubCIPoller.StaleBase do
  @moduledoc false

  alias Aiur.GitHub.{CIRecovery, Client}
  alias Aiur.{MainWatch, MergePolicy, ReviewPolicy}
  alias Aiur.Events.GithubCIPoller.RecoverySafety

  @spec hold_for_watcher?(map(), keyword()) :: boolean()
  def hold_for_watcher?(%{decision: :failed, draft?: false, merge_queue_entry: nil, head_sha: head} = result, opts)
      when is_binary(head) do
    observation = %{head: head, number: result.pr_number, base: Aiur.Config.base_branch(opts), base_oid: result[:base_sha]}

    Aiur.Config.booted_instance_role() == "primary" and approval_candidate?(result, opts) and
      proven?(observation, result.failures, opts) and approval_confirmed?(result, opts)
  end

  def hold_for_watcher?(_result, _opts), do: false

  defp approval_candidate?(%{review_decision: "APPROVED", approved_review_head_sha: head, head_sha: head}, _opts), do: true

  defp approval_candidate?(%{review_decision: decision, head_sha: head} = result, opts) when decision in [nil, "", "REVIEW_REQUIRED"] do
    ReviewPolicy.reviewed_head(result[:pr_body]) == head and is_map(agent_review(opts))
  end

  defp approval_candidate?(_result, _opts), do: false

  defp approval_confirmed?(%{review_decision: "APPROVED"}, _opts), do: true

  defp approval_confirmed?(%{pr_number: number, head_sha: head}, opts) do
    with %{always_human_paths: protected} <- agent_review(opts),
         {:ok, %{"state" => "open", "draft" => false, "head" => %{"sha" => ^head}} = pr} <- CIRecovery.read("/pulls/#{number}", opts),
         {:ok, paths} <- Client.fetch_pull_request_changed_paths(number, Keyword.put(opts, :freshness, :strict)),
         false <- MergePolicy.any_path_matches?(protected, paths),
         {:ok, reviews, _etag} <- Client.fetch_pull_request_reviews(number, opts) do
      is_nil(ReviewPolicy.evidence_error(pr, head, Enum.filter(reviews, &(&1["state"] == "COMMENTED"))))
    else
      _ -> false
    end
  end

  defp agent_review(opts), do: Keyword.get_lazy(opts, :agent_review, &ReviewPolicy.current_agent_review/0)

  @doc "Each required failure ran against an older base and passes on the exact current base."
  @spec proven?(map(), [map()], keyword()) :: boolean()
  def proven?(%{base_oid: base} = observation, [_ | _] = failures, opts) when is_binary(base) and base != "" do
    history = Keyword.get(opts, :main_history_fun, &history/0).()
    run_ids = failures |> Enum.map(&RecoverySafety.run_id(&1[:url])) |> Enum.uniq()

    nil not in run_ids and green?(history, base, failures) and older_runs?(run_ids, observation, opts)
  end

  def proven?(_, _, _), do: false

  defp green?(history, base, failures) do
    case Enum.find(history, &(&1[:sha] == base)) do
      %{failed_workflow: false, checks: [_ | _] = checks} ->
        passed = MapSet.new(for %{name: name, conclusion: "success"} <- checks, do: name)

        Enum.all?(checks, &(&1.conclusion in ["success", "neutral", "skipped"])) and
          Enum.all?(failures, &(&1[:kind] == "check_run" and &1[:result] == "failure" and MapSet.member?(passed, &1.name)))

      _ ->
        false
    end
  end

  defp older_runs?(run_ids, observation, opts) do
    read = Keyword.get(opts, :stale_base_read_fun, &CIRecovery.read/2)
    opts = Keyword.put(opts, :caller, "landing_watch_stale_base")

    bases = Enum.map(run_ids, &run_base(read, &1, observation, opts))
    nil not in bases and Enum.all?(Enum.uniq(bases), &older_base?(read, &1, observation.base_oid, opts))
  end

  defp run_base(read, run_id, %{number: number, head: head, base: branch}, opts) do
    with {:ok, %{"event" => "pull_request", "head_sha" => ^head, "pull_requests" => prs}} when is_list(prs) <- read.("/actions/runs/#{run_id}", opts) do
      Enum.find_value(prs, fn
        %{"number" => ^number, "base" => %{"ref" => ^branch, "sha" => sha}} -> sha
        _ -> nil
      end)
    else
      _ -> nil
    end
  end

  defp older_base?(read, old, base, opts) do
    old != base and valid_sha?(old) and valid_sha?(base) and
      match?({:ok, %{"status" => "ahead"}}, read.("/compare/#{old}...#{base}?per_page=1", opts))
  end

  defp valid_sha?(sha), do: is_binary(sha) and Regex.match?(~r/\A[0-9a-f]{40}\z/, sha)
  defp history, do: Map.get(MainWatch.state(), :history, [])
end

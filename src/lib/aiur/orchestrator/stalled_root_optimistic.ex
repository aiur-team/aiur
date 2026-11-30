defmodule Aiur.Orchestrator.StalledRootOptimistic do
  @moduledoc "Reads parked dependents still stranded after the optimistic guard observed a merge."

  alias Aiur.{Config, Issue}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.IssueSync.MissingLabels
  alias Aiur.Orchestrator.OptimisticLedger
  alias Aiur.Orchestrator.StalledRootDecisions
  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.TrackerTasks

  @spec roots(State.t(), [Issue.t()], keyword()) :: {:ok, [map()]} | {:error, term()}
  def roots(state, issues, opts \\ []) do
    read = Keyword.get(opts, :guard_records, &OptimisticLedger.guard_records/0)

    with {:ok, records} <- read.() do
      by_ticket = Map.new(issues, &{&1.identifier, &1})
      now = Keyword.get_lazy(opts, :now_ms, fn -> System.system_time(:millisecond) end)
      impacts = collect_impacts(records, state, by_ticket, now)
      {:ok, group_roots(impacts, by_ticket, opts)}
    end
  end

  defp collect_impacts(records, state, by_ticket, now) do
    terminal = DispatchPolicy.terminal_state_set()

    for %{"status" => "parked", "ticket" => ticket, "blockers" => blockers} <- records,
        issue = by_ticket[ticket],
        still_parked?(state, issue, terminal),
        blocker <- blockers,
        processed_merge?(blocker, now),
        do: {blocker["id"], blocker["pr_number"], issue.id, recovery_pending?(state, ticket)}
  end

  defp still_parked?(state, issue, terminal) do
    Issue.parked?(issue) and
      not DispatchPolicy.terminal_issue_state?(issue.state, terminal) and
      not independent_hold?(issue) and
      not State.live_active_running_entry?(state.running[issue.id])
  end

  defp independent_hold?(issue) do
    Issue.paused?(issue) or Issue.executor_owner(issue) != nil or MissingLabels.parked_marker?(%{issue | labels: issue.labels || []})
  end

  defp recovery_pending?(state, ticket) do
    TrackerTasks.running?(state, {:optimistic_recovery, ticket}) or TrackerTasks.running?(state, {:optimistic_recovery_finish, ticket})
  end

  # A merge receipt alone can arrive before the guard has had its first chance
  # to release the park. Wait for evidence that it already processed the merge.
  defp processed_merge?(%{"park_complete" => true, "merged_at_ms" => at} = blocker, now) when is_integer(at) and at <= now do
    blocker["merged_notice_emitted"] == true or match?(%{"confirmed?" => true, "pr_merged" => true}, blocker["guard_observation"])
  end

  defp processed_merge?(_blocker, _now), do: false

  defp group_roots([], _by_ticket, _opts), do: []

  defp group_roots(impacts, by_ticket, opts) do
    repo = Keyword.get_lazy(opts, :repository, &local_repo/0)

    impacts
    |> Enum.group_by(&elem(&1, 0))
    |> Enum.map(fn {ticket, rows} -> root(ticket, by_ticket[ticket], rows, repo) end)
  end

  defp root(ticket, issue, rows, repo) do
    id = if(issue, do: issue.id, else: ticket)
    url = if(issue && issue.url, do: issue.url, else: issue_url(repo, ticket))
    dependent_ids = MapSet.new(rows, &elem(&1, 2))

    %{
      id: id,
      key: StalledRootDecisions.root_key(%{id: id, url: url}),
      identifier: ticket,
      url: url,
      state: if(issue, do: issue.state, else: "unknown"),
      labels: if(issue, do: issue.labels || [], else: []),
      cross_repo?: false,
      held_count: MapSet.size(dependent_ids),
      feature_tickets: 0,
      pr_number: Enum.find_value(rows, &elem(&1, 1)),
      pr_state: "merged",
      pr_stage: :pr_merged,
      optimistic_park?: true,
      recovery_pending?: Enum.all?(rows, &elem(&1, 3)),
      dependent_ids: dependent_ids
    }
  end

  defp issue_url(repo, ticket) when is_binary(repo), do: "https://github.com/#{repo}/issues/#{ticket}"
  defp issue_url(_repo, _ticket), do: nil

  defp local_repo do
    with "github" <- Config.tracker_kind(), {:ok, {owner, repo}} <- GitHubConfig.configured_repo() do
      "#{owner}/#{repo}"
    else
      _ -> nil
    end
  end
end

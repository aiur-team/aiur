defmodule Aiur.Orchestrator.StalledRootDecisions do
  @moduledoc "Records one recovery Command for each stalled prerequisite."

  require Logger

  alias Aiur.{DecisionStore, Issue}
  alias Aiur.Orchestrator.Dispatcher.Budgets
  alias Aiur.Orchestrator.{DispatchPolicy, State, TrackerTasks}

  @kind "stalled_root"

  @options [
    %{id: "retry", label: "Retry", description: "Restore dispatchability and retry the root. For a lifetime latch, reset its dispatch budget first."},
    %{id: "replan", label: "Re-plan", description: "Revise the root and its prerequisites so the held tickets have a viable path."},
    %{id: "split", label: "Split", description: "Move the blocking work into smaller tickets and update the dependency links."},
    %{id: "remove_edge", label: "Remove edge", description: "Remove a dependency link after confirming the dependent can proceed independently."},
    %{id: "close", label: "Close", description: "Close the root if the work is obsolete and reconcile its dependent tickets."}
  ]

  @spec observe(State.t(), [map()], [Issue.t()], GenServer.server()) :: State.t()
  def observe(state, roots, issues, store) do
    by_id = Map.new(issues, &{&1.id, &1})
    roots = Enum.filter(roots, &(&1.held_count > 0))
    roots = roots ++ uncounted_latches(state, roots, by_id)

    stalled =
      Enum.flat_map(roots, fn root ->
        issue = if root.cross_repo?, do: nil, else: Map.get(by_id, root.id)

        case stall_reason(state, root, issue) do
          nil -> []
          reason -> [{root, reason}]
        end
      end)

    if stalled == [] or TrackerTasks.running?(state, :stalled_root_decisions) do
      state
    else
      TrackerTasks.run(state, :stalled_root_decisions, fn -> persist_stalled(stalled, store) end, fn current, _ -> current end)
    end
  end

  defp persist_stalled(stalled, store), do: Enum.each(stalled, fn {root, reason} -> submit(root, reason, store) end)

  @spec lifetime_latched(State.t(), Issue.t()) :: State.t()
  def lifetime_latched(state, issue) do
    root = Enum.find(state.feature_supply[:held_roots] || [], &(&1.id == issue.id and not &1.cross_repo?))

    root = if root && root.held_count > 0, do: root, else: uncounted_root(issue)

    TrackerTasks.chain(state, :stalled_root_decisions, fn -> submit(root, :lifetime_latch, DecisionStore) end, fn current, _ -> current end)
  end

  defp uncounted_latches(state, roots, by_id) do
    counted = roots |> Enum.reject(& &1.cross_repo?) |> MapSet.new(& &1.id)

    for {id, %{tripped: :lifetime}} <- Budgets.thrash_budget(state),
        issue = by_id[id],
        not DispatchPolicy.terminal_issue_state?(issue.state, DispatchPolicy.terminal_state_set()),
        not MapSet.member?(counted, id),
        do: uncounted_root(issue)
  end

  defp uncounted_root(issue) do
    %{id: issue.id, key: root_key(issue), identifier: issue.identifier, url: issue.url, held_count: nil, cross_repo?: false}
  end

  @spec root_key(map()) :: {String.t() | nil, String.t()}
  def root_key(%{id: id} = root) do
    {Map.get(root, :repository) || repository_from_url(Map.get(root, :url)), id}
  end

  defp repository_from_url(url) when is_binary(url) do
    case URI.parse(url) do
      %URI{host: "github.com", path: path} when is_binary(path) ->
        case String.split(path, "/", trim: true) do
          [owner, repo, "issues", _number] -> String.downcase("#{owner}/#{repo}")
          _ -> nil
        end

      _ ->
        nil
    end
  end

  defp repository_from_url(_), do: nil

  defp stall_reason(_state, %{cross_repo?: true}, _issue), do: :cross_repo

  defp stall_reason(state, root, nil), do: local_stall_reason(state, root, root.state, root.labels)
  defp stall_reason(state, root, issue), do: local_stall_reason(state, root, issue.state, issue.labels)

  defp local_stall_reason(state, root, tracker_state, labels) do
    status = DispatchPolicy.state_slug(tracker_state)

    cond do
      get_in(Budgets.thrash_budget(state), [root.id, :tripped]) == :lifetime -> :lifetime_latch
      recovery_in_flight?(state, root.id) -> nil
      status == "error" -> :error
      status == "needs-triage" or triage_label?(labels) -> :needs_triage
      stalled_draft?(state, root, status) -> :draft
      true -> nil
    end
  end

  defp triage_label?(labels), do: "needs-triage" in (labels || [])

  defp recovery_in_flight?(state, id) do
    State.live_active_running_entry?(state.running[id]) or Map.has_key?(state.auto_resume, id) or Map.has_key?(state.retry_attempts, id)
  end

  defp stalled_draft?(state, root, status) do
    (status == "draft" and root.pr_state != "open") or
      (status == "ci-wait" and MapSet.member?(state.ci_lifecycle[:ci_wait_draft_alerts] || MapSet.new(), root.identifier))
  end

  defp submit(root, reason, store) do
    payload = %{
      source_id: "stalled-root:" <> encode_key(root.key),
      kind: @kind,
      blocking: false,
      urgency: :high,
      question: "How should #{root.identifier} recover?",
      context: %{short_summary: "#{describe(reason)} #{impact(root.held_count)}"},
      options: @options,
      recommendation: %{option_id: "replan", reason: "Check the cause and give the root a viable next transition."},
      consequence_of_delay: "The dependency remains in place until recovery or a tracker change. Record the plan here and apply it through the existing controls."
    }

    opts = [ticket: Map.take(root, [:identifier, :url]), reconcile_stalled_root: if(root.held_count, do: :update, else: :create)]

    case DecisionStore.request(payload, opts, store) do
      {:ok, _} -> :ok
      {:error, reason} -> Logger.warning("Stalled-root Command could not be saved for #{root.identifier}: #{inspect(reason)}")
    end
  catch
    :exit, reason -> Logger.warning("Stalled-root Command store unavailable for #{root.identifier}: #{inspect(reason)}")
  end

  defp impact(nil), do: "Dependent count is unavailable."
  defp impact(count), do: "Holds #{count} dependent ticket(s)."

  defp encode_key(key), do: key |> :erlang.term_to_binary() |> then(&:crypto.hash(:sha256, &1)) |> Base.encode16(case: :lower)

  defp describe(:lifetime_latch), do: "The root reached its lifetime dispatch limit."
  defp describe(:error), do: "The root is in error with no scheduled recovery."
  defp describe(:needs_triage), do: "The root is parked for triage."
  defp describe(:cross_repo), do: "The root is in another repository and cannot progress in this run."
  defp describe(:draft), do: "The root is waiting without a viable pull request handoff."
end

defmodule Aiur.Orchestrator.DispatchPolicy.Overlap do
  @moduledoc "Reads the overlap scanner's cached admission evidence."

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.{Config, Issue}
  alias Aiur.Project.Table

  @max_age_ms 600_000

  @spec dispatch_decision(Issue.t(), map()) :: :dispatch | {:skip, :overlap_hot_path | :overlap_unavailable}
  def dispatch_decision(issue, running) do
    case Config.settings!().agent.overlap_hot_paths do
      [] -> :dispatch
      hot_paths -> check_snapshot(issue, running, hot_paths)
    end
  end

  defp check_snapshot(issue, running, hot_paths) do
    now = System.system_time(:millisecond)

    with table when not is_nil(table) <- Table.ref(OverlapPrompt),
         [{:snapshot, %{observed_at: at, admission: decisions, hot_paths: ^hot_paths}}] <- :ets.lookup(table, :snapshot),
         true <- at >= now - @max_age_ms and at <= now + 30_000,
         %{"tickets" => tickets, "remote_groups" => remote_groups, "remote_running" => remote_running, "remote_incomplete" => false} <- decisions,
         true <- is_list(remote_groups) and is_boolean(remote_running),
         {:ok, candidate} <- decision_for(tickets, issue),
         {:ok, groups, local_running} <- running_groups(tickets, issue, running, MapSet.new(remote_groups)),
         false <- candidate["incomplete"] and (local_running or remote_running) do
      if MapSet.disjoint?(MapSet.new(candidate["groups"]), groups), do: :dispatch, else: {:skip, :overlap_hot_path}
    else
      _ -> {:skip, :overlap_unavailable}
    end
  rescue
    ArgumentError -> {:skip, :overlap_unavailable}
  end

  defp running_groups(decisions, issue, running, remote_groups) do
    running
    |> Map.delete(issue.id)
    |> Enum.reduce_while({:ok, remote_groups, false}, fn
      {_id, %{issue: %Issue{} = other}}, {:ok, groups, _} ->
        case decision_for(decisions, other) do
          {:ok, %{"incomplete" => false, "groups" => other_groups}} -> {:cont, {:ok, MapSet.union(groups, MapSet.new(other_groups)), true}}
          _ -> {:halt, :error}
        end

      _, _ ->
        {:halt, :error}
    end)
  end

  defp decision_for(decisions, issue) when is_map(decisions) do
    with identifier when is_binary(identifier) <- issue.identifier,
         %{"fingerprint" => digest, "groups" => groups, "incomplete" => incomplete} = decision when is_list(groups) and is_boolean(incomplete) <- decisions[identifier],
         true <- digest == OverlapPrompt.fingerprint(issue) do
      {:ok, decision}
    else
      _ -> :error
    end
  end

  defp decision_for(_, _), do: :error
end

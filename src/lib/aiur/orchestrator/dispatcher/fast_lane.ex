defmodule Aiur.Orchestrator.Dispatcher.FastLane do
  @moduledoc false

  require Logger

  alias Aiur.{Config, Issue, WorkflowEngine}
  alias Aiur.Orchestrator.{Slots, State}

  @spec admit(Issue.t(), State.t()) :: {:ok, Issue.t()} | {:held, {:fast_lane_share, non_neg_integer(), pos_integer()}}
  def admit(%Issue{optimistic_start: start} = issue, _state) when not is_nil(start), do: {:ok, %{issue | expedite_work: nil}}

  def admit(%Issue{expedite_work: work} = issue, state) when is_binary(work) do
    share = Config.settings!().build_queue.fast_lane_slot_share

    if share == 0 do
      {:ok, %{issue | expedite_work: nil}}
    else
      cap = max(1, floor(share * Slots.effective_concurrent_agent_limit(state)))
      occupied = Enum.count(state.running, fn {id, entry} -> id != issue.id and occupies_lane?(entry) end)
      if occupied < cap, do: {:ok, issue}, else: {:held, {:fast_lane_share, occupied, cap}}
    end
  end

  def admit(issue, _state), do: {:ok, issue}

  @spec prepare_worker(Issue.t(), GenServer.server()) :: Issue.t()
  def prepare_worker(%Issue{expedite_work: work} = issue, orchestrator) when is_binary(work) do
    case WorkflowEngine.record_expedite(issue) do
      :ok ->
        issue

      {:error, reason} ->
        Logger.warning("Expedite record unavailable for ticket #{issue.identifier}: #{inspect(reason)}")
        GenServer.cast(orchestrator, {:fast_lane_demoted, issue.id})
        %{issue | expedite_work: nil}
    end
  end

  def prepare_worker(issue, _orchestrator), do: issue

  @spec demote(map(), String.t()) :: map()
  def demote(running, id) do
    case running do
      %{^id => %{fast_lane: true, issue: %Issue{} = issue} = entry} ->
        Map.put(running, id, %{entry | fast_lane: false, issue: %{issue | expedite_work: nil}})

      _ ->
        running
    end
  end

  # Paused workers can wake in place, so they keep their lane admission.
  defp occupies_lane?(%{fast_lane: true} = entry), do: State.active_running_entry?(entry) or State.paused_running_entry?(entry)
  defp occupies_lane?(_entry), do: false
end

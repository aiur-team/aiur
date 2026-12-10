defmodule Aiur.BuildQueue.Writes do
  @moduledoc "Runs the writer against the queue server's state, within a per-pass wait budget."
  alias Aiur.BuildQueue.{AttentionHealth, Clear, Settings, Writer}

  @wait_ms 400

  @spec run(map(), list(), map()) :: map()
  def run(state, actions, observations) do
    result = state |> context(observations) |> Writer.run(actions, state.writer) |> Clear.finish()
    apply_result(state, result, actions)
  end

  @doc "Finishes the detached write with its task result."
  @spec complete(map(), term()) :: map()
  # A broken store keeps its status and retry schedule; the intent is resolved from labels at recovery.
  def complete(%{status: :store_unavailable} = state, _outcome), do: %{state | writer: %{state.writer | in_flight: nil}}

  def complete(state, outcome) do
    result = state |> context(state.observations) |> Writer.complete(state.writer, outcome) |> Clear.finish()
    apply_result(state, result, [])
  end

  @doc "Kills a detached write that outlived its timeout; its monitor then reports the exit."
  @spec timeout(map(), reference()) :: map()
  def timeout(%{writer: %{in_flight: %{ref: ref, pid: pid}}} = state, ref) do
    Process.exit(pid, :kill)
    state
  end

  def timeout(state, _ref), do: state

  defp context(state, observations) do
    prefix = state.settings.tracker.github.label_prefix

    Map.merge(state, %{
      observations: observations,
      marker: "#{prefix}:queued",
      todo: "#{prefix}:todo",
      max_writes: state.settings.build_queue.max_writes_per_minute,
      observation_max_age_ms: Settings.observation_max_age_ms(state.settings),
      write_deadline: System.monotonic_time(:millisecond) + @wait_ms
    })
  end

  defp apply_result(state, result, actions) do
    status = if result.status == :paced, do: :running, else: result.status
    ages = Map.new(result.document.intents, &{&1.id, Map.get(state.intent_reconciles, &1.id, state.reconciles)})

    AttentionHealth.store(%{
      state
      | document: result.document,
        writer: result.writer,
        write_results: result.write_results,
        status: status,
        actions: actions ++ result.write_attentions,
        intent_reconciles: ages,
        cleared: Map.get(result, :cleared, state.cleared)
    })
  end
end

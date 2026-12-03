defmodule Aiur.BuildQueue.Boot do
  @moduledoc false
  require Logger

  alias Aiur.BuildQueue.{Attention, AttentionHealth, Hints, Planner, PlannerPolicy, Readiness, Recovery, WriteProtocol, Writer}

  @spec initialize(map(), term(), (map() -> map())) :: map()
  def initialize(state, {:error, :unsupported}, _start), do: %{state | status: :unsupported_tracker}

  def initialize(state, _probe, start) do
    Hints.create_table()

    # Safe ETF decoding needs the producer atoms present before store recovery.
    Enum.each([Planner, PlannerPolicy, Readiness, Attention, Recovery, WriteProtocol, Aiur.GitHub.IssueState], &Code.ensure_loaded!/1)
    reload(state, start, :boot)
  end

  @spec reload(map(), (map() -> map()), :boot | :timer | :manual) :: map()
  def reload(state, start, trigger) do
    case state.store.load() do
      {:ok, document} ->
        Phoenix.PubSub.subscribe(Aiur.PubSub, state.open_issues_topic)
        start.(%{state | status: :running, document: document, phase: :awaiting_first_observation, pending: nil, writer: Writer.new(), store_retry: nil})

      {:error, reason} ->
        reason = diagnostic(reason)
        if trigger == :boot, do: Logger.error("Build queue store unavailable: #{inspect(reason)}")
        %{state | status: :store_unavailable, store_retry: retry(state, reason, trigger)}
    end
    |> AttentionHealth.store()
  end

  # A JSON decode error carries the complete queue file in its data field.
  defp diagnostic({:read_failed, %Jason.DecodeError{position: position}}), do: {:read_failed, {:invalid_json, position}}
  defp diagnostic(reason), do: reason

  defp retry(%{store_retry: nil}, _reason, :manual), do: nil
  defp retry(state, reason, :manual), do: %{state.store_retry | reason: reason}

  defp retry(state, reason, _trigger) do
    delay = if state.store_retry, do: min(2 * state.store_retry.delay, 60_000), else: 1_000
    token = make_ref()
    at = DateTime.from_unix!(state.clock.() + delay, :millisecond)
    state.schedule.(self(), {:retry_store, token}, delay)
    %{token: token, delay: delay, at: at, reason: reason}
  end
end

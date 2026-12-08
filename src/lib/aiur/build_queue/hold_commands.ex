defmodule Aiur.BuildQueue.HoldCommands do
  @moduledoc false
  alias Aiur.BuildQueue.{AttentionHealth, Bookkeeping, Events, Offload, Reconcile}

  @doc "Applies a hold or release; `:saved` asks the owner for a reconciliation."
  @spec run(map(), :hold | :release, String.t()) :: {:saved | :unchanged, term(), map()}
  def run(state, :hold, target) do
    with {:ok, document} <- Bookkeeping.hold(state.document, target),
         :ok <- state.store.save(document) do
      Events.saved(state.document, document)
      Reconcile.write_hints(state.projections, state.holds, document, state.settings, state.observations)
      {:saved, :ok, %{state | document: document}}
    else
      error -> failed(state, error)
    end
  end

  def run(state, :release, target) do
    observations = state |> Offload.with_snapshot() |> Reconcile.observations()

    with {:ok, document, unobserved} <- Bookkeeping.release(state.document, target, observations, state.clock.(), "#{state.settings.tracker.github.label_prefix}:todo"),
         :ok <- state.store.save(document) do
      Events.saved(state.document, document)
      released = for item <- state.document.items, item.issue_id == target or item.queue_id == target, do: item.issue_id
      result = if unobserved == [], do: :ok, else: {:ok, unobserved}
      {:saved, result, %{state | document: document, holds: MapSet.difference(state.holds, MapSet.new(released))}}
    else
      error -> failed(state, error)
    end
  end

  defp failed(state, {:error, :not_found} = error), do: {:unchanged, error, state}
  defp failed(state, {:error, reason}), do: {:unchanged, {:error, reason}, AttentionHealth.store(%{state | status: :store_unavailable})}
end

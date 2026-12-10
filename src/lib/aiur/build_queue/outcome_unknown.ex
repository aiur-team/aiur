defmodule Aiur.BuildQueue.OutcomeUnknown do
  @moduledoc "Says whether a timed-out queue write had already reached the store."

  @spec reason(term(), module()) :: :outcome_unknown | {:outcome_unknown, :saved | :not_saved}
  def reason({:mutate, {:add, ids, _opts}}, store), do: check(store, fn members -> Enum.all?(ids, &(&1 in members)) end)
  def reason({:mutate, {:remove, id}}, store), do: check(store, &(id not in &1))
  def reason(_command, _store), do: :outcome_unknown

  @spec unknown?(term()) :: boolean()
  def unknown?(:outcome_unknown), do: true
  def unknown?({:outcome_unknown, _saved}), do: true
  def unknown?(_), do: false

  @spec message(:saved | :not_saved) :: String.t()
  def message(:saved), do: "outcome unknown, but the queue store saved the change; the marker write is pending (see aiur queue show)"
  def message(:not_saved), do: "outcome unknown and the queue store has not saved the change yet; run aiur queue show before retrying"

  defp check(store, applied?) do
    case store.load() do
      {:ok, document} -> {:outcome_unknown, if(applied?.(Enum.map(document.items, & &1.issue_id)), do: :saved, else: :not_saved)}
      _ -> :outcome_unknown
    end
  end
end

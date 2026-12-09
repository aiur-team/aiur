defmodule Aiur.AgentRunner.LastHandoffError do
  @moduledoc """
  Remembers the latest refused handoff per ticket so the empty-dispatch breaker can name it (#8831).

  Kept in a public ETS table: refused handoffs are the hot loop the breaker exists for, and a
  `:persistent_term` update would force a global GC on each one.
  """

  use GenServer

  @table :aiur_last_handoff_error

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(_opts \\ []), do: GenServer.start_link(__MODULE__, :ok, name: __MODULE__)

  @impl true
  def init(:ok) do
    :ets.new(@table, [:set, :public, :named_table, read_concurrency: true])
    {:ok, %{}}
  end

  @spec note(String.t(), term()) :: :ok
  def note(identifier, reason) when is_binary(identifier) do
    ensure_table()
    :ets.insert(@table, {identifier, describe(reason)})
    :ok
  end

  @doc "True exactly once per key; lets callers raise one attention per distinct condition."
  @spec first?(term()) :: boolean()
  def first?(key) do
    ensure_table()
    :ets.insert_new(@table, {{:seen, key}, true})
  end

  @spec fetch(String.t()) :: String.t()
  def fetch(identifier) do
    ensure_table()

    case :ets.lookup(@table, identifier) do
      [{_identifier, text}] -> text
      [] -> "none recorded"
    end
  end

  # The table owner is supervised in production; elsewhere start it on first use.
  defp ensure_table do
    if :ets.whereis(@table) == :undefined, do: GenServer.start(__MODULE__, :ok, name: __MODULE__)
    :ok
  end

  defp describe({_reason, message}) when is_binary(message), do: message
  defp describe(reason), do: inspect(reason)
end

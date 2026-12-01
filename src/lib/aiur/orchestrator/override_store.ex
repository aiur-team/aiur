defmodule Aiur.Orchestrator.OverrideStore do
  @moduledoc false

  alias Aiur.{Commands, Decision, DecisionStore}

  @timeout 1_000

  @spec list(GenServer.server()) :: {:ok, [Decision.t()]} | {:error, term()}
  def list(store) do
    {:ok, DecisionStore.list(store, @timeout)}
  catch
    :exit, reason -> {:error, {:store_unavailable, reason}}
  end

  @spec lookup(String.t(), GenServer.server()) :: {:ok, Decision.t()} | {:error, term()}
  def lookup(id, store) do
    case GenServer.call(store, {:retained_lookup, id}, @timeout) do
      {:ok, %{decision: %Decision{} = decision}} -> {:ok, decision}
      {:ok, %{decision: nil}} -> {:error, :not_found}
      {:error, _} = error -> error
      _ -> {:error, :store_unavailable}
    end
  catch
    :exit, reason -> {:error, {:store_unavailable, reason}}
  end

  @spec record_fact(String.t(), atom(), map(), GenServer.server()) :: :ok | {:error, term()}
  def record_fact(id, type, data, store) do
    case Commands.record_command_fact(id, type, data, server: store, timeout: @timeout) do
      {:ok, _} -> :ok
      {:error, _} = error -> error
    end
  catch
    :exit, reason -> {:error, {:store_unavailable, reason}}
  end

  @spec request(map(), keyword(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def request(payload, opts, store) do
    Commands.request(payload, opts, store, @timeout)
  catch
    :exit, reason -> {:error, {:store_unavailable, reason}}
  end
end

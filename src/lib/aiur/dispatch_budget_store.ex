defmodule Aiur.DispatchBudgetStore do
  @moduledoc false

  require Logger

  alias Aiur.Config.Paths
  alias Aiur.{FileSnapshotCache, JsonStore}

  @spec lifetime(String.t()) :: {:ok, non_neg_integer()} | {:error, term()}
  def lifetime(issue_id) when is_binary(issue_id) do
    with {:ok, lifetimes} <- read_lifetimes() do
      case Map.get(lifetimes, issue_id, 0) do
        value when is_integer(value) and value >= 0 -> {:ok, value}
        _other -> {:error, :invalid_lifetime}
      end
    end
  end

  @spec put_lifetime(String.t(), non_neg_integer()) :: :ok | {:error, term()}
  def put_lifetime(issue_id, lifetime)
      when is_binary(issue_id) and is_integer(lifetime) and lifetime >= 0 do
    case fresh_lifetimes() do
      {:ok, lifetimes} ->
        write_lifetimes!(Map.put(lifetimes, issue_id, lifetime))

      {:error, reason} = error ->
        Logger.error("Dispatch budget store read before write failed: #{inspect(reason)}")
        error
    end
  rescue
    error ->
      Logger.error("Dispatch budget store write failed: #{Exception.message(error)}")
      {:error, error}
  end

  @doc "Reads the whole lifetime map (issue_id => count)."
  @spec lifetimes() :: {:ok, %{String.t() => non_neg_integer()}} | {:error, term()}
  def lifetimes do
    read_lifetimes()
  end

  @doc """
  Removes the ticket's persisted lifetime entry (returns it to 0). The
  supported exit from the lifetime dispatch latch — `aiurdev reset-budget`
  routes here so an operator never has to hand-edit `dispatch-budgets.json`.
  """
  @spec reset(String.t()) :: :ok | {:error, term()}
  def reset(issue_id) when is_binary(issue_id) do
    case fresh_lifetimes() do
      {:ok, lifetimes} ->
        if Map.has_key?(lifetimes, issue_id) do
          write_lifetimes!(Map.delete(lifetimes, issue_id))
        else
          :ok
        end

      {:error, reason} = error ->
        Logger.error("Dispatch budget store read before reset failed: #{inspect(reason)}")
        error
    end
  rescue
    error ->
      Logger.error("Dispatch budget store reset failed: #{Exception.message(error)}")
      {:error, error}
  end

  @doc false
  @spec path_for() :: Path.t()
  def path_for do
    case Application.get_env(:aiur, :dispatch_budget_store_path) do
      path when is_binary(path) and path != "" ->
        path

      _ ->
        case Paths.decision_state_dir() do
          {:ok, state_dir} -> Path.join(state_dir, "dispatch-budgets.json")
          {:error, reason} -> raise "dispatch budget state path unavailable: #{inspect(reason)}"
        end
    end
  end

  # Writes re-read the disk so a CLI reset is never overwritten from a stale copy.
  defp read_lifetimes, do: read_lifetimes(&FileSnapshotCache.fetch(&1, fn path -> JsonStore.read(path, %{}) end))

  defp fresh_lifetimes, do: read_lifetimes(&JsonStore.read(&1, %{}))

  defp write_lifetimes!(lifetimes) do
    path = path_for()

    try do
      JsonStore.write!(path, lifetimes)
    after
      FileSnapshotCache.invalidate(path)
    end
  end

  defp read_lifetimes(read) do
    case read.(path_for()) do
      {:ok, %{} = lifetimes} -> {:ok, lifetimes}
      {:ok, _other} -> {:error, :invalid_store}
      {:error, reason} -> {:error, reason}
    end
  rescue
    error -> {:error, error}
  end
end

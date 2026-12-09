defmodule Aiur.BuildQueue do
  @moduledoc "Supervised build queue reconciliation, paced label writes and local ordered-list commands."

  alias Aiur.BuildQueue.{Attention, LastRead, ReadModel, Server}

  @type status :: :running | :initializing | :disabled | :unsupported_tracker | :store_unavailable | :writes_paused | :read_timeout

  @spec child(boolean()) :: module() | nil
  def child(false), do: nil
  # Only the enabled flag: the server answers the tracker capability itself, off the boot path (#8264).
  def child(true), do: if(match?({:ok, %{build_queue: %{enabled: true}}}, Aiur.Config.settings()), do: Server)

  @spec status() :: status()
  def status do
    if GenServer.whereis(Aiur.Project.via(Server)), do: GenServer.call(Aiur.Project.via(Server), :status), else: absent_status()
  end

  @doc """
  Returns the version 1 public read model from held projections; no upstream requests or label writes.

  A timed-out call returns the last model the server served, stale-marked, or `:read_timeout` when it never served one.
  """
  @spec show(GenServer.server()) :: map()
  def show(server \\ Aiur.Project.via(Server)) do
    GenServer.call(server, :read_model, 1_000)
  catch
    :exit, {:noproc, _} ->
      ReadModel.unavailable(absent_status())

    :exit, {:timeout, _} ->
      case LastRead.carry(server, System.system_time(:millisecond)) do
        {:ok, model} -> model
        :none -> ReadModel.unavailable(:read_timeout)
      end
  end

  @spec reconcile_now() :: :ok | {:error, status()}
  def reconcile_now do
    GenServer.call(Aiur.Project.via(Server), :reconcile_now)
  catch
    :exit, {:noproc, _} -> {:error, :disabled}
  end

  @doc "Serializes guard-owned attentions with queue reconciliation."
  @spec optimistic_attention(:open | :resolve, String.t(), map()) :: :ok | {:error, term()}
  def optimistic_attention(action, id, payload) do
    GenServer.call(Aiur.Project.via(Server), {:optimistic_attention, action, id, payload}, :infinity)
  catch
    :exit, {:noproc, _} -> {:error, :disabled}
  end

  @spec transient_optimistic_attention(String.t(), map(), boolean()) :: :ok | {:error, term()}
  def transient_optimistic_attention(id, payload, resolved?), do: Attention.transient(:optimistic_blocker_failed, id, payload, resolved?)

  @spec add([String.t()], String.t(), keyword()) :: :ok | {:error, term()}
  def add(ids, queue, opts \\ []) do
    {context, opts} = Keyword.pop(opts, :request_context)
    mutate({:add, ids, Keyword.put(opts, :queue, queue)}, context)
  end

  @spec adopt(pos_integer()) :: {:ok, list()} | {:error, term()}
  def adopt(root), do: mutate({:adopt, root})

  @spec unadopt(pos_integer()) :: {:ok, list()} | {:error, term()}
  def unadopt(root), do: mutate({:unadopt, root})

  @spec adopt_feature(String.t()) :: {:ok, list()} | {:error, term()}
  def adopt_feature(slug), do: mutate({:adopt_feature, slug})

  @spec adopt_epic(String.t()) :: {:ok, list()} | {:error, term()}
  def adopt_epic(slug), do: mutate({:adopt_epic, slug})

  @spec unadopt_epic(String.t()) :: {:ok, list()} | {:error, term()}
  def unadopt_epic(slug), do: mutate({:unadopt_epic, slug})

  @spec unadopt_feature(String.t()) :: {:ok, list()} | {:error, term()}
  def unadopt_feature(slug), do: mutate({:unadopt_feature, slug})

  @spec remove(String.t()) :: :ok | {:error, term()}
  def remove(id), do: mutate({:remove, id})

  @spec reorder(String.t(), non_neg_integer()) :: :ok | {:error, term()}
  def reorder(id, at), do: mutate({:reorder, id, at})

  @doc "Moves a set to a rank position: the mutation `aiur queue order` and the build home Priority list share."
  @spec order(String.t(), non_neg_integer()) :: :ok | {:error, term()}
  def order(name, at), do: mutate({:order, name, at})

  @spec add_edge(String.t(), String.t()) :: :ok | {:error, term()}
  def add_edge(prerequisite, dependent), do: mutate({:add_edge, prerequisite, dependent})

  defp mutate(command, context \\ nil) do
    message = if is_function(context, 1), do: {:mutate, command, context}, else: {:mutate, command}
    GenServer.call(Aiur.Project.via(Server), message, 30_000)
  catch
    :exit, {:noproc, _} -> {:error, :disabled}
    :exit, {:timeout, _} -> {:error, :outcome_unknown}
  end

  @doc "Rebuilds a missing or corrupt store as an operator-held list from queued markers."
  @spec recover(keyword()) :: :ok | {:error, term()}
  def recover(opts \\ []) do
    GenServer.call(Aiur.Project.via(Server), {:recover, Keyword.get(opts, :force, false)}, 30_000)
  catch
    :exit, {:noproc, _} -> {:error, :disabled}
  end

  @spec clear(keyword()) :: :ok | {:error, term()}
  def clear(opts), do: mutate({:clear, opts})

  @doc "Clears item holds and overrides, or releases all items and the hold in a queue by ID."
  @spec release(String.t(), GenServer.server()) :: :ok | {:ok, [String.t()]} | {:error, term()}
  def release(target, server \\ Aiur.Project.via(Server)) when is_binary(target) do
    GenServer.call(server, {:release, target})
  catch
    :exit, {:noproc, _} -> {:error, :disabled}
  end

  defp absent_status do
    case availability() do
      :running -> :disabled
      status -> status
    end
  end

  defp availability do
    with {:ok, settings} <- Aiur.Config.settings(),
         true <- settings.build_queue.enabled do
      if Aiur.Tracker.open_issue_labels(1) == {:error, :unsupported}, do: :unsupported_tracker, else: :running
    else
      _ -> :disabled
    end
  end
end

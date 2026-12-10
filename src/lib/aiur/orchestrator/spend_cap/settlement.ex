defmodule Aiur.Orchestrator.SpendCap.Settlement do
  @moduledoc """
  The durable settle fence for a ticket spend cap.

  A consumer settles a cap while its agent is idle. The settled record freezes
  the spend it settled against, admission refuses every later turn, and the cap
  cannot be deleted. Only a new cap carrying a different reservation id lifts
  the fence.
  """

  require Logger

  alias Aiur.Orchestrator.SpendCap.Record
  alias Aiur.TrackerIdentity

  # A completed runner's replacement passes dispatch admission, like reactivation.
  @idle_work_states [:deactivated, :completed]

  @type error :: :agent_running | :reservation_mismatch | :spend_cap_unavailable | :invalid_reservation_id

  @doc "Settles a freshly refreshed record. An exhausted record is already fenced and is returned unchanged."
  @spec settle(Record.t(), boolean(), term(), DateTime.t()) :: {:ok, Record.t()} | {:error, error()}
  def settle(%Record{} = record, running?, reservation_id, %DateTime{} = now) do
    with {:ok, reservation_id} <- Record.reservation_id(reservation_id),
         :ok <- same_reservation(record, reservation_id) do
      case record do
        %Record{state: state} when state in [:settled, :budget_exhausted] -> {:ok, record}
        %Record{state: :unavailable} -> {:error, :spend_cap_unavailable}
        _active when running? -> {:error, :agent_running}
        _active -> {:ok, %{record | state: :settled, settled_at: now}}
      end
    end
  end

  @doc "Settles a refreshed store record and persists it through `persist`, returning the reply and the new store state."
  @spec settle_in_store(map(), tuple(), Record.t(), term(), (map(), map() -> {:ok, map()} | {:error, atom(), map()})) :: {{:ok, map()} | {:error, atom()}, map()}
  def settle_in_store(%{active_turns: nil} = state, _key, _record, _reservation_id, _persist), do: {{:error, :spend_cap_unavailable}, state}

  def settle_in_store(state, key, %Record{} = record, reservation_id, persist) do
    case settle(record, running?(state, key, record), reservation_id, state.now_fun.()) do
      {:ok, ^record} ->
        {{:ok, Record.public(record)}, state}

      {:ok, settled} ->
        case persist.(state, Map.put(state.records, key, settled)) do
          {:ok, state} -> {{:ok, Record.public(settled)}, state}
          {:error, reason, state} -> {{:error, reason}, state}
        end

      {:error, reason} ->
        {{:error, reason}, state}
    end
  end

  @doc "A new cap may replace a settled one only under a different, non-empty reservation id."
  @spec replace?(Record.t() | nil, String.t() | nil) :: boolean()
  def replace?(%Record{state: :settled, reservation_id: settled}, reservation_id), do: is_binary(reservation_id) and reservation_id != settled
  def replace?(_record, _reservation_id), do: true

  @doc """
  Record keys and identifiers with a live turn. A deactivated or finished agent
  keeps a running entry while it idles, but it cannot spend until it is
  reactivated, and reactivation goes through admission.
  """
  @spec active_turns([map()]) :: MapSet.t()
  def active_turns(summaries) do
    for %{status: :running} = summary <- summaries, Map.get(summary, :work_state) not in @idle_work_states, into: MapSet.new() do
      case summary do
        %{tracker_identity: %TrackerIdentity{} = identity} -> Record.key(identity)
        %{identifier: identifier} -> identifier
      end
    end
  end

  @doc "Whether the store currently sees a live turn for this record. False before the first running snapshot."
  @spec running?(map(), tuple(), Record.t()) :: boolean()
  def running?(%{active_turns: nil}, _key, _record), do: false

  def running?(state, key, %Record{} = record) do
    MapSet.member?(state.active_turns, key) or MapSet.member?(state.active_turns, record.identity.identifier)
  end

  @doc """
  Stops a turn that started on a settled ticket. Admission already refuses such
  a turn, so this only closes the window between an admission read and the
  settle that followed it.
  """
  @spec stop_settled_turns(map()) :: map()
  def stop_settled_turns(state) do
    for {key, %Record{state: :settled} = record} <- state.records, running?(state, key, record) do
      Logger.warning("spend-cap settled ticket has a running turn; stopping it ticket=#{record.identity.identifier}")
      state.task_start_fun.(fn -> state.stop_fun.(record.identity, :spend_cap_settled) end)
    end

    state
  end

  defp same_reservation(_record, nil), do: :ok
  defp same_reservation(%Record{reservation_id: reservation_id}, reservation_id), do: :ok
  defp same_reservation(_record, _reservation_id), do: {:error, :reservation_mismatch}
end

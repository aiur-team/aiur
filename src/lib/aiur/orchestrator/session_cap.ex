defmodule Aiur.Orchestrator.SessionCap do
  @moduledoc """
  Takes an operator's concurrent-agent cap without waiting for the orchestrator (#8818).

  The caller saves the cap to the control journal and publishes it for the
  orchestrator process. Capacity checks in that process read it at once, even
  inside a long callback; a cast then moves it into `State`.
  """

  alias Aiur.Orchestrator.{ControlLifecycleStore, Lifecycle, ResourceEnvelope, Slots, State, StatusReport}

  @journal_lock_timeout_ms 2_000

  @doc "Saves and publishes `next` for `server`. Never calls the orchestrator."
  @spec submit(GenServer.server(), pos_integer()) :: :ok | {:error, term()}
  def submit(server, next) when is_integer(next) and next > 0 do
    case GenServer.whereis(server) do
      pid when is_pid(pid) -> locked(pid, fn -> publish(pid, next) end)
      _missing -> {:error, :unavailable}
    end
  end

  defp publish(pid, next) do
    case ControlLifecycleStore.update_checked(&%{&1 | max_agents: next}, lock_timeout_ms: @journal_lock_timeout_ms) do
      :ok ->
        :persistent_term.put(key(pid), next)
        GenServer.cast(pid, :apply_requested_max_agents)

      {:error, reason} ->
        {:error, {:persistence_failed, reason}}
    end
  end

  @doc "The session cap in force: a published request wins over `state`."
  @spec value(State.t()) :: pos_integer() | nil
  def value(%State{} = state), do: requested() || state.session_max_concurrent_agents

  @doc "True while this orchestrator has a request it has not yet absorbed."
  @spec pending?() :: boolean()
  def pending?, do: requested() != nil

  @doc "Runs `fun` on the absorbed state, so no request lands between its read and its write."
  @spec serialized(State.t(), (State.t() -> result)) :: result when result: var
  def serialized(%State{} = state, fun), do: locked(self(), fn -> fun.(absorb(state)) end)

  @doc "Moves a published request into `state`. Only the orchestrator calls this."
  @spec absorb(State.t()) :: State.t()
  def absorb(%State{} = state) do
    locked(self(), fn ->
      case requested() do
        nil -> state
        next -> take(state, next)
      end
    end)
  end

  defp take(state, next) do
    :persistent_term.erase(key(self()))
    adopt(state, next)
  end

  @doc "Puts an already-saved cap into `state` and wakes dispatch when it rose."
  @spec adopt(State.t(), pos_integer()) :: State.t()
  def adopt(%State{} = state, next) do
    previous = Slots.max_concurrent_agent_limit(state)
    state = ResourceEnvelope.enforce_limit(%{state | session_max_concurrent_agents: next})
    # Reschedule only; never run the tracker poll inline in this control call (#2137).
    state = if next > previous, do: Lifecycle.wake_tick(state), else: state

    StatusReport.notify_dashboard(state)
    state
  end

  defp requested, do: :persistent_term.get(key(self()), nil)
  defp key(pid), do: {__MODULE__, pid}
  defp locked(pid, fun), do: :global.trans({key(pid), self()}, fun, [node()])
end

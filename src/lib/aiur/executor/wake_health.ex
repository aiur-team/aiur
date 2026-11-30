defmodule Aiur.Executor.WakeHealth do
  @moduledoc "Watches the leased wake consumer independently of CLI and tracker traffic."

  use GenServer

  alias Aiur.{AlertFeed, ExecutorWakeInbox, Signal}
  alias Aiur.Executor.{Claims, HealthPolicy, Roster}

  @topic "system.executor.wakes_stalled"
  @interval_ms 30_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)

  @impl true
  def init(opts), do: {:ok, %{episode: nil, sample: %{}, opts: opts}, {:continue, :observe}}

  @impl true
  def handle_continue(:observe, state), do: handle_info(:observe, state)

  @impl true
  def handle_info(:observe, state) do
    prior = if is_nil(state.episode), do: AlertFeed.active_system_attention?(@topic), else: state.episode
    {episode, sample} = observe(prior, state.opts)
    Process.send_after(self(), :observe, @interval_ms)
    {:noreply, %{state | episode: episode, sample: sample}}
  end

  @impl true
  def handle_call(:snapshot, _from, state), do: {:reply, {state.episode, state.sample}, state}

  @doc false
  @spec observe(boolean(), keyword()) :: {boolean(), map()}
  def observe(active?, opts \\ []) do
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    emit = Keyword.get(opts, :emit, &Signal.alert/2)

    case ExecutorWakeInbox.stats(Keyword.get(opts, :inbox, ExecutorWakeInbox)) do
      {:ok, stats} ->
        sample = owner_sample(stats, now, opts)
        action = HealthPolicy.wake_action(active?, sample.state, sample.pending, sample.renewing? and sample.overdue?)
        {emit_transition(action, active?, sample, emit), sample}

      {:error, _reason} ->
        {active?, %{}}
    end
  catch
    :exit, _reason -> {active?, %{}}
  end

  defp owner_sample(stats, now, opts) do
    roster_opts = Keyword.merge(Keyword.take(opts, [:path, :stall_after_ms]), now: now, cursor: stats.cursor, pending_count: stats.pending_count, record?: false, historical?: false)
    %{executors: executors} = Roster.build(roster_opts)
    owner = Enum.find(executors, &(&1.role == "owner" and &1.state != :expired))
    age_ms = age_ms(owner, now)

    %{
      owner: owner && owner.id,
      state: if(owner, do: owner.state, else: :absent),
      pending: stats.pending_count,
      cursor: stats.cursor,
      overdue?: is_integer(age_ms) and age_ms > Roster.stall_after_ms(opts),
      renewing?: not is_nil(owner) and owner.last_renewed_at != owner.claimed_at,
      age_ms: age_ms
    }
  end

  defp age_ms(nil, _now), do: nil

  defp age_ms(owner, now) do
    case DateTime.from_iso8601(owner.last_acknowledged_at || owner.claimed_at || "") do
      {:ok, reference, _} -> DateTime.diff(now, reference, :millisecond)
      _ -> nil
    end
  end

  defp emit_transition("open", _active?, sample, emit) do
    message = stall_message(sample.pending)
    result = emit.(@topic, message: message, reason: message, needs_attention: true, durable: true, exchange_payload: sample)
    result == :ok or AlertFeed.active_system_attention?(@topic)
  end

  defp emit_transition("resolve", _active?, sample, emit) do
    message = "Executor wake stall cleared."
    result = emit.(@topic <> ".resolved", message: message, reason: message, needs_attention: false, durable: true, exchange_payload: sample)
    result != :ok and AlertFeed.active_system_attention?(@topic)
  end

  defp emit_transition(_keep, active?, _sample, _emit), do: active?

  @doc false
  @spec cli_hint(keyword(), boolean()) :: :ok
  def cli_hint(opts, show_active? \\ false) do
    caller = caller_id(opts[:as])

    case snapshot() do
      {true, %{pending: pending}} when show_active? ->
        Aiur.ControlCLI.Protocol.control_error(stall_message(pending))

      {_, %{owner: ^caller, overdue?: true, pending: pending, age_ms: age_ms}} when is_binary(caller) and pending > 0 ->
        minutes = div(age_ms, 60_000)
        Aiur.ControlCLI.Protocol.control_error("Executor has not acknowledged a wake in #{minutes} minutes (pending #{pending}). Run executor-wait; see the aiur-run skill.")

      _ ->
        :ok
    end
  end

  @spec alert_message() :: String.t() | nil
  def alert_message do
    case snapshot() do
      {true, %{pending: pending}} -> stall_message(pending)
      _ -> nil
    end
  end

  defp caller_id(""), do: nil
  defp caller_id(nil), do: unless(Process.get(:aiur_control_remote_call, false), do: Claims.resolve_consumer_id())
  defp caller_id(id), do: Claims.resolve_consumer_id(as: id)

  defp snapshot do
    GenServer.call(__MODULE__, :snapshot, 500)
  catch
    :exit, _reason -> {false, %{}}
  end

  defp stall_message(pending), do: "Executor is not draining wakes (pending #{pending}): run executor-wait; see the aiur-run skill"
end

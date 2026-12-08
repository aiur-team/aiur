defmodule Aiur.Capacity.LedgerStore do
  @moduledoc """
  The daemon's one `Aiur.Capacity.Ledger` (#7890), shared by every project's
  dispatcher because accounts are machine-wide.

  `Aiur.CodingAgent.CapacityGate` reads `policy_holds/3` to rank candidates.
  Dispatch then calls `claim/2`, which re-checks the selected account's reserve
  against the open holds and records the hold in the same call, so two
  dispatchers cannot both pass one reserve slot.

  Each hold is tied to a live process: the dispatcher that claimed it, then the
  agent worker `attach/3` hands it to. The store monitors that process and
  releases the hold when it exits, so a finished, crashed or cancelled agent
  never keeps one. A dispatch that declines after the claim releases it.
  Handoff adoption rebuilds holds from the adopted workers, so nothing is
  written to disk.

  Subscription accounts get `:window` holds, which the reserve reads and burn
  learning measures; a Claude or Codex source with no declared `billing` counts
  as one for learning only (#8759): its holds skip the claim check and
  `policy_holds/3`, so they never hold a dispatch or open a `last_resort`
  source. Metered and prepaid sources get `:usd` holds (#7958): estimated as
  the median USD of the backend's recent turns, reconciled by `turn_ended/3` against the
  ticket's recorded spend since the previous turn end (the claim's
  `:baseline_usd` for the first turn). Every call is a no-op when the store is
  not running.
  """

  use GenServer

  alias Aiur.Accounts.{Headroom, UsageFloor}
  alias Aiur.Capacity.Ledger

  # ponytail: a hold is one agent-hour of burn, folded at the next fresh reading; size by run length if that undershoots.
  @expected_hours 1

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, :ok, name: Keyword.get(opts, :name, __MODULE__))

  @doc """
  The open holds in `Aiur.Capacity.Policy`'s `:holds` shape. Folds each
  candidate's reading first, so a hold older than its account's reading no
  longer subtracts. An unknown estimate is `estimate_percent: nil`.
  """
  @spec policy_holds([map()], map(), GenServer.server() | nil) :: [map()]
  def policy_holds(candidates, readings, server \\ __MODULE__), do: call(server, {:policy_holds, candidates, readings}, [])

  @doc """
  Checks the selected account's reserve against its last folded reading minus
  the open holds and, when allowed, records the hold owned by `:owner`
  (default the caller). Returns `:ok` or `{:hold, reason}`.
  """
  @spec claim(map(), keyword()) :: :ok | {:hold, atom()}
  def claim(issue, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    owner = Keyword.get(opts, :owner, self())
    message = {:claim, issue, now, Keyword.get(opts, :capacity_policy, %{}), owner, Keyword.get(opts, :baseline_usd)}
    call(Keyword.get(opts, :server, __MODULE__), message, :ok)
  end

  @doc """
  A turn ended with the ticket's recorded spend at `ticket_usd` (USD or
  `:unknown`): reconciles its `:usd` hold with the spend since the last turn end.
  """
  @spec turn_ended(term(), number() | :unknown, keyword()) :: :ok
  def turn_ended(ticket, ticket_usd, opts \\ []) do
    call(Keyword.get(opts, :server, __MODULE__), {:turn_ended, ticket, ticket_usd, Keyword.get(opts, :now, DateTime.utc_now())}, :ok)
  end

  @doc "Hands a ticket's hold to the agent worker that now runs it."
  @spec attach(term(), pid(), GenServer.server() | nil) :: :ok
  def attach(ticket, pid, server \\ __MODULE__) when is_pid(pid), do: call(server, {:attach, ticket, pid}, :ok)

  @doc "Closes a ticket's hold."
  @spec release(term(), GenServer.server() | nil) :: :ok
  def release(ticket, server \\ __MODULE__), do: call(server, {:release, ticket}, :ok)

  @doc "Rebuilds holds for running entries (`%{issue:, pid:, started_at:}`) after an adoption."
  @spec rebuild([map()], keyword()) :: :ok
  def rebuild(entries, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    call(Keyword.get(opts, :server, __MODULE__), {:rebuild, entries, now, Keyword.get(opts, :capacity_policy, %{})}, :ok)
  end

  @doc false
  @spec ledger(GenServer.server()) :: Ledger.t() | nil
  def ledger(server \\ __MODULE__), do: call(server, :ledger, nil)

  @impl true
  def init(:ok), do: {:ok, %{ledger: Ledger.new(), monitors: %{}, baselines: %{}, learn_only: MapSet.new()}}

  @impl true
  def handle_call({:policy_holds, candidates, readings}, _from, state) do
    ledger = Enum.reduce(candidates, state.ledger, &fold(&2, &1, Map.get(readings, Headroom.key(&1))))

    holds =
      for %{kind: :window, folded_at: nil} = h <- Map.values(ledger.holds),
          not MapSet.member?(state.learn_only, h.ticket),
          do: %{route: h.backend, account: h.account, estimate_percent: number(h.estimate)}

    {:reply, holds, %{state | ledger: ledger}}
  end

  def handle_call({:claim, issue, now, policy, owner, baseline}, _from, state) do
    case hold_attrs(state.ledger, issue, now, policy) do
      nil ->
        {:reply, :ok, state}

      {attrs, :learn_only} ->
        state = drop(state, attrs.ticket)
        state = %{state | ledger: Ledger.hold(state.ledger, attrs), learn_only: MapSet.put(state.learn_only, attrs.ticket)}
        {:reply, :ok, watch(state, attrs.ticket, owner)}

      {attrs, reserve} ->
        state = drop(state, attrs.ticket)

        case Ledger.claim(state.ledger, attrs, reading(state.ledger, {attrs.backend, attrs.account}), threshold: reserve || 0, fail_closed: reserve != nil) do
          {:allow, ledger} -> {:reply, :ok, watch(%{state | ledger: ledger, baselines: baseline(state.baselines, attrs, baseline)}, attrs.ticket, owner)}
          {{:hold, reason}, _ledger} -> {:reply, {:hold, reason}, state}
        end
    end
  end

  def handle_call({:turn_ended, ticket, total, at}, _from, state) do
    actual =
      case Map.get(state.baselines, ticket) do
        base when is_number(base) and is_number(total) -> max(total - base, 0.0)
        _unknown -> :unknown
      end

    # A hold rebuilt after a handoff has no baseline: its first turn end is unknown and sets one.
    baselines = if match?(%{kind: :usd}, state.ledger.holds[ticket]), do: Map.put(state.baselines, ticket, total), else: state.baselines
    {:reply, :ok, %{state | ledger: Ledger.turn_ended(state.ledger, ticket, actual, at), baselines: baselines}}
  end

  def handle_call({:attach, ticket, pid}, _from, state) do
    state = if Map.has_key?(state.ledger.holds, ticket), do: watch(state, ticket, pid), else: state
    {:reply, :ok, state}
  end

  def handle_call({:release, ticket}, _from, state), do: {:reply, :ok, drop(state, ticket)}

  def handle_call({:rebuild, entries, now, policy}, _from, state) do
    state =
      Enum.reduce(entries, state, fn entry, acc ->
        # A restored start time that is not a DateTime counts from now, which only overstates the hold.
        started = if match?(%DateTime{}, entry[:started_at]), do: entry.started_at, else: now

        case {hold_attrs(acc.ledger, entry[:issue], started, policy), entry[:pid]} do
          {{attrs, reserve}, pid} when is_pid(pid) ->
            learn_only = if reserve == :learn_only, do: MapSet.put(acc.learn_only, attrs.ticket), else: acc.learn_only
            watch(%{acc | ledger: Ledger.hold(acc.ledger, attrs), learn_only: learn_only}, attrs.ticket, pid)

          _no_hold ->
            acc
        end
      end)

    {:reply, :ok, state}
  end

  def handle_call(:ledger, _from, state), do: {:reply, state.ledger, state}

  @impl true
  def handle_info({:DOWN, ref, :process, _pid, _reason}, state) do
    case Enum.find(state.monitors, fn {_ticket, r} -> r == ref end) do
      {ticket, _ref} -> {:noreply, drop(state, ticket)}
      nil -> {:noreply, state}
    end
  end

  def handle_info(_message, state), do: {:noreply, state}

  # The hold attrs for a subscription dispatch and its reserve percent (nil: none; :learn_only: undeclared billing).
  defp hold_attrs(ledger, %{id: id, selected_backend: backend} = issue, %DateTime{} = at, policy) when is_binary(backend) do
    account = Map.get(issue, :selected_account) || "default"
    source = get_in(policy, [:sources, backend]) || %{}

    declared = to_string(Map.get(source, :billing))

    case billing(backend, declared) do
      "subscription" ->
        {estimate, rate} = Ledger.window_estimate(Ledger.learned_burn(ledger, backend, account), Map.get(policy, :default_burn_percent_per_hour), @expected_hours)

        {%{ticket: id, backend: backend, account: account, kind: :window, estimate: estimate, rate: rate, created_at: at},
         if(declared == "subscription", do: reserve(source, account), else: :learn_only)}

      billing when billing in ["metered", "prepaid"] ->
        # ponytail: median over every recent turn of the backend, not per complexity, and no max_output_tokens cost bound yet.
        costs = for %{kind: :usd, backend: ^backend, actual: usd} <- ledger.reconciles, is_number(usd), do: usd
        {%{ticket: id, backend: backend, account: nil, kind: :usd, estimate: Ledger.usd_estimate(costs, nil), created_at: at}, nil}

      _other ->
        nil
    end
  end

  defp hold_attrs(_ledger, _issue, _at, _policy), do: nil

  # An undeclared Claude or Codex source is a subscription; without its holds no burn is learned.
  defp billing(backend, undeclared) when backend in ["claude", "codex"] and undeclared in ["", "unknown"], do: "subscription"
  defp billing(_backend, declared), do: declared

  # The ticket's spend at the claim, which its first turn end reconciles against.
  defp baseline(baselines, %{kind: :usd, ticket: ticket}, usd), do: Map.put(baselines, ticket, usd || :unknown)
  defp baseline(baselines, _attrs, _usd), do: baselines

  # Mirrors `Aiur.Capacity.Policy`'s reserve rule: a positive percent on a listed (or every) account.
  defp reserve(source, account) do
    percent = get_in(source, [:reserve, :percent]) || 0
    accounts = get_in(source, [:reserve, :accounts])
    if percent > 0 and (not is_list(accounts) or account in accounts), do: percent
  end

  defp reading(ledger, key) do
    case Map.get(ledger.readings, key) do
      %{used_percent: used, observed_at: at} -> %{remaining: 100 - used, observed_at: at}
      nil -> %{remaining: :unknown, observed_at: nil}
    end
  end

  defp watch(state, ticket, pid) do
    state = demonitor(state, ticket)
    %{state | monitors: Map.put(state.monitors, ticket, Process.monitor(pid))}
  end

  defp drop(state, ticket) do
    state = demonitor(state, ticket)
    %{state | ledger: Ledger.release(state.ledger, ticket), baselines: Map.delete(state.baselines, ticket), learn_only: MapSet.delete(state.learn_only, ticket)}
  end

  defp demonitor(state, ticket) do
    {ref, monitors} = Map.pop(state.monitors, ticket)
    if ref, do: Process.demonitor(ref, [:flush])
    %{state | monitors: monitors}
  end

  defp fold(ledger, candidate, %{observed_at: %DateTime{} = at} = reading) do
    key = {candidate.backend, candidate.account || "default"}
    previous = Map.get(ledger.readings, key)

    case UsageFloor.remaining_percent(reading) do
      remaining when is_number(remaining) and (previous == nil or previous.observed_at != at) ->
        Ledger.observe_reading(ledger, elem(key, 0), elem(key, 1), %{used_percent: 100 - remaining, observed_at: at})

      _unchanged ->
        ledger
    end
  end

  defp fold(ledger, _candidate, _reading), do: ledger

  defp number(value) when is_number(value), do: value
  defp number(_unknown), do: nil

  defp call(nil, _message, default), do: default

  defp call(server, message, default) do
    if GenServer.whereis(server), do: GenServer.call(server, message), else: default
  catch
    :exit, _reason -> default
  end
end

defmodule Aiur.Orchestrator.ConvergenceGuard do
  @moduledoc """
  Keeps running agents converging in minutes (#8830). Three triggers, each
  sends its directive to the worker exactly once:

    * **Turn cap** — a turn running past `turn_wall_time_cap_minutes` gets one
      directive to push, mark the PR ready and list open items in the PR body.
    * **Stale draft** — an open draft PR whose Agent Workpad has not changed for
      the priority's `stale_draft_nudge_minutes` gets the same directive once.
      If the workpad is still untouched one further threshold later, the
      Executor takeover advisory is raised (replacing the 8 h first threshold
      for that priority).
    * **CI-cancel guard** — once `ci_cancel_guard_threshold` CI runs on the PR
      are cancelled, the worker is told to stop pushing until CI finishes.

  Clock, running snapshot, PR evidence and delivery are injectable so every
  trigger is testable with no application, tracker, or real agent.
  """

  use GenServer

  require Logger

  alias Aiur.{Config, Issue, Signal}
  alias Aiur.GitHub.Client
  alias Aiur.Orchestrator.OperatorMessages
  alias Aiur.Tracker.AgentWorkpad

  @default_interval_ms :timer.minutes(5)
  # Once-only state survives pauses and resumes; it is dropped only after a ticket has been gone this long.
  @state_ttl_seconds 6 * 60 * 60

  @converge_directive "Convergence directive: stop exploring now. Push your branch, mark the PR ready " <>
                        "(`gh pr ready`) with what you have, and list every open item in the PR body. " <>
                        "CI and review judge the rest."

  @type settings :: %{
          turn_cap_minutes: non_neg_integer(),
          stale_minutes: %{String.t() => pos_integer()},
          cancel_threshold: non_neg_integer()
        }

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @doc "Runs one evaluation synchronously (used by tests and the timer)."
  @spec tick(GenServer.server()) :: :ok
  def tick(server \\ __MODULE__), do: GenServer.call(server, :tick, 30_000)

  @impl true
  def init(opts) do
    state = %{
      interval_ms: Keyword.get(opts, :interval_ms, @default_interval_ms),
      now_fun: Keyword.get(opts, :now_fun, &DateTime.utc_now/0),
      settings_fun: Keyword.get(opts, :settings_fun, &settings/0),
      running_fun: Keyword.get(opts, :running_fun, &running/0),
      pr_fun: Keyword.get(opts, :pr_fun, &fetch_pr/1),
      send_fun: Keyword.get(opts, :send_fun, &send_directive/2),
      advisory_fun: Keyword.get(opts, :advisory_fun, &raise_advisory/2),
      comments_fun: Keyword.get(opts, :comments_fun, &Client.fetch_issue_comments_conditional/2),
      sent: MapSet.new(),
      nudged_at: %{},
      last_seen: %{},
      turns: %{},
      # identifier => {etag, workpad_updated_at}: the conditional comments read costs a 304 when unchanged.
      comments: %{}
    }

    unless Keyword.get(opts, :start_paused?, false), do: schedule(state.interval_ms)
    {:ok, state}
  end

  @impl true
  def handle_call(:tick, _from, state), do: {:reply, :ok, run(state)}

  @impl true
  def handle_info(:tick, state) do
    schedule(state.interval_ms)
    {:noreply, run(state)}
  end

  def handle_info(_other, state), do: {:noreply, state}

  @doc false
  @spec settings() :: settings()
  def settings do
    %{
      turn_cap_minutes: Config.turn_wall_time_cap_minutes(),
      stale_minutes: Config.stale_draft_nudge_minutes(),
      cancel_threshold: Config.ci_cancel_guard_threshold()
    }
  end

  defp run(state) do
    settings = state.settings_fun.()
    now = state.now_fun.()
    all = state.running_fun.() |> Enum.filter(&is_binary(Map.get(&1, :identifier)))
    entries = Enum.filter(all, &active?/1)

    state =
      state
      |> touch_seen(all, now)
      |> prune(now)
      |> track_turns(entries, now)

    Enum.reduce(entries, state, fn entry, acc -> evaluate(acc, entry, settings, now) end)
  rescue
    error ->
      Logger.warning("convergence_guard tick raised: #{Exception.message(error)}")
      state
  end

  defp touch_seen(state, all, now),
    do: %{state | last_seen: Enum.reduce(all, state.last_seen, &Map.put(&2, &1.identifier, now))}

  # Prune by absence age, not by running membership: a paused ticket that
  # resumes must not get its P1 nudge again or restart its advisory clock.
  defp prune(state, now) do
    keep = fn id ->
      case Map.fetch(state.last_seen, id) do
        {:ok, seen} -> DateTime.diff(now, seen, :second) < @state_ttl_seconds
        :error -> false
      end
    end

    %{
      state
      | sent: state.sent |> Enum.filter(fn {id, _kind, _key} -> keep.(id) end) |> MapSet.new(),
        nudged_at: Map.filter(state.nudged_at, fn {{id, _pr}, _at} -> keep.(id) end),
        turns: Map.filter(state.turns, fn {id, _} -> keep.(id) end),
        comments: Map.filter(state.comments, fn {id, _} -> keep.(id) end),
        last_seen: Map.filter(state.last_seen, fn {id, _} -> keep.(id) end)
    }
  end

  # A turn's clock starts when its turn_count is first observed (the run's
  # started_at for the first sighting); redispatch keeps started_at for the run.
  defp track_turns(state, entries, now) do
    turns =
      Enum.reduce(entries, state.turns, fn entry, acc ->
        count = Map.get(entry, :turn_count)

        case Map.get(acc, entry.identifier) do
          {^count, _start} -> acc
          nil -> Map.put(acc, entry.identifier, {count, Map.get(entry, :started_at) || now})
          _changed -> Map.put(acc, entry.identifier, {count, now})
        end
      end)

    %{state | turns: turns}
  end

  defp active?(%{identifier: id} = entry) when is_binary(id), do: Map.get(entry, :paused?, false) == false
  defp active?(_entry), do: false

  defp evaluate(state, entry, settings, now) do
    state = turn_cap(state, entry, settings, now)

    if needs_pr_evidence?(settings, entry) do
      case safe_pr(state, entry) do
        %{} = pr ->
          {state, pr} = with_workpad(state, entry, pr, settings)
          state |> stale_draft(entry, pr, settings, now) |> ci_cancel(entry, pr, settings)

        _none ->
          state
      end
    else
      state
    end
  end

  # The workpad read only matters for a draft under a stale-draft threshold.
  defp with_workpad(state, %{identifier: id} = entry, %{draft?: true} = pr, settings) do
    if Map.has_key?(pr, :workpad_updated_at) or stale_minutes(settings, entry) == nil do
      {state, pr}
    else
      {etag, cached} = Map.get(state.comments, id, {nil, nil})
      opts = if etag, do: [etag: etag], else: []

      {cache, value} =
        case safe_comments(state, id, opts) do
          {:ok, _comments, new_etag} = ok -> {{new_etag, workpad_updated_at(ok)}, workpad_updated_at(ok)}
          {:not_modified, new_etag} -> {{new_etag || etag, cached}, cached}
          _error -> {{etag, cached}, nil}
        end

      {%{state | comments: Map.put(state.comments, id, cache)}, Map.put(pr, :workpad_updated_at, value)}
    end
  end

  defp with_workpad(state, _entry, pr, _settings), do: {state, pr}

  defp safe_comments(state, id, opts) do
    state.comments_fun.(id, opts)
  rescue
    _ -> :error
  catch
    _, _ -> :error
  end

  defp needs_pr_evidence?(settings, entry),
    do: settings.cancel_threshold > 0 or stale_minutes(settings, entry) != nil

  defp turn_cap(state, entry, %{turn_cap_minutes: cap}, now) when cap > 0 do
    {count, started} = Map.get(state.turns, entry.identifier, {nil, nil})

    if match?(%DateTime{}, started) and DateTime.diff(now, started, :second) >= cap * 60 do
      deliver_once(state, {entry.identifier, :turn_cap, {started, count}}, entry.identifier, @converge_directive)
    else
      state
    end
  end

  defp turn_cap(state, _entry, _settings, _now), do: state

  defp stale_draft(state, entry, %{draft?: true, number: number, workpad_updated_at: %DateTime{} = updated}, settings, now) do
    case stale_minutes(settings, entry) do
      nil -> state
      minutes -> advance_stale(state, entry, number, updated, minutes, now)
    end
  end

  defp stale_draft(state, _entry, _pr, _settings, _now), do: state

  defp advance_stale(state, %{identifier: id} = entry, number, updated, minutes, now) do
    quiet_for = DateTime.diff(now, updated, :second)

    case Map.fetch(state.nudged_at, {id, number}) do
      :error when quiet_for >= minutes * 60 ->
        state = deliver_once(state, {id, :stale_draft, number}, id, @converge_directive)
        %{state | nudged_at: Map.put(state.nudged_at, {id, number}, now)}

      {:ok, nudged} when quiet_for >= minutes * 60 ->
        if DateTime.compare(updated, nudged) == :lt and DateTime.diff(now, nudged, :second) >= minutes * 60 do
          advisory_once(state, entry, number, minutes)
        else
          state
        end

      _other ->
        state
    end
  end

  defp advisory_once(state, %{identifier: id}, number, minutes) do
    key = {id, :stale_advisory, number}

    if MapSet.member?(state.sent, key) do
      state
    else
      state.advisory_fun.(
        id,
        "PR ##{number} is still a draft and its workpad has not changed since the " <>
          "convergence nudge (threshold #{minutes} min). The worker is not converging."
      )

      %{state | sent: MapSet.put(state.sent, key)}
    end
  end

  defp ci_cancel(state, %{identifier: id}, %{number: number, cancelled_runs: cancelled}, %{cancel_threshold: limit})
       when limit > 0 and is_integer(cancelled) and cancelled >= limit do
    text =
      "CI-cancel guard: your pushes have cancelled #{cancelled} CI runs on PR ##{number}. " <>
        "Stop pushing until CI finishes on the current head; batch the remaining changes into one push."

    deliver_once(state, {id, :ci_cancel, number}, id, text)
  end

  defp ci_cancel(state, _entry, _pr, _settings), do: state

  defp deliver_once(state, sent_key, identifier, text) do
    if MapSet.member?(state.sent, sent_key) do
      state
    else
      # A failed send is not marked delivered, so the next tick retries it.
      case state.send_fun.(identifier, text) do
        {:error, _reason} -> state
        _sent -> %{state | sent: MapSet.put(state.sent, sent_key)}
      end
    end
  end

  defp stale_minutes(settings, entry) do
    case Map.get(entry, :priority) do
      nil -> nil
      priority -> Map.get(settings.stale_minutes, to_string(priority))
    end
  end

  defp safe_pr(state, entry) do
    case state.pr_fun.(entry) do
      {:ok, pr} -> pr
      _ -> nil
    end
  rescue
    _ -> nil
  catch
    _, _ -> nil
  end

  defp schedule(ms), do: Process.send_after(self(), :tick, ms)

  # --- real adapters -------------------------------------------------------

  defp running do
    case Aiur.Orchestrator.snapshot() do
      %{running: list} when is_list(list) ->
        Enum.map(list, fn entry ->
          %{
            identifier: entry.identifier,
            priority: Map.get(entry, :priority),
            started_at: Map.get(entry, :started_at),
            turn_count: Map.get(entry, :turn_count),
            paused?: Map.get(entry, :work_state) == :paused or Map.get(entry, :pause_reason) != nil
          }
        end)

      _ ->
        []
    end
  rescue
    _ -> []
  catch
    _, _ -> []
  end

  defp send_directive(identifier, text) do
    OperatorMessages.send_operator_message(identifier, %{
      kind: :text,
      body: text,
      origin: :internal,
      delivery_policy: :interrupt,
      fallback: :queue_next
    })
  end

  defp raise_advisory(identifier, detail) do
    Signal.alert("system.executor_takeover.#{identifier}",
      message: "Executor takeover advisory for ##{identifier}: " <> detail,
      issue: %Issue{identifier: identifier},
      reason: "Convergence guard: second stale-workpad miss on ##{identifier}.",
      needs_attention: true,
      severity: "warning"
    )
  end

  defp fetch_pr(%{identifier: identifier}) do
    with {:ok, listed} when is_map(listed) <- Client.fetch_open_pull_request_for_branch(identifier),
         number when not is_nil(number) <- Map.get(listed, "number"),
         {:ok, detail} when is_map(detail) <- Client.fetch_open_pull_request(number) do
      branch = get_in(detail, ["head", "ref"])
      since = parse(Map.get(detail, "created_at"))

      {:ok,
       %{
         number: number,
         draft?: Map.get(detail, "draft") == true,
         cancelled_runs: Client.fetch_cancelled_run_count(branch, since: since)
       }}
    else
      _ -> {:ok, nil}
    end
  end

  defp workpad_updated_at({:ok, comments, _etag}) when is_list(comments) do
    comments
    |> Enum.filter(&AgentWorkpad.workpad?(Map.get(&1, "body") || ""))
    |> Enum.map(&parse(Map.get(&1, "updated_at")))
    |> Enum.reject(&is_nil/1)
    |> Enum.max(DateTime, fn -> nil end)
  end

  defp workpad_updated_at(_other), do: nil

  defp parse(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, dt, _} -> dt
      _ -> nil
    end
  end

  defp parse(_value), do: nil
end

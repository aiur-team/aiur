defmodule Aiur.Orchestrator.StatusCLI do
  @moduledoc false
  alias Aiur.Accounts.UsageReadings
  alias Aiur.Capacity.View, as: CapacityView
  alias Aiur.CodingAgent.UsageFloorGate
  alias Aiur.Commands
  alias Aiur.Config
  alias Aiur.ControlCLI.CiWait
  alias Aiur.ExecutorAttention
  alias Aiur.GitHub.Access
  alias Aiur.GitHub.HoldPressure
  alias Aiur.Instance.{LeaseStore, Roster}
  alias Aiur.Instance.Roster.Presentation
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.CapacityBinding
  alias Aiur.Orchestrator.IssueSync.AttentionSnapshot
  alias Aiur.Orchestrator.StatusObservation
  alias Aiur.SystemLoad
  alias Aiur.TicketLedger.StatusLine
  alias Aiur.Webhooks
  alias Aiur.WorkflowStore.ReloadRejection
  import Aiur.ControlCLI.Protocol, only: [control_query_timeout: 3, exit_marker: 1, guarded: 2, print_wake_hint: 1, print_wake_hint: 2, report_control_query_failure: 3]
  alias Aiur.Orchestrator.StatusCLI.AgentsTable
  alias Aiur.Orchestrator.StatusCLI.Capacity
  alias Aiur.Orchestrator.StatusCLI.Diagnostics
  alias Aiur.Orchestrator.StatusCLI.DispatchSelections
  alias Aiur.Orchestrator.StatusCLI.PausedReservations
  alias Aiur.Orchestrator.StatusCLI.Sections
  alias Aiur.Orchestrator.StatusCLI.StatusTable
  alias Aiur.Orchestrator.StatusCLI.Watch

  @status_timeout_ms 5_000
  # Leave room to render the daemon timeout before the 10-second watchdog edge (#1684).
  @agents_timeout_ms 6_000
  # One shared bound for the daemon-read sections, so `status` stays under 3s.
  @section_timeout_ms 1_500

  @doc false
  @spec print_status_wake_hint(keyword()) :: :ok
  def print_status_wake_hint(opts), do: print_wake_hint(opts, true)

  @spec status(keyword()) :: :ok
  def status(opts \\ []) do
    guarded("status", fn ->
      timeout_ms = control_query_timeout(opts, :status_timeout_ms, @status_timeout_ms)
      load_sample = Capacity.local_load_sample()

      # Read and show host pressure before touching the daemon. The fleet view
      # stays off the Orchestrator mailbox, while this local signal remains
      # available even if the daemon itself is overloaded or unreachable.
      Capacity.print_load_status(load_sample)

      with_fleet_view("status", opts, timeout_ms, fn snapshot, statuses ->
        print_status_report(statuses, snapshot, opts)
      end)
    end)
  end

  defp with_fleet_view(query, opts, timeout_ms, render) do
    case fleet_view(opts, timeout_ms, fleet_rows?: true) do
      {:ok, snapshot, freshness} -> render_fleet_view(query, opts, timeout_ms, {snapshot, freshness}, render)
      {:error, error} -> report_control_query_failure(error, query, timeout_ms)
    end
  end

  defp render_fleet_view(query, opts, timeout_ms, {snapshot, freshness}, render) do
    case fleet_statuses(snapshot) do
      {:ok, statuses} -> render_fleet_rows(query, opts, timeout_ms, {snapshot, freshness}, statuses, render)
      :error -> report_control_query_failure(:unavailable, query, timeout_ms)
    end
  end

  defp render_fleet_rows(query, opts, timeout_ms, {snapshot, freshness}, statuses, render) do
    case Diagnostics.print_global_pause_banner(global_pause_opts(opts, snapshot), timeout_ms) do
      :ok ->
        Aiur.AgentControlCLIFreshness.print(freshness, Map.get(snapshot, :global_pause))
        StatusObservation.print_groups(snapshot)
        render.(snapshot, statuses)

      {:error, error} ->
        report_control_query_failure(error, query, timeout_ms)
    end
  end

  # `status`, `agents` and `watch` read state the daemon already knows. Serving
  # them from the Orchestrator mailbox meant they queued behind whatever the
  # dispatch loop was doing — including a blocking GitHub read on a held socket,
  # which is what made both commands time out while `alerts` answered in ~300ms
  # (#1837). They read the snapshot read model instead, so a fetch in flight
  # cannot delay them.
  defp fleet_view(opts, timeout_ms, view_opts \\ []) do
    Keyword.get_lazy(opts, :fleet_view, fn -> Orchestrator.fleet_view(Aiur.Project.whereis(Aiur.Orchestrator), timeout_ms, view_opts) end)
  end

  # A view with no rows in it is reported as unavailable, never rendered as an
  # empty fleet. "No agents" and "we could not read the agents" are different
  # facts, and this repo has already shipped the confusion once: `Active 0` and
  # every counter zero while nine agents were working.
  defp fleet_statuses(snapshot) do
    case Map.get(snapshot, :statuses) do
      statuses when is_list(statuses) -> {:ok, statuses}
      _missing -> :error
    end
  end

  defp global_pause_opts(opts, snapshot) do
    case Map.get(snapshot, :global_pause) do
      %{globally_paused: paused} = global_pause when is_boolean(paused) ->
        Keyword.put_new(opts, :global_pause_status, {:ok, global_pause})

      _other ->
        opts
    end
  end

  defp print_status_report(statuses, snapshot, opts) do
    IO.puts(Aiur.MainLineBuild.status_line(Aiur.MainLineBuild.current()))
    bound_ms = control_query_timeout(opts, :section_timeout_ms, @section_timeout_ms)
    deadline_ms = System.monotonic_time(:millisecond) + bound_ms
    # Start every daemon read now so they overlap the table rendering (#5817).
    header = Sections.start(header_sections(opts))
    footer = Sections.start(footer_sections(opts))
    header_outcomes = Sections.await(header, deadline_ms, bound_ms)
    IO.puts(Aiur.Instance.status_line())
    StatusLine.print()
    print_instance_roster(opts)
    tracker_states = StatusTable.tracker_state_sets()
    # Count printed rows so hidden releases cannot inflate the headline (#1475).
    visible_statuses = Enum.filter(statuses, &StatusTable.visible_status_row?(&1, tracker_states))

    released_claims = Enum.count(visible_statuses, &(&1[:claim_released?] == true))

    automatic_reclaims =
      Enum.count(visible_statuses, &match?(%{reason: {:claim_released, _, retry_in_ms}} when is_integer(retry_in_ms), &1))

    StatusTable.print_status_table(visible_statuses)
    Enum.each(Map.get(snapshot, :queued_ticket_checks, []), fn row -> IO.puts("QUEUE ##{row.identifier} #{terminal_text(row.reason)}") end)
    print_stalled_lists(snapshot)
    CiWait.print(snapshot)

    if released_claims > 0 do
      recovery = if automatic_reclaims == released_claims, do: "automatic re-claim pending", else: "operator recovery required for some claims"
      IO.puts("RELEASED CLAIMS #{released_claims} (#{recovery})")
    end

    SystemLoad.print_dispatch_sample(Map.get(snapshot, :capacity))
    Capacity.print_capacity_status(Map.get(snapshot, :capacity), Map.get(snapshot, :polling))
    PausedReservations.print(Map.get(snapshot, :paused_reservations))
    DispatchSelections.print(Map.get(snapshot, :capacity))
    Enum.each(UsageReadings.failure_lines(), &IO.puts/1)
    print_usage_floor_holds()
    print_github_budget_scope()
    print_polling_status(Map.get(snapshot, :polling))
    footer_outcomes = Sections.await(footer, deadline_ms, bound_ms)
    exit_marker(status_exit_code(header_outcomes ++ footer_outcomes))
  end

  # The fleet-level account order; a failure to build it must not break `aiur status`.
  defp print_dispatch_order do
    if selection = CapacityView.build()[:selection], do: IO.puts(CapacityView.order_line(selection))
  rescue
    _ -> IO.puts("order: unavailable")
  catch
    :exit, _ -> IO.puts("order: unavailable")
  end

  defp print_stalled_lists(snapshot) do
    stalled = Map.get(snapshot, :stalled_lists, [])
    Enum.each(stalled, &IO.puts("QUEUE STALLED >1h with free slots: #{&1.name}"))
    update_stalled_attention(stalled)
  end

  defp update_stalled_attention(stalled) do
    topic = "system.queue.stalled_list"
    active? = AttentionSnapshot.active_system_attention?(topic)

    cond do
      stalled != [] and not active? ->
        names = Enum.map_join(stalled, ", ", & &1.name)
        Aiur.Signal.alert(topic, reason: "Queue lists stalled over one hour with free slots: #{names}", needs_attention: true, severity: "warning")

      stalled == [] and active? ->
        Aiur.Signal.alert("#{topic}.resolved", reason: "No queue lists remain stalled with free slots", needs_attention: false, severity: "info")

      true ->
        :ok
    end
  end

  defp print_instance_roster(opts) do
    if LeaseStore.configured?(), do: render_instance_roster(roster(opts))
  rescue
    _error -> IO.puts("INSTANCES unavailable (shared lease store could not be read)")
  end

  defp roster(opts) do
    case Keyword.fetch(opts, :instance_roster) do
      {:ok, result} -> result
      :error -> configured_roster()
    end
  end

  defp configured_roster do
    case Application.get_env(:aiur, :instance_roster_fun) do
      fun when is_function(fun, 0) -> fun.()
      _ -> Roster.list()
    end
  end

  defp render_instance_roster({:ok, %{observed_at: observed_at, age_ms: age_ms, instances: instances}}) do
    IO.puts("INSTANCES observed_at=#{DateTime.to_iso8601(observed_at)} age_ms=#{age_ms}")

    Enum.each(instances, fn row ->
      IO.puts(
        "  #{terminal_text(row.instance_id)} #{state_label(row.state)} #{terminal_text(row.version)} heartbeat_age_ms=#{row.age_ms} host=#{terminal_text(Map.get(row, :host_kind) || "unknown")} public_url=#{terminal_text(Map.get(row, :public_url) || "unavailable")} leader=#{Presentation.leader_label(Map.get(row, :leader?))} agents=#{Presentation.count(Map.get(row, :agent_count))}/#{Presentation.count(Map.get(row, :agent_capacity))} held_tickets=#{terminal_text(held_tickets(Map.get(row, :held_tickets)))} executor=#{Presentation.executor(Map.get(row, :executor_present))} projects=#{terminal_text(Presentation.projects(Map.get(row, :projects)))}"
      )

      Enum.each(Map.get(row, :agents) || [], fn agent ->
        IO.puts("    #{terminal_text(agent["identifier"] || "unknown ticket")} #{terminal_text(agent["state"] || "unknown")} observed_age_ms=#{row.age_ms}")
      end)
    end)
  end

  defp render_instance_roster({:error, :repository_unavailable}), do: IO.puts("INSTANCES unavailable (repository identity could not be resolved)")
  defp render_instance_roster({:error, _reason}), do: IO.puts("INSTANCES unavailable (shared lease store could not be read)")
  defp render_instance_roster(_disabled), do: :ok
  defp state_label(state), do: state |> to_string() |> String.upcase()
  defp held_tickets(tickets) when is_list(tickets), do: Enum.join(tickets, ",")
  defp held_tickets(_), do: "unknown"

  defp terminal_text(value) when is_binary(value) do
    Regex.replace(~r/[\x00-\x1F\x7F]/, value, fn control -> "\\x" <> Base.encode16(control) end)
  end

  defp terminal_text(value), do: value |> inspect(limit: 5, printable_limit: 120) |> terminal_text()

  # Every route dispatch is currently skipping for being at or below
  # `agent.usage_floor_percent` (#7504). Read live from the same readings
  # dispatch consults, so a route that has since reset stops appearing here.
  defp print_usage_floor_holds do
    Enum.each(UsageFloorGate.held_lines(), &IO.puts("USAGE FLOOR " <> &1))
  rescue
    _error -> IO.puts("USAGE FLOOR unavailable (usage readings could not be read)")
  end

  defp print_github_budget_scope do
    IO.puts(Access.fleet_budget_status_line(LeaseStore.configured?()))
  end

  defp header_sections(opts) do
    [
      listener: &Diagnostics.print_executor_listener_status/0,
      wakes: &ExecutorAttention.CLI.print_wake_status/0,
      commands: &Commands.print_projection_status/0,
      comment_trust: &Diagnostics.print_codeowners_trust/0,
      reload: &ReloadRejection.print_status/0,
      handoff: &Aiur.Handoff.CLI.print_latest/0,
      webhooks: &Webhooks.print_status/0,
      merge_policy: fn -> Aiur.MergePolicyCLI.print(Keyword.get(opts, :landing_watch_server, Aiur.LandingWatch)) end
    ]
  end

  defp footer_sections(opts) do
    [
      supervision: &Diagnostics.print_supervision_health/0,
      dispatch_order: &print_dispatch_order/0,
      ci_readiness: &Diagnostics.print_ci_readiness/0,
      build_gate: &Diagnostics.print_build_gate_status/0,
      disk: fn -> IO.puts(Aiur.DiskWatchdog.status_line()) end,
      hold_pressure: fn -> if Config.tracker_kind() == "github", do: HoldPressure.print_status() end,
      prewarm: &Diagnostics.print_prewarm_status/0,
      toolchain: &Aiur.Toolchain.print_status/0,
      operator_asks: fn -> Watch.print_blocking_asks(opts) end
    ]
  end

  # Supervision health owns the exit code; a section that could not be read at
  # all is a failed read, not a healthy one, so it fails the command too.
  defp status_exit_code(outcomes) do
    supervision =
      case Keyword.fetch!(outcomes, :supervision) do
        {fresh_or_stale, code} when fresh_or_stale in [:ok, :stale] and is_integer(code) -> code
        _unread -> 1
      end

    # The order line is advisory, so missing its deadline is not a failed read.
    unread? = outcomes |> Keyword.delete(:dispatch_order) |> Enum.any?(&match?({_name, :unavailable}, &1))
    if unread?, do: max(supervision, 1), else: supervision
  end

  defp print_polling_status(polling) do
    print_last_dispatch_poll(polling)
    print_polling_backoff(polling)
    print_class_intervals(polling)
  end

  defp print_last_dispatch_poll(polling) do
    case CapacityBinding.dispatch_poll_status(polling) do
      %{freshness: :never_polled} -> IO.puts("POLL last dispatch: never polled")
      %{age_seconds: nil} -> IO.puts("POLL last dispatch: unavailable")
      %{age_seconds: age, freshness: freshness} -> IO.puts("POLL last dispatch: #{age}s ago (#{freshness})")
    end
  end

  defp print_polling_backoff(%{
         checking?: false,
         idle_backoff: %{active?: true, factor: factor},
         effective_interval_ms: effective_ms,
         poll_interval_ms: base_ms,
         next_poll_in_ms: next_ms
       }) do
    IO.puts(
      "POLL idle backoff active: interval=#{Capacity.poll_seconds(effective_ms)}s " <>
        "base=#{Capacity.poll_seconds(base_ms)}s factor=#{factor}x next=#{Capacity.poll_seconds(next_ms)}s"
    )
  end

  defp print_polling_backoff(_polling), do: :ok

  # Per-class cadence (#2309): an operator can see that planning is on-demand
  # (0s) while dispatch is at 2 minutes without reading config. Present only when
  # the snapshot carries `class_intervals`; the live orchestrator snapshot always
  # does, test fixtures may not.
  defp print_class_intervals(%{class_intervals: class_intervals}) when is_map(class_intervals) and map_size(class_intervals) > 0 do
    line =
      class_intervals
      |> Enum.sort_by(fn {class, _ms} -> class end)
      |> Enum.map_join(" ", fn {class, ms} -> "#{class}=#{Capacity.poll_seconds(ms)}s" end)

    IO.puts("POLL class intervals: #{line}")
  end

  defp print_class_intervals(_polling), do: :ok

  # Concise one-line-per-agent activity summary — the built-in, headless
  # equivalent of the dashboard / `aiur-status` log-tailing skill. Pulls the
  # orchestrator snapshot (richer than `status/0`: work-state + latest
  # activity) and prints state + what each agent is doing right now.
  @spec agents(keyword()) :: :ok
  def agents(opts \\ []) do
    guarded("agents", fn ->
      print_status_wake_hint(opts)
      timeout_ms = control_query_timeout(opts, :snapshot_timeout_ms, @agents_timeout_ms)

      case fleet_view(opts, timeout_ms) do
        {:ok, %{running: running} = snapshot, freshness} when is_list(running) ->
          Aiur.AgentControlCLIFreshness.print(freshness, Map.get(snapshot, :global_pause))
          retrying = Map.get(snapshot, :retrying, [])
          idle = Map.get(snapshot, :idle, [])
          visible_idle = AgentsTable.visible_idle_rows(idle, Keyword.get(opts, :all, false))
          Capacity.print_resource_ceiling(Map.get(snapshot, :capacity))
          AgentsTable.print_agents_table(running ++ retrying ++ visible_idle)
          AgentsTable.print_idle_count(length(idle) - length(visible_idle))
          DispatchSelections.print(Map.get(snapshot, :capacity))
          exit_marker(0)

        {:ok, _snapshot, _freshness} ->
          report_control_query_failure(:unavailable, "agents", timeout_ms)

        {:error, error} ->
          report_control_query_failure(error, "agents", timeout_ms)
      end
    end)
  end

  # `aiur watch` — the server-side status board. Compiles one row per active
  # agent (state · complexity · activity-age · what it's doing) plus an
  # actionable section (needs-attention alerts, stuck agents, PR-ready) entirely
  # from aiur's own state — the orchestrator status snapshot + the persisted
  # alert feed — with no GitHub round-trip. `mode: :full` prints every row;
  # `mode: :changes` (the default) prints only rows whose state-level signature
  # changed since the previous call, keeping the periodic Executor pull cheap.
  @spec watch(keyword()) :: :ok
  def watch(opts \\ []) do
    guarded("watch", fn ->
      print_wake_hint(opts)
      timeout_ms = control_query_timeout(opts, :status_timeout_ms, @status_timeout_ms)

      with_fleet_view("watch", opts, timeout_ms, fn _snapshot, statuses ->
        Watch.print_watch_board(statuses, opts)
      end)
    end)
  end
end

defmodule Aiur.Orchestrator.TrackerHealthTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Aiur.GitHub.Connectivity, as: GitHubConnectivity
  alias Aiur.GitHub.Errors
  alias Aiur.Orchestrator.{Lifecycle, State, TrackerHealth}
  alias Aiur.Project.Context, as: ProjectContext
  alias Aiur.Signal.StoreOutage
  alias Aiur.Webhooks.ModeRegistry
  alias Aiur.Workflow

  test "a broker timeout becomes local health backoff rather than connectivity loss" do
    {:github, classification, detail} = reason = Errors.classify_error({:error, :github_budget_broker_timeout})
    state = TrackerHealth.note_github_connectivity_failure(%State{poll_interval_ms: 1_000}, :broker_probe, reason)
    assert state.github_connectivity.broker_probe == {:local_hold, 1}
    assert state.github_poll_delays.broker_probe > 0
    {_streaks, alerts} = GitHubConnectivity.note_failure(%{broker_probe: {classification, 2}}, :broker_probe, classification)
    assert alerts == []
    assert detail.reason == :github_budget_broker_timeout
  end

  test "uses the base interval when no GitHub delay is active" do
    state = %State{poll_interval_ms: 1_000, github_poll_delays: %{}, running: %{"issue-1" => %{}}}
    assert TrackerHealth.next_poll_delay_ms(state) == 1_000
  end

  test "uses the largest active GitHub delay" do
    state = %State{poll_interval_ms: 1_000, github_poll_delays: %{comments: 2_000, firehose: 3_000}, running: %{"issue-1" => %{}}}

    assert TrackerHealth.next_poll_delay_ms(state) == 3_000
  end

  test "widens the interval while the fleet is idle" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1
    }

    assert TrackerHealth.next_poll_delay_ms(state, idle_widen_factor: 5.0) == 600_000
  end

  test "an unreadable decision store shortens idle polling without bypassing a GitHub floor" do
    project = Aiur.Project.from_machine_entry(%{repo: "fixture/outage-polling", config: Workflow.workflow_file_path()}, "unused")
    store = Aiur.Commands.default_store()
    key = {:decision, {project.id, store}}
    refute StoreOutage.release?(key, true, now_ms: 1_000)
    on_exit(fn -> StoreOutage.release?(key, false) end)

    state = %State{
      poll_interval_ms: 120_000,
      dispatch_declines: %{"issue" => :blocked_on_decision},
      blocked_ticket_ids: :unavailable,
      poll_cycles_completed: 1
    }

    ProjectContext.with_project(project, fn ->
      opts = [now_ms: 591_000, idle_widen_factor: 5.0, repo: nil]
      assert %{delay_ms: 10_000, idle_backoff?: false} = TrackerHealth.poll_schedule(state, opts)
      assert TrackerHealth.next_poll_delay_ms(%{state | github_poll_delays: %{candidates: 15_000}}, opts) == 15_000
    end)
  end

  test "reads the idle widen factor from configured settings" do
    state = %State{
      poll_interval_ms: 30_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1
    }

    assert %{delay_ms: 150_000, idle_backoff?: true, idle_widen_factor: 5.0} =
             TrackerHealth.poll_schedule(state)
  end

  test "widens the interval when every parked agent is paused" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{
        "issue-1" => %{control: %{status: :paused}},
        "issue-2" => %{control: %{status: :completed}}
      },
      poll_cycles_completed: 1
    }

    assert TrackerHealth.next_poll_delay_ms(state, idle_widen_factor: 5.0) == 600_000
  end

  test "does not widen the interval while an agent is running" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{"issue-1" => %{}},
      poll_cycles_completed: 1
    }

    assert TrackerHealth.next_poll_delay_ms(state, idle_widen_factor: 5.0) == 120_000
  end

  test "a factor of one disables idle backoff" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1
    }

    assert %{delay_ms: 120_000, idle_backoff?: false} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 1.0)
  end

  # A freshly started daemon has observed no idleness: it must poll at the base
  # interval first and only back off once a full cycle has run with nothing to
  # do (#2138).
  test "does not widen before the first poll cycle completes" do
    state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}, running: %{}}

    assert %{delay_ms: 120_000, idle_backoff?: false} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  # A live fleet with claimable tickets is not idle — it simply has not looked.
  # Backing off there is exactly the "idles up to 20 minutes with work waiting"
  # defect, so dispatchable demand keeps the poll at the base interval (#2138).
  test "does not widen while dispatchable work is waiting" do
    issue = %Aiur.Issue{id: "issue-1", identifier: "owner/repo#1", title: "Work", state: "todo", labels: ["agent:todo"]}

    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1,
      last_polled_issues: %{"issue-1" => issue}
    }

    assert %{delay_ms: 120_000, idle_backoff?: false} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  # A cycle whose candidate fetch failed observed nothing, so the fleet must
  # not be treated as idle and backed off — an unobserved queue must never
  # count as an idle one (#2138 review P1, #2278). This is the daemon-side half
  # of the CLI's "has not polled yet" rule: a stale snapshot means the fleet has
  # not looked recently enough to know there is no work.
  test "does not widen while the candidate snapshot is stale (last fetch failed)" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1,
      candidate_snapshot_fresh?: false
    }

    assert %{delay_ms: 120_000, idle_backoff?: false} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  # The demand scan reads the snapshot the *last* poll produced. A ticket the
  # operator queued locally after that poll is not in it, so an empty snapshot
  # would report "no demand" for known work and widen the very poll that is the
  # only thing able to refresh it. A queued-demand hint keeps the cadence at the
  # base interval until the poll actually shows the ticket (#2640).
  test "does not widen while a locally queued ticket is still unseen by the poll" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1,
      last_polled_issues: %{},
      queued_demand_hints: %{"3" => 3}
    }

    assert %{delay_ms: 120_000, idle_backoff?: false} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  test "a queued hint survives an older denied snapshot until eligibility is observed" do
    old = %Aiur.Issue{id: "node-3", identifier: "3", title: "Old indexed view", state: "done", labels: ["agent:done"]}

    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1,
      last_polled_issues: %{"node-3" => old},
      next_poll_due_at_ms: System.monotonic_time(:millisecond) + 600_000
    }

    assert {:reply, _, queued} = Lifecycle.note_queued_demand(state, ["3"])
    assert %{delay_ms: 120_000, idle_backoff?: false} = TrackerHealth.poll_schedule(queued, idle_widen_factor: 5.0)
    assert TrackerHealth.prune_queued_demand_hints(queued).queued_demand_hints == %{"3" => 3}
    eligible = %{old | state: "todo", labels: ["agent:todo"]}
    observed = %{queued | last_polled_issues: %{"node-3" => eligible}}
    refute TrackerHealth.pending_queued_demand_hint?(observed)
    assert TrackerHealth.prune_queued_demand_hints(observed).queued_demand_hints == %{}
  end

  # A hint is a bounded promise, not a permanent override: a ticket the poll
  # never shows (label removed again, wrong number) stops pinning the cadence
  # once its cycle budget lapses.
  test "an expired queued-demand hint no longer forces the base interval" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 3,
      last_polled_issues: %{},
      queued_demand_hints: %{"3" => 3}
    }

    assert %{delay_ms: 600_000, idle_backoff?: true} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  test "prune_queued_demand_hints drops satisfied and expired hints and keeps pending ones" do
    seen = %Aiur.Issue{id: "node-3", identifier: "3", title: "Seen", state: "todo", labels: ["agent:todo"]}

    state = %State{
      poll_cycles_completed: 2,
      last_polled_issues: %{"node-3" => seen},
      queued_demand_hints: %{"3" => 4, "4" => 2, "5" => 4}
    }

    assert %State{queued_demand_hints: %{"5" => 4}} = TrackerHealth.prune_queued_demand_hints(state)
    assert %State{queued_demand_hints: %{}} = TrackerHealth.prune_queued_demand_hints(%State{})
  end

  # A globally paused fleet cannot dispatch even with tickets waiting, so it
  # still backs off; unpausing wakes a prompt poll instead (#2138).
  test "widens a paused fleet even with tickets waiting" do
    issue = %Aiur.Issue{id: "issue-1", identifier: "owner/repo#1", title: "Work", state: "todo", labels: ["agent:todo"]}

    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{},
      running: %{},
      poll_cycles_completed: 1,
      globally_paused: true,
      last_polled_issues: %{"issue-1" => issue}
    }

    assert %{delay_ms: 600_000, idle_backoff?: true} =
             TrackerHealth.poll_schedule(state, idle_widen_factor: 5.0)
  end

  test "idle and webhook widen factors compose before GitHub floors apply" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{comments: 900_000},
      running: %{},
      poll_cycles_completed: 1
    }

    assert TrackerHealth.next_poll_delay_ms(state,
             repo: "aiur-team/aiur",
             transport: :webhook,
             widen_factor: 2.0,
             idle_widen_factor: 5.0
           ) == 1_200_000
  end

  # GitHub's X-Poll-Interval is a floor ("do not poll faster than this"), not a
  # target. Every successful firehose poll records it — 60s by default — so
  # treating it as the interval outright made `polling.interval_seconds` dead
  # config for any value above 60s, silently defeating the widening this epic
  # exists to deliver.
  test "a configured interval wider than GitHub's floor still wins" do
    state = %State{poll_interval_ms: 120_000, github_poll_delays: %{firehose: 60_000}, running: %{"issue-1" => %{}}}

    assert TrackerHealth.next_poll_delay_ms(state) == 120_000
  end

  test "GitHub's floor still wins when it is wider than the configured interval" do
    state = %State{poll_interval_ms: 30_000, github_poll_delays: %{firehose: 60_000}, running: %{"issue-1" => %{}}}

    assert TrackerHealth.next_poll_delay_ms(state) == 60_000
  end

  test "a rate-limit backoff longer than the configured interval is still respected" do
    state = %State{
      poll_interval_ms: 120_000,
      github_poll_delays: %{firehose: 60_000, comments: 900_000},
      running: %{"issue-1" => %{}}
    }

    assert TrackerHealth.next_poll_delay_ms(state) == 900_000
  end

  # Criterion 5 of #1680: delivery silence past the threshold must raise an
  # alert *and* restore the tighter poll interval automatically. These drive the
  # real `ModeRegistry` rather than stubbing a transport, because the thing worth
  # proving is that the orchestrator's own tick reads the registry the silence
  # sweep writes to — a stubbed transport would pass against a `next_poll_delay_ms`
  # that never consults it.
  describe "note_github_connectivity_failure/3 classification" do
    # #2429 acceptance: a local budget hold is not connectivity. It must
    # classify as `:local_hold`, back off only until its own `reset_at` (never
    # the exponential escalation curve), and emit no `connectivity_lost` blocker.
    test "a raw local budget hold is :local_hold and backs off to its reset_at" do
      reset_at = DateTime.add(DateTime.utc_now(), 30, :second)
      hold = %{reason: :shared_budget, resource: "core", reset_at: reset_at}
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}, github_connectivity: %{}}

      state = TrackerHealth.note_github_connectivity_failure(state, :candidates, {:aiur, :locally_held, hold})

      assert state.github_connectivity[:candidates] == {:local_hold, 1}

      delay = state.github_poll_delays[:candidates]
      assert_in_delta 30_000, delay, 1_000
      refute delay == GitHubConnectivity.max_backoff_ms()
    end

    test "the Errors.classify_error :local_hold shape is :local_hold and backs off to its reset_at" do
      reset_at = DateTime.add(DateTime.utc_now(), 30, :second)
      hold = %{reason: :shared_budget, resource: "core", reset_at: reset_at}
      reason = {:github, :local_hold, %{reason: {:aiur, :locally_held, hold}, hold: hold}}
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}, github_connectivity: %{}}

      state = TrackerHealth.note_github_connectivity_failure(state, :candidates, reason)

      assert state.github_connectivity[:candidates] == {:local_hold, 1}
      assert_in_delta 30_000, state.github_poll_delays[:candidates], 1_000
    end

    test "a locally_held reason wrapped by the legacy transport classifier is still :local_hold" do
      hold = %{reason: :shared_budget, resource: "core", reset_at: DateTime.add(DateTime.utc_now(), 30, :second)}
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}, github_connectivity: %{}}

      state =
        TrackerHealth.note_github_connectivity_failure(
          state,
          :candidates,
          {:github, :transport, %{reason: {:aiur, :locally_held, hold}}}
        )

      assert state.github_connectivity[:candidates] == {:local_hold, 1}
    end

    # #2429 F2: an unclassified reason must not silently become `:transport`. It
    # is surfaced with its raw term and backed off conservatively at the base
    # interval, never escalated as lost connectivity.
    test "an unclassified reason logs its raw term instead of becoming transport" do
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}, github_connectivity: %{}}

      log =
        capture_log(fn ->
          state =
            TrackerHealth.note_github_connectivity_failure(state, :candidates, {:unknown, :reason})

          assert state.github_connectivity[:candidates] == {:unclassified, 1}
          assert state.github_poll_delays[:candidates] == 1_000
        end)

      assert log =~ "github_connectivity_unclassified"
      assert log =~ "{:unknown, :reason}"
    end
  end

  describe "webhook-backed widening and automatic restore" do
    @repo "aiur-team/webhook-cutover"

    defp start_registry(opts \\ []) do
      test = self()
      name = :"tracker_health_registry_#{System.unique_integer([:positive])}"

      defaults = [
        name: name,
        configured_repos: [@repo],
        silence_threshold_ms: 900_000,
        sweep_interval_ms: 3_600_000,
        alert_fun: fn alert_name, message, alert_opts ->
          send(test, {:alert, alert_name, message, alert_opts})
          :ok
        end
      ]

      {:ok, _pid} = start_supervised({ModeRegistry, Keyword.merge(defaults, opts)})
      name
    end

    defp at(seconds), do: DateTime.add(~U[2026-08-10 12:00:00Z], seconds, :second)

    defp delay(registry, state),
      do: TrackerHealth.next_poll_delay_ms(state, repo: @repo, server: registry, widen_factor: 2.0, idle_widen_factor: 1.0)

    test "a proven repo widens, silence degrades it, and the base interval comes back" do
      registry = start_registry()
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}}

      # Configured but never delivered: full rate, unchanged by this epic.
      assert delay(registry, state) == 120_000

      {:ok, _mode} = ModeRegistry.record_delivery(@repo, server: registry, at: at(0))
      assert delay(registry, state) == 240_000

      # Corroboration: the poller published events the webhook never carried.
      {:ok, _mode} = ModeRegistry.record_activity(@repo, server: registry, at: at(1_000))
      {:ok, [@repo]} = ModeRegistry.sweep(registry, at(2_000))

      assert_received {:alert, "webhook.degraded", message, alert_opts}
      assert message =~ @repo
      assert alert_opts[:needs_attention]

      # The restore is the point: no operator action, no separate code path.
      assert delay(registry, state) == 120_000

      # And a delivery after degradation widens it again.
      {:ok, _mode} = ModeRegistry.record_delivery(@repo, server: registry, at: at(2_001))
      assert_received {:alert, "webhook.recovered", _message, _opts}
      assert delay(registry, state) == 240_000
    end

    test "a GitHub floor wider than the widened interval still wins" do
      registry = start_registry()
      {:ok, _mode} = ModeRegistry.record_delivery(@repo, server: registry, at: at(0))

      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{comments: 900_000}}

      assert delay(registry, state) == 900_000
    end

    test "widening never applies to a repo that only polls" do
      registry = start_registry(configured_repos: [])
      state = %State{poll_interval_ms: 120_000, github_poll_delays: %{}}

      assert delay(registry, state) == 120_000
    end
  end
end

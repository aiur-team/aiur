defmodule Aiur.AgentTriggersTest do
  use Aiur.TestSupport

  import Aiur.GitHub.DispatchAuthorization.TestFixtures, only: [authorize_with_events: 4, labeled_event: 4]

  alias Aiur.{AgentTriggers, Config.Schema, Events.Exchange, GitHub.DispatchAuthorization, GitHub.Issues, Issue, Project}
  alias Aiur.Orchestrator.{Dispatcher, State, StatusCLI, StatusReport, TrackerTasks}
  alias AiurWeb.AgentConversations

  @event "system.release.failed"
  @clock_at_monday DateTime.to_unix(~U[2026-11-30 00:00:00Z], :millisecond)

  setup do
    root = Aiur.TestSupport.tmp_root!("agent-triggers")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    exchange = start_supervised!({Exchange, []})
    %{root: root, exchange: exchange}
  end

  test "weekly schedule starts once per UTC window across a daemon restart", ctx do
    clock = :atomics.new(1, signed: true)
    :atomics.put(clock, 1, @clock_at_monday - 1)
    triggers = triggers!(%{"schedule" => "weekly"})
    opts = [clock: fn -> :atomics.get(clock, 1) end]

    worker!(ctx, triggers, opts)
    assert_received {:create, first}
    assert_submitted(ctx.root, 1)
    stop_supervised!(:trigger_worker)

    pid = worker!(ctx, triggers, opts)
    tick(pid)
    refute_received {:create, _}
    assert_submitted(ctx.root, 1)

    :atomics.put(clock, 1, @clock_at_monday)
    tick(pid)
    assert_received {:create, next}
    assert first.body != next.body
    assert_submitted(ctx.root, 2)
  end

  test "event starts once for each matching event id across a restart", ctx do
    triggers = triggers!(%{"event" => @event})
    pid = worker!(ctx, triggers)
    publish(ctx, pid, "system.release.other", 81)
    refute_received {:create, _}

    publish(ctx, pid, @event, 81)
    assert_received {:create, first}
    assert_submitted(ctx.root, 1)
    stop_supervised!(:trigger_worker)

    pid = worker!(ctx, triggers)
    publish(ctx, pid, @event, 81)
    refute_received {:create, _}
    assert_submitted(ctx.root, 1)

    publish(ctx, pid, @event, 82)
    assert_received {:create, next}
    assert first.body != next.body
    refute next.body =~ "untrusted event payload"
    assert_submitted(ctx.root, 2)
  end

  test "an event filed before a failed notification is reconciled on restart", ctx do
    triggers = triggers!(%{"event" => @event})
    parent = self()
    fail_notify = fn _, _, _ -> {:error, :unavailable} end
    opts = conversation_opts(parent, ctx.root)
    pid = worker!(ctx, triggers, start: fn params, since -> AgentConversations.start(params, Keyword.merge(opts, notify: fail_notify, lookup_since: since)) end)
    publish(ctx, pid, @event, 83)
    assert_received {:create, _}
    assert {:error, :enoent} = File.ls(Path.join(ctx.root, "agent-triggers/completed"))
    stop_supervised!(:trigger_worker)

    worker!(ctx, triggers)
    refute_received {:create, _}
    assert_submitted(ctx.root, 1)
    assert File.ls!(Path.join(ctx.root, "agent-triggers/pending")) == []
  end

  test "created ticket is authorized, takes a normal slot, and appears in agents", ctx do
    triggers = triggers!(%{"schedule" => "weekly"})
    worker!(ctx, triggers)
    assert_received {:create, attrs}
    issue = normalized(attrs)
    assert issue.state == "todo"
    assert "complexity:3" in issue.labels
    issue = authorize_with_receipt(issue, ctx.root)
    assert issue.dispatch_authorization_source == "local_provenance"
    assert issue.dispatch_authorized?

    other = %Issue{id: "12", identifier: "12", title: "Waiting ticket", state: "todo"}
    {state, runner} = dispatch(issue, other)

    try do
      assert_agent_row(state, issue)
    after
      send(runner, :release)
      ref = state.running[issue.id].ref
      receive_barrier({:DOWN, ^ref, :process, ^runner, _reason})
    end
  end

  test "config rejects ambiguous sources and unknown bundled skills" do
    valid = trigger(%{"schedule" => "daily"})
    assert {:ok, %{agent_triggers: [%{schedule: "daily", skill: "ce-optimize"}]}} = Schema.parse(config([valid]))

    for {attrs, message} <- [
          {%{"event" => @event}, "exactly one"},
          {%{"skill" => "typo"}, "agent_triggers.0.skill"},
          {%{"schedule" => "tomorrow"}, "agent_triggers.0.schedule"}
        ] do
      assert {:error, {:invalid_workflow_config, error}} = Schema.parse(config([Map.merge(valid, attrs)]))
      assert error =~ message
    end

    assert {:error, {:invalid_workflow_config, error}} = Schema.parse(config([valid, valid]))
    assert error =~ "trigger names must be unique"
  end

  defp worker!(ctx, triggers, opts \\ []) do
    parent = self()

    defaults = [
      name: nil,
      triggers: triggers,
      exchange: ctx.exchange,
      state_dir: {:ok, ctx.root},
      leader?: fn -> true end,
      clock: fn -> @clock_at_monday end,
      start: fn params, since -> AgentConversations.start(params, [lookup_since: since] ++ conversation_opts(parent, ctx.root)) end
    ]

    pid = start_supervised!(Supervisor.child_spec({AgentTriggers, Keyword.merge(defaults, opts)}, id: :trigger_worker))
    :sys.get_state(pid)
    pid
  end

  defp conversation_opts(parent, root) do
    [
      trigger?: true,
      receipt_dir: {:ok, root},
      label_prefix: "agent",
      repository: fn -> {:ok, {"owner", "repo"}} end,
      find_issue: fn _, lookup_opts ->
        assert {:ok, _, _} = DateTime.from_iso8601(lookup_opts[:since])
        {:ok, nil}
      end,
      create_issue: fn attrs, _ ->
        send(parent, {:create, attrs})
        {:ok, %{"number" => 11, "url" => "https://github.com/owner/repo/issues/11"}}
      end,
      notify: fn _, _, _ -> :ok end,
      publish: fn _, _, _ -> :ok end,
      refresh: fn -> :ok end
    ]
  end

  defp tick(pid) do
    send(pid, :tick)
    :sys.get_state(pid)
  end

  defp publish(ctx, pid, topic, id) do
    Exchange.publish(topic, %{topic: topic, id: id, body: "untrusted event payload"}, ctx.exchange)
    :sys.get_state(pid)
  end

  defp assert_submitted(root, count) do
    dir = Path.join(root, "agent-triggers/completed")
    files = File.ls!(dir)
    assert length(files) == count

    for file <- files do
      assert {:ok, %{"name" => "optimizer", "ticket" => "11"}} = Aiur.JsonStore.read(Path.join(dir, file))
    end
  end

  defp authorize_with_receipt(issue, root) do
    DispatchAuthorization.clear_cache()
    Project.Context.put(%Project{id: "owner/repo", repo: "owner/repo", config_path: "", state_root: root})
    label_event = labeled_event(1, "agent:todo", "daemon[bot]", DateTime.to_iso8601(DateTime.utc_now()))
    authorize_with_events(issue, [label_event], ["operator"], daemon_account: "daemon[bot]", bot_account: "agent-bot")
  after
    Project.Context.delete()
    DispatchAuthorization.clear_cache()
  end

  defp normalized(attrs) do
    Issues.normalize_issue(
      %{
        "number" => 11,
        "title" => attrs.title,
        "body" => attrs.body,
        "state" => "open",
        "html_url" => "https://github.com/owner/repo/issues/11",
        "labels" => Enum.map(attrs.labels, &%{"name" => &1}),
        "user" => %{"login" => "daemon[bot]"}
      },
      "owner",
      "repo",
      "agent"
    )
  end

  defp dispatch(issue, other) do
    test = self()

    runner = fn ticket, _, _ ->
      send(test, {:worker, ticket.id, self()})
      receive do: (:release -> :ok)
    end

    opts = [
      issue_fetcher: fn [id] -> {:ok, [if(id == issue.id, do: issue, else: other)]} end,
      blocked_by_hydrator: fn candidate -> {:ok, candidate} end,
      runner: runner,
      todo_dispatch_tracker: Aiur.Memory.Tracker
    ]

    initial = %State{snapshot_key: self(), max_concurrent_agents: 1, effective_concurrent_agents: 1}
    pending = Dispatcher.choose_issues(initial, [issue], opts)
    [ref] = Map.keys(pending.tracker_tasks)
    receive_barrier({^ref, result})
    {:handled, started} = TrackerTasks.result(pending, ref, result)
    id = issue.id
    receive_barrier({:worker, ^id, runner_pid})
    {Dispatcher.choose_issues(started, [other], opts), runner_pid}
  end

  defp assert_agent_row(state, issue) do
    assert Map.keys(state.running) == [issue.id]
    snapshot = state |> StatusReport.snapshot_input() |> StatusReport.snapshot_payload()
    assert Enum.any?(snapshot.running, &(&1.identifier == issue.identifier and &1.title == issue.title))
    assert %{active: 1, available: 0} = snapshot.capacity
    output = ExUnit.CaptureIO.capture_io(fn -> StatusCLI.agents(fleet_view: {:ok, snapshot, %{status: :current}}) end)
    assert output =~ ~r/^#11 +agent:in-progress/m
  end

  defp triggers!(attrs) do
    assert {:ok, settings} = Schema.parse(config([trigger(attrs)]))
    settings.agent_triggers
  end

  defp config(triggers), do: %{"tracker" => %{"kind" => "github"}, "agent_triggers" => triggers}
  defp trigger(attrs), do: Map.merge(%{"name" => "optimizer", "skill" => "ce-optimize", "prompt" => "Review recent runs", "complexity" => 3}, attrs)
end

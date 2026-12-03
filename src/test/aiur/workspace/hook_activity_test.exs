defmodule Aiur.Workspace.HookActivityTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.{Issue, Orchestrator, Shell, Workflow, WorkflowStore}
  alias Aiur.Orchestrator.{State, StatusReport}
  alias Aiur.Orchestrator.StatusCLI.{AgentsTable, StatusTable}
  alias Aiur.OrchestratorStatusSupport
  alias Aiur.Workspace.Hooks

  defmodule AlertSink do
    def emit_custom(topic, message, opts) do
      recipient = Application.fetch_env!(:aiur, :signal)[:test_pid]
      send(recipient, {:hook_alert, topic, message, opts, System.monotonic_time(:millisecond)})
      :ok
    end
  end

  setup do
    root = Aiur.TestSupport.tmp_root!("hook_activity")
    pid = Process.whereis(Orchestrator)
    original = :sys.get_state(pid)
    signal = Application.fetch_env!(:aiur, :signal)
    Application.put_env(:aiur, :signal, Keyword.merge(signal, alert_sink: AlertSink, test_pid: self()))

    on_exit(fn ->
      :sys.replace_state(pid, &%{&1 | running: original.running, poll_frozen: original.poll_frozen})
      Application.put_env(:aiur, :signal, signal)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    %{root: root, server: pid, issue: %Issue{id: "hook-17", identifier: "17", state: "in-progress", title: "Workspace clone"}}
  end

  test "an actual after_create hook replaces provider startup in status and clears on failure", ctx do
    {workspace, release, command} = hook_command(ctx, "exit 17")
    write_workflow_file!(Workflow.workflow_file_path(), workspace_root: ctx.root, hook_after_create: command)

    task = launch_hook(ctx, fn issue_context -> Hooks.run_after_create(workspace, issue_context, true, nil) end)
    state = await_hook(ctx, "after_create")
    [status] = StatusReport.agent_statuses(state)
    assert %{name: "after_create", started_at: %DateTime{}} = status.workspace_hook

    assert capture_io(fn -> StatusTable.print_status_table([status]) end) =~ ~r/workspace hook running \d+s \(after_create\)/
    assert %{running: [row]} = StatusReport.snapshot_payload(StatusReport.snapshot_input(state))
    assert capture_io(fn -> AgentsTable.print_agents_table([row]) end) =~ ~r/workspace hook running \d+s \(after_create\)/

    File.touch!(release)
    assert {:error, {:workspace_hook_failed, "after_create", 17, ""}} = Task.await(task)
    assert OrchestratorStatusSupport.eventually?(fn -> is_nil(current_hook(ctx)) end)
    assert [row] = StatusReport.agent_statuses(:sys.get_state(ctx.server))
    assert AgentsTable.agent_activity(row) == "(starting provider; no live turn yet)"
  end

  test "a running before_run hook alerts once after the configured threshold", ctx do
    threshold_ms = 250
    {workspace, release, command} = hook_command(ctx, "exit 0")
    path = Workflow.workflow_file_path()
    write_workflow_file!(path, workspace_root: ctx.root)
    yaml = String.replace(File.read!(path), "hooks:\n", "hooks:\n  slow_alert_ms: #{threshold_ms}\n")
    write_workflow_file_atomic!(path, yaml)
    assert :ok = WorkflowStore.force_reload()

    task = launch_hook(ctx, fn issue_context -> Hooks.run_hook(command, workspace, issue_context, "before_run", nil) end)
    state = await_hook(ctx, "before_run")
    started_ms = state.running[ctx.issue.id].workspace_hook.started_ms

    assert_receive {:hook_alert, "ticket.17.workspace.hook_slow", message, opts, emitted_ms}, 2_000
    assert message =~ ~r/^#17 workspace hook running \d+s \(before_run\)$/
    assert opts[:needs_attention] and opts[:issue] == "17"
    assert emitted_ms - started_ms >= threshold_ms
    assert current_hook(ctx).name == "before_run"
    refute_receive {:hook_alert, "ticket.17.workspace.hook_slow", _, _, _}, threshold_ms * 2

    File.touch!(release)
    assert :ok = Task.await(task)
    assert OrchestratorStatusSupport.eventually?(fn -> is_nil(current_hook(ctx)) end)
  end

  defp hook_command(ctx, finish) do
    workspace = Path.join(ctx.root, "workspace")
    release = Path.join(ctx.root, "release")
    File.mkdir_p!(workspace)
    {workspace, release, "count=0; until test -f #{Shell.escape(release)}; do count=$((count + 1)); test $count -lt 120 || exit 99; sleep 0.05; done; #{finish}"}
  end

  defp launch_hook(ctx, fun) do
    task =
      Task.async(fn ->
        receive do
          :run -> fun.(%{issue_id: ctx.issue.id, issue_identifier: ctx.issue.identifier})
        after
          5_000 -> exit(:launch_timeout)
        end
      end)

    entry = %{pid: task.pid, issue: ctx.issue, identifier: ctx.issue.identifier, started_at: DateTime.utc_now(), control: %{status: :working}}
    :sys.replace_state(ctx.server, fn state -> %{state | running: %{ctx.issue.id => entry}, poll_frozen: true} end)
    send(task.pid, :run)
    task
  end

  defp await_hook(ctx, name) do
    assert OrchestratorStatusSupport.eventually?(fn -> match?(%{name: ^name}, current_hook(ctx)) end)
    :sys.get_state(ctx.server)
  end

  defp current_hook(ctx) do
    %State{running: running} = :sys.get_state(ctx.server)
    get_in(running, [ctx.issue.id, :workspace_hook])
  end
end

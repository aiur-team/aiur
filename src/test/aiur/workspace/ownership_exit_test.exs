defmodule Aiur.Workspace.OwnershipExitTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO
  import Aiur.WipPreservationFixtures, only: [assert_eventually: 1]

  alias Aiur.AgentRunner.WorkspaceGuard
  alias Aiur.Workspace.{HostLock, Ownership}
  alias Aiur.Workspace.Ownership.Store

  setup do
    root = Aiur.TestSupport.tmp_root!("ownership-exit")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    ticket = "EXIT-#{System.unique_integer([:positive])}"
    issue = %Issue{id: ticket, identifier: ticket, state: "todo"}
    %{root: root, workspace: Path.join(root, ticket), ticket: ticket, issue: issue}
  end

  test "a worker owns the after-create hook port until timeout, then the ticket can dispatch again", ctx do
    hook_pid_file = Path.join(ctx.root, "hook.pid")

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: ctx.root,
      hook_timeout_ms: 1_000,
      hook_after_create: "echo $$ > #{Aiur.Shell.escape(hook_pid_file)}; exec sleep 30"
    )

    %{issue: issue} = ctx
    recipient = self()

    attempt =
      Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn ->
        WorkspaceGuard.run(issue, recipient, [], nil, fn _ownership, _opts, lifecycle ->
          Workspace.create_for_issue(issue, nil, lifecycle: lifecycle)
        end)
      end)

    on_exit(fn -> if Process.alive?(attempt.pid), do: Process.exit(attempt.pid, :kill) end)
    assert_eventually(fn -> File.exists?(hook_pid_file) end)
    hook_pid = hook_pid_file |> File.read!() |> String.trim() |> String.to_integer()

    runner_owned_port? =
      Enum.any?(Port.list(), fn port ->
        Port.info(port, :os_pid) == {:os_pid, hook_pid} and Port.info(port, :connected) == {:connected, attempt.pid}
      end)

    assert {:ok, old_lease} = Ownership.current(ctx.ticket)
    assert {:error, {:workspace_hook_timeout, "after_create", 1_000}} = Task.await(attempt, 5_000)
    assert :none = Ownership.current(ctx.ticket)
    assert :none = HostLock.holder(ctx.workspace)
    assert {:ok, nil} = Store.get(ctx.ticket)

    assert :ok =
             WorkspaceGuard.run(ctx.issue, self(), [], nil, fn lease, _opts, _lifecycle ->
               assert lease.generation > old_lease.generation
               :ok
             end)

    assert runner_owned_port?
  end

  @tag :real_proc
  test "an unrecorded local provider hold stays retained without querying the orchestrator", ctx do
    File.mkdir_p!(ctx.workspace)
    parent = self()
    workspace = ctx.workspace
    ticket = ctx.ticket

    owner =
      start_owner(fn ->
        {:ok, lease} = Ownership.claim(ticket, Ownership.Registry, orchestrator: parent)
        {:ok, lock} = HostLock.acquire(workspace, ticket)
        :ok = Ownership.track_host_lock(lease, lock)
        :ok = Ownership.expect_provider(lease, :local)
        send(parent, {:claimed, lease})
      end)

    assert_receive {:claimed, lease}, 2_000
    port = open_workspace_port(workspace)
    assert_receive {^port, {:data, "ready\n"}}, 2_000
    assert {:waiting, guardian, generation} = Ownership.wait_for_release(ticket, self())
    assert generation == lease.generation

    Process.exit(owner, :kill)
    assert_eventually(fn -> match?({:ok, %{generation: ^generation, phase: :reaping}}, Ownership.current(ticket)) end)
    assert {:ok, %{ticket: ^ticket}} = HostLock.holder(workspace)

    Port.command(port, "\n")
    assert_receive {^port, {:exit_status, 0}}, 2_000
    refute_receive {:"$gen_call", _from, {:workspace_running?, ^ticket}}, 1_100
    assert {:ok, %{generation: ^generation, phase: :reaping}} = Ownership.current(ticket)
    assert {:ok, %{ticket: ^ticket}} = HostLock.holder(workspace)

    assert {:ok, :same_daemon_idle} = Ownership.recover_hold(ticket, generation, Aiur.Orchestrator.server())
    assert_receive {:workspace_ownership_available, ^ticket, ^guardian, ^generation}, 3_000
    assert :none = Ownership.current(ticket)
    assert :none = HostLock.holder(workspace)
    assert {:ok, nil} = Store.get(ticket)
  end

  @tag :real_proc
  test "same-boot recovery refuses a live workspace process and releases the idle generation", ctx do
    File.mkdir_p!(ctx.workspace)
    parent = self()
    %{workspace: workspace, ticket: ticket} = ctx

    owner =
      start_owner(fn ->
        {:ok, lease} = Ownership.claim(ticket)
        {:ok, lock} = HostLock.acquire(workspace, ticket)
        :ok = Ownership.track_host_lock(lease, lock)
        :ok = Ownership.expect_provider(lease, :local)
        send(parent, {:claimed, lease})
      end)

    assert_receive {:claimed, lease}, 2_000
    generation = lease.generation
    live_worker = capture_io(fn -> Aiur.AgentControlCLI.recover_workspace(ticket, generation) end)
    assert live_worker =~ "__AIUR_CONTROL_EXIT__:1"
    assert {:ok, %{generation: ^generation}} = Ownership.current(ticket)
    port = open_workspace_port(workspace)
    assert_receive {^port, {:data, "ready\n"}}, 2_000
    Process.exit(owner, :kill)
    assert_eventually(fn -> match?({:ok, %{generation: ^generation, phase: :reaping}}, Ownership.current(ticket)) end)

    refused = capture_io(fn -> Aiur.AgentControlCLI.recover_workspace(ticket, generation) end)
    assert refused =~ "__AIUR_CONTROL_EXIT__:1"
    assert {:ok, %{generation: ^generation}} = Ownership.current(ticket)

    Port.command(port, "\n")
    assert_receive {^port, {:exit_status, 0}}, 2_000
    # A provider can change its cwd while retaining its workspace port.
    moved_port = open_workspace_port(ctx.root, [{"AIUR_AGENT_WORKSPACE", workspace}])
    assert_receive {^moved_port, {:data, "ready\n"}}, 2_000
    assert capture_io(fn -> Aiur.AgentControlCLI.recover_workspace(ticket, generation) end) =~ "__AIUR_CONTROL_EXIT__:1"
    Port.command(moved_port, "\n")
    assert_receive {^moved_port, {:exit_status, 0}}, 2_000

    released = capture_io(fn -> Aiur.AgentControlCLI.recover_workspace(ticket, generation) end)
    assert released =~ "proof=same_daemon_idle"
    assert released =~ "__AIUR_CONTROL_EXIT__:0"
    assert :none = HostLock.holder(workspace)
    assert :none = Ownership.current(ticket)
    assert {:ok, nil} = Store.get(ticket)
  end

  test "a claim that times out during receipt persistence is cleaned up after the write", ctx do
    parent = self()
    pause_sync = start_supervised!({Agent, fn -> false end})

    sync = fn ->
      if Agent.get_and_update(pause_sync, fn pause? -> {pause?, false} end) do
        send(parent, :receipt_sync_started)

        receive do
          :finish_receipt_sync -> :ok
        end
      else
        :ok
      end
    end

    store = start_supervised!({Store, name: nil, state_dir: Path.join(ctx.root, "receipts"), sync_fun: sync})
    on_exit(fn -> send(store, :finish_receipt_sync) end)
    Agent.update(pause_sync, fn _ -> true end)

    ticket = ctx.ticket

    owner =
      start_owner(fn ->
        send(parent, {:claim_result, Ownership.claim(ticket, Ownership.Registry, store: store)})
      end)

    assert_receive :receipt_sync_started, 2_000
    assert_receive {:claim_result, claim_result}, 6_000
    send(store, :finish_receipt_sync)

    assert_eventually(fn -> Ownership.current(ticket) == :none and Store.get(ticket, store) == {:ok, nil} end)
    assert Process.alive?(owner)
    assert {:error, {:workspace_ownership_unavailable, :claim_timeout}} = claim_result
    assert {:ok, replacement} = Ownership.claim(ticket, Ownership.Registry, store: store)
    assert :ok = Ownership.release(replacement)
  end

  defp start_owner(fun) do
    supervisor = start_supervised!({Task.Supervisor, []})

    {:ok, pid} =
      Task.Supervisor.start_child(supervisor, fn ->
        fun.()

        receive do
          :stop -> :ok
        end
      end)

    pid
  end

  defp open_workspace_port(workspace, env \\ []) do
    Port.open({:spawn_executable, System.find_executable("sh")}, [
      :binary,
      :exit_status,
      {:cd, workspace},
      {:env, Enum.map(env, fn {name, value} -> {String.to_charlist(name), String.to_charlist(value)} end)},
      {:args, ["-c", "printf 'ready\\n'; read stop"]}
    ])
  end
end

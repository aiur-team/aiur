defmodule Aiur.Claude.Repl.LauncherTest do
  # This file changes `:process_reaper_registrations` in one scenario, so it
  # remains serial until application-environment isolation is addressed.
  use ExUnit.Case, async: false

  alias Aiur.Claude.Repl.Launcher
  alias Aiur.{ProcessReaper, Tmux}
  import Aiur.TestSupport, only: [receive_barrier: 1]

  setup do
    test_pid = self()
    name = Module.concat(__MODULE__, :"Inst#{System.unique_integer([:positive])}")
    reaper = Module.concat(__MODULE__, :"Reaper#{System.unique_integer([:positive])}")

    {:ok, _pid} =
      start_supervised({Tmux, [transport: {:mock, test_pid, :infinity}, name: name, session: "test"]})

    {:ok, _pid} = start_supervised({ProcessReaper, name: reaper})
    %{tmux: name, reaper: reaper}
  end

  defp respond(tmux, body) do
    send(GenServer.whereis(tmux), {:tmux_mock_data, "%begin 1 1 0\n#{body}%end 1 1 0\n"})
  end

  defp respond_error(tmux, body) do
    send(GenServer.whereis(tmux), {:tmux_mock_data, "%begin 1 1 0\n%error 1 1 0\n#{body}%end 1 1 0\n"})
  end

  # Drain capture-pane polls (no ready prompt) until kill-pane arrives.
  defp drain_until_kill(tmux, pane, task) do
    receive do
      {:tmux_mock_out, "capture-pane -p -t " <> ^pane} ->
        respond(tmux, "still booting\n")
        drain_until_kill(tmux, pane, task)

      {:tmux_mock_out, "display-message -p -t " <> pane_query} ->
        assert pane_query == "#{pane} \#{pane_pid}"
        respond(tmux, "5050\n")
        drain_until_kill(tmux, pane, task)

      {:tmux_mock_out, "kill-pane -t " <> ^pane} ->
        respond(tmux, "")
        receive_barrier({:tmux_mock_out, pane_query})
        assert pane_query == "display-message -p -t #{pane} \#{pane_pid}"
        respond_error(tmux, "no pane\n")
        assert {:error, :repl_not_ready} = Task.await(task, :infinity)
    end
  end

  test "readiness timeout kills the pane and returns {:error, :repl_not_ready}", %{tmux: tmux} do
    ws = Path.expand(System.tmp_dir!())

    task =
      Task.async(fn ->
        Launcher.start_session(ws,
          tmux: tmux,
          process_group_fun: fn pid -> pid end,
          # The pane pid below is fabricated, so every teardown seam that would
          # signal or probe the host process table is stubbed: on a busy machine
          # that pid and process group can belong to somebody else's process.
          group_alive_fun: fn _pid -> false end,
          group_cleanup_fun: fn _pgid, _identity, _pane_proven? -> :ok end,
          tree_kill_fun: fn _os_pid -> :ok end,
          pid_alive_fun: fn _os_pid -> false end,
          window_name: "aiur-repl-test",
          ready_timeout_ms: 0,
          projects_dir: "/nonexistent"
        )
      end)

    receive_barrier({:tmux_mock_out, cmd})
    assert String.starts_with?(cmd, "new-window")
    respond(tmux, "%10\n")

    receive_barrier({:tmux_mock_out, "display-message -p -t %10 \#{pane_pid}"})
    respond(tmux, "5050\n")

    drain_until_kill(tmux, "%10", task)
  end

  test "readiness failure retains early containment when tmux cannot kill the pane", %{tmux: tmux} do
    parent = self()
    ws = Path.expand(System.tmp_dir!())

    task =
      Task.async(fn ->
        Launcher.start_session(ws,
          tmux: tmux,
          process_group_fun: fn pid -> pid end,
          # The pane stays alive (tmux refuses the kill below), so cleanup
          # still fails — without the teardown reaching the host.
          group_alive_fun: fn _pid -> false end,
          group_cleanup_fun: fn _pgid, _identity, _pane_proven? -> :ok end,
          tree_kill_fun: fn _os_pid -> :ok end,
          pid_alive_fun: fn _os_pid -> false end,
          window_name: "aiur-repl-test",
          ready_timeout_ms: 0,
          projects_dir: "/nonexistent",
          on_provider_started: fn provider ->
            send(parent, {:provider_started, provider})
            :ok
          end
        )
      end)

    receive_barrier({:tmux_mock_out, "new-window" <> _})
    respond(tmux, "%11\n")

    receive_barrier({:tmux_mock_out, "display-message -p -t %11 \#{pane_pid}"})
    respond(tmux, "5050\n")
    receive_barrier({:provider_started, %{root_pid: 5050}})

    receive_barrier({:tmux_mock_out, "capture-pane -p -t %11"})
    respond(tmux, "still booting\n")

    receive_barrier({:tmux_mock_out, "display-message -p -t %11 \#{pane_pid}"})
    respond(tmux, "5050\n")
    receive_barrier({:tmux_mock_out, "kill-pane -t %11"})
    respond_error(tmux, "permission denied\n")
    receive_barrier({:tmux_mock_out, "display-message -p -t %11 \#{pane_pid}"})
    respond(tmux, "5050\n")

    assert {:error, {:repl_cleanup_failed, _reason}} = Task.await(task, :infinity)
  end

  test "ready non-RC spawn returns session with backend=claude-repl and registers both ProcessReaper keys", %{
    tmux: tmux,
    reaper: reaper
  } do
    parent = self()
    ws = Path.expand(System.tmp_dir!())
    previous_registrations = Application.get_env(:aiur, :process_reaper_registrations)
    Application.put_env(:aiur, :process_reaper_registrations, true)

    on_exit(fn ->
      ProcessReaper.unregister(reaper, {:pane, "%20"})
      ProcessReaper.unregister(reaper, {:os_pid, 5050})
      Application.put_env(:aiur, :process_reaper_registrations, previous_registrations)
    end)

    task =
      Task.async(fn ->
        Launcher.start_session(ws,
          tmux: tmux,
          process_group_fun: fn 5050 -> 5050 end,
          process_reaper: reaper,
          identifier: "930",
          model: "claude-sonnet-5",
          base_branch: "integration",
          window_name: "aiur-repl-test",
          env: [{"CLAUDE_CONFIG_DIR", "/profiles/max"}],
          resource_limit_wrapper: fn argv, limits ->
            send(parent, {:repl_resource_limit_request, argv, limits})
            {:ok, argv}
          end,
          projects_dir: "/nonexistent"
        )
      end)

    receive_barrier({:tmux_mock_out, cmd})
    assert_received {:repl_resource_limit_request, ["bash", "-c", bounded_command], []}
    assert bounded_command =~ "exec claude"
    assert String.starts_with?(cmd, "new-window")
    assert String.contains?(cmd, "exec claude")
    assert String.contains?(cmd, "-e CLAUDE_CONFIG_DIR=/profiles/max")
    assert String.contains?(cmd, "AIUR_BASE_BRANCH")
    assert String.contains?(cmd, "integration")
    refute String.contains?(cmd, "--remote-control")
    respond(tmux, "%20\n")

    receive_barrier({:tmux_mock_out, "display-message -p -t %20 \#{pane_pid}"})
    respond(tmux, "5050\n")

    receive_barrier({:tmux_mock_out, "capture-pane -p -t %20"})
    respond(tmux, "❯\n")

    assert {:ok, session} = Task.await(task, :infinity)
    assert session.backend == "claude-repl"
    assert session.pane_id == "%20"
    assert session.os_pid == 5050
    assert session.process_group_id == 5050
    assert session.workspace == ws
    assert session.remote_control == false
    assert session.session_url == nil

    actor_meta = %{ticket: "930", backend: "claude-repl", worker_host: nil, remote: false}

    assert {{:pane, "%20"}, :agent, actor_meta} in ProcessReaper.entries(reaper)

    assert {{:os_pid, 5050}, :agent, Map.put(actor_meta, :comm, "claude")} in ProcessReaper.entries(reaper)
  end

  test "RC spawn with no attach evidence kills the pane and returns {:error, :remote_control_unavailable}", %{tmux: tmux} do
    ws = Path.expand(System.tmp_dir!())

    task =
      Task.async(fn ->
        Launcher.start_session(ws,
          tmux: tmux,
          process_group_fun: fn pid -> pid end,
          # The pane pid below is fabricated, so every teardown seam that would
          # signal or probe the host process table is stubbed: on a busy machine
          # that pid and process group can belong to somebody else's process.
          group_alive_fun: fn _pid -> false end,
          group_cleanup_fun: fn _pgid, _identity, _pane_proven? -> :ok end,
          tree_kill_fun: fn _os_pid -> :ok end,
          pid_alive_fun: fn _os_pid -> false end,
          remote_control: true,
          identifier: "930",
          hook_settings_fun: fn true, "930" -> "/tmp/aiur-hooks-930.json" end,
          rc_name: "aiur-rc-test",
          base_branch: "integration",
          window_name: "aiur-rc-test",
          # 0ms URL capture budget so the first banner-less capture exhausts it
          url_capture_timeout_ms: 0,
          projects_dir: "/nonexistent"
        )
      end)

    receive_barrier({:tmux_mock_out, cmd})
    assert String.contains?(cmd, "--remote-control")
    assert String.contains?(cmd, "AIUR_BASE_BRANCH='integration'")
    respond(tmux, "%30\n")

    receive_barrier({:tmux_mock_out, "display-message -p -t %30 \#{pane_pid}"})
    respond(tmux, "2147480000\n")

    receive_barrier({:tmux_mock_out, "capture-pane -p -t %30"})
    respond(tmux, "❯\n")

    # RC evidence scan: no banner
    receive_barrier({:tmux_mock_out, "capture-pane -p -t %30"})
    respond(tmux, "❯\n")

    # Pane must be killed on RC-unavailable degrade
    receive_barrier({:tmux_mock_out, "display-message -p -t %30 \#{pane_pid}"})
    respond(tmux, "2147480000\n")
    receive_barrier({:tmux_mock_out, "kill-pane -t %30"})
    respond(tmux, "")
    receive_barrier({:tmux_mock_out, "display-message -p -t %30 \#{pane_pid}"})
    respond_error(tmux, "no pane\n")

    assert {:error, :remote_control_unavailable} = Task.await(task, :infinity)
  end

  test "RC spawn fails before opening a pane when the lifecycle-hook listener is unavailable", %{tmux: tmux} do
    assert {:error, :remote_control_requires_dashboard} =
             Launcher.start_session(Path.expand(System.tmp_dir!()),
               tmux: tmux,
               remote_control: true,
               identifier: "1077",
               hook_settings_fun: fn true, "1077" -> nil end
             )

    :sys.get_state(tmux)
    refute_received {:tmux_mock_out, _command}
  end
end

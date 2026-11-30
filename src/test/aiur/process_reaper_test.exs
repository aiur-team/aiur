defmodule Aiur.ProcessReaperTest do
  # async: false — these tests toggle the global :process_reaper_registrations
  # app env, which would race concurrent copies of this module's own tests.
  use ExUnit.Case, async: false

  alias Aiur.{ProcessIdentity, ProcessReaper}
  alias Aiur.Project.Context

  # Each test gets its own reaper instance plus registrations force-enabled
  # for the duration (config disables them in test so library code never
  # registers into the real singleton).
  setup do
    name = Module.concat(__MODULE__, :"Inst#{System.unique_integer([:positive])}")
    {:ok, _pid} = start_supervised({ProcessReaper, name: name})

    previous = Application.get_env(:aiur, :process_reaper_registrations)
    Application.put_env(:aiur, :process_reaper_registrations, true)
    on_exit(fn -> Application.put_env(:aiur, :process_reaper_registrations, previous) end)

    %{reaper: name}
  end

  defp recording_killers(test_pid) do
    [
      kill_tree: fn pid -> send(test_pid, {:killed_tree, pid}) end,
      kill_pane: fn pane -> send(test_pid, {:killed_pane, pane}) end,
      cmdline_reader: fn _pid -> {:ok, "matches-everything"} end
    ]
  end

  test "reaps only the requested kinds and empties their entries", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    :ok = ProcessReaper.register(reaper, :agent, {:pane, "%9"}, [])
    :ok = ProcessReaper.register(reaper, :serve, {:os_pid, 222}, [])

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))

    assert_receive {:killed_tree, 111}, 1000
    assert_receive {:killed_pane, "%9"}, 1000
    refute_receive {:killed_tree, 222}, 50

    # The :serve entry survived the :agent sweep and reaps later.
    :ok = ProcessReaper.reap(reaper, [:serve], recording_killers(tp))
    assert_receive {:killed_tree, 222}, 1000
  end

  test "string pids normalize to integers at registration", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, "4242"}, [])

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    assert_receive {:killed_tree, 4242}, 1000
  end

  test "entries returns normalized registered refs for observers", %{reaper: reaper} do
    :ok =
      ProcessReaper.register(reaper, :agent, {:os_pid, "4242"},
        comm: "codex",
        ticket: "930",
        backend: "codex",
        remote: false
      )

    :ok = ProcessReaper.register(reaper, :serve, {:os_pid, 77}, comm: "opencode")

    entries = ProcessReaper.entries(reaper)

    assert {{:os_pid, 4242}, :agent, %{comm: "codex", ticket: "930", backend: "codex", remote: false}} in entries

    assert {{:os_pid, 77}, :serve, %{comm: "opencode"}} in entries
  end

  test "nil and garbage refs are ignored", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, nil}, [])
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, "not-a-pid"}, [])

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    refute_receive {:killed_tree, _}, 50
  end

  test "unregistered refs are not killed", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    :ok = ProcessReaper.unregister(reaper, {:os_pid, 111})

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    refute_receive {:killed_tree, 111}, 50
  end

  test "cmdline guard skips a recycled pid but kills a matching one", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, comm: "codex")
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 222}, comm: "claude")

    killers = [
      kill_tree: fn pid -> send(tp, {:killed_tree, pid}) end,
      kill_pane: fn _ -> :ok end,
      cmdline_reader: fn
        111 -> {:ok, "vim some-file"}
        222 -> {:ok, "bash -lc claude --app-server"}
      end
    ]

    :ok = ProcessReaper.reap(reaper, [:agent], killers)
    refute_receive {:killed_tree, 111}, 50
    assert_receive {:killed_tree, 222}, 1000
  end

  test "an unreadable cmdline means the process is gone — no kill", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, comm: "codex")

    killers = [
      kill_tree: fn pid -> send(tp, {:killed_tree, pid}) end,
      kill_pane: fn _ -> :ok end,
      cmdline_reader: fn _ -> {:error, :enoent} end
    ]

    :ok = ProcessReaper.reap(reaper, [:agent], killers)
    refute_receive {:killed_tree, 111}, 50
  end

  test "a raising killer never stops the sweep", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 222}, [])

    killers = [
      kill_tree: fn
        111 -> raise "boom"
        pid -> send(tp, {:killed_tree, pid})
      end,
      kill_pane: fn _ -> :ok end,
      cmdline_reader: fn _ -> {:ok, "x"} end
    ]

    :ok = ProcessReaper.reap(reaper, [:agent], killers)
    assert_receive {:killed_tree, 222}, 1000
  end

  test "double reap no-ops; draining reap kills late registrations", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp) ++ [drain: true])
    assert_receive {:killed_tree, 111}, 1000

    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp) ++ [drain: true])
    refute_receive {:killed_tree, _}, 50

    # Draining latched: a late registration is killed on arrival. The
    # draining kill uses the default killers, so target a certainly-dead
    # pid whose /proc cmdline is unreadable (guard skips the real kill).
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 2_147_480_000}, comm: "never-matches")
    refute_receive {:killed_tree, _}, 50
  end

  test "a drain:false reap does NOT latch draining (orchestrator-restart path)", %{reaper: reaper} do
    tp = self()
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    assert_receive {:killed_tree, 111}, 1000

    # New registration after a non-draining reap registers normally and is
    # reapable later — agent spawning is not bricked.
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 333}, [])
    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    assert_receive {:killed_tree, 333}, 1000
  end

  test "registrations no-op when disabled by config", %{reaper: reaper} do
    tp = self()
    Application.put_env(:aiur, :process_reaper_registrations, false)

    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    :ok = ProcessReaper.reap(reaper, [:agent], recording_killers(tp))
    refute_receive {:killed_tree, _}, 50
  end

  test "register/unregister/reap survive a missing server" do
    assert :ok = ProcessReaper.register(:nonexistent_reaper, :agent, {:os_pid, 111}, [])
    assert :ok = ProcessReaper.unregister(:nonexistent_reaper, {:os_pid, 111})
    assert :ok = ProcessReaper.reap(:nonexistent_reaper, [:agent], [])
    assert [] = ProcessReaper.entries(:nonexistent_reaper)
  end

  # The reaper traps exits so terminate/2 runs on teardown, which means it also
  # receives `{:EXIT, _, _}` for every dying port/process. Those exits (and any
  # stray info message) must be swallowed: without a handle_info clause the
  # GenServer default handler error-logs each one, and a burst of subprocess
  # deaths would flood the log and grow the mailbox until the node dies (#794).
  test "trapped exits and stray messages do not crash the reaper", %{reaper: reaper} do
    pid = GenServer.whereis(reaper)

    send(pid, {:EXIT, self(), :normal})
    send(pid, {:EXIT, self(), :killed})
    send(pid, :some_unexpected_message)

    # A successful call proves the process stayed alive and drained its mailbox.
    assert Process.alive?(pid)
    assert [] = ProcessReaper.entries(reaper)
  end

  describe "agent pidfile (launcher-side crash reaper feed)" do
    # Each reaper gets its own :pidfile, never the global AIUR_AGENT_TMPFILE:
    # any other reaper registering an agent would append to a shared path (#4312).
    setup do
      path = pidfile!()
      name = Module.concat(__MODULE__, :"Pidfile#{System.unique_integer([:positive])}")
      {:ok, _pid} = start_supervised({ProcessReaper, name: name, pidfile: path}, id: name)

      # Use a known live PID without letting reaper teardown signal the test VM.
      pid = String.to_integer(System.pid())
      :ok = ProcessReaper.handoff([{:os_pid, pid}], name)
      %{reaper: name, pidfile: path, os_pid: pid, token: ProcessIdentity.pidfile_token(pid)}
    end

    test "appends birth identity and the command guard", %{reaper: reaper, pidfile: path, os_pid: pid, token: token} do
      :ok = ProcessReaper.register(reaper, :agent, {:os_pid, pid}, comm: "claude")

      assert is_binary(token) and byte_size(token) > 0
      assert wait_for_lines(path) == ["pid-v2 #{pid} #{token} claude"]
    end

    test "keeps birth identity when no command guard is registered", %{reaper: reaper, pidfile: path, os_pid: pid, token: token} do
      :ok = ProcessReaper.register(reaper, :agent, {:os_pid, pid}, [])

      assert is_binary(token) and byte_size(token) > 0
      assert wait_for_lines(path) == ["pid-v2 #{pid} #{token}"]
    end

    test "skips pidfile rows for processes without a birth identity", %{reaper: reaper, pidfile: path} do
      :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 2_147_480_000}, [])

      assert File.read!(path) == ""
    end

    test "appends an agent pane ref", %{reaper: reaper, pidfile: path} do
      :ok = ProcessReaper.register(reaper, :agent, {:pane, "%7"}, [])

      assert wait_for_lines(path) == ["pane %7"]
    end

    test "does not record :serve entries (handled by session tmpfile)", %{reaper: reaper, pidfile: path, os_pid: pid, token: token} do
      :ok = ProcessReaper.register(reaper, :serve, {:os_pid, pid}, comm: "opencode")
      # A later agent registration proves the writer ran but skipped the serve.
      :ok = ProcessReaper.register(reaper, :agent, {:os_pid, pid}, comm: "codex")

      assert wait_for_lines(path) == ["pid-v2 #{pid} #{token} codex"]
    end

    test "a second reaper's agents never land in this reaper's pidfile", %{reaper: reaper, pidfile: path, os_pid: pid, token: token} do
      other_path = pidfile!()
      other = Module.concat(__MODULE__, :"Other#{System.unique_integer([:positive])}")
      {:ok, _pid} = start_supervised({ProcessReaper, name: other, pidfile: other_path}, id: other)

      :ok = ProcessReaper.handoff([{:os_pid, pid}], other)
      :ok = ProcessReaper.register(other, :agent, {:os_pid, pid}, comm: "agent_relay.py")
      :ok = ProcessReaper.register(reaper, :agent, {:os_pid, pid}, comm: "claude")

      assert wait_for_lines(other_path) == ["pid-v2 #{pid} #{token} agent_relay.py"]
      assert wait_for_lines(path) == ["pid-v2 #{pid} #{token} claude"]
    end

    test "no-ops cleanly when no pidfile is configured", %{pidfile: path} do
      bare = Module.concat(__MODULE__, :"Bare#{System.unique_integer([:positive])}")
      {:ok, _pid} = start_supervised({ProcessReaper, name: bare, pidfile: nil}, id: bare)
      :ok = ProcessReaper.register(bare, :agent, {:os_pid, 2_147_480_000}, comm: "claude")

      # The synchronous reap proves the register call was handled.
      :ok = ProcessReaper.reap(bare, [], [])
      assert File.read!(path) == ""
    end
  end

  defp pidfile! do
    path = Aiur.TestSupport.tmp_root!("aiur-agents")
    File.write!(path, "")
    on_exit(fn -> File.rm(path) end)
    path
  end

  # The append happens inside the GenServer after the call returns, so poll.
  defp wait_for_lines(path, attempts \\ 50) do
    lines = path |> File.read!() |> String.split("\n", trim: true)

    cond do
      lines != [] ->
        lines

      attempts == 0 ->
        []

      true ->
        Process.sleep(10)
        wait_for_lines(path, attempts - 1)
    end
  end

  test "default pane killer comes from app config", %{reaper: reaper} do
    previous = Application.get_env(:aiur, :process_reaper_pane_killer)
    # The composition root wires the TUI's killer; the reaper itself names no TUI module.
    assert previous == {Aiur.Tmux.Socket, :kill_pane}

    Application.put_env(:aiur, :process_reaper_pane_killer, {__MODULE__, :record_pane_kill})
    on_exit(fn -> Application.put_env(:aiur, :process_reaper_pane_killer, previous) end)
    Process.register(self(), :process_reaper_pane_kill_recorder)

    :ok = ProcessReaper.register(reaper, :agent, {:pane, "%41"}, [])
    :ok = ProcessReaper.reap(reaper, [:agent], [])

    assert_receive {:configured_pane_kill, "%41"}, 1000
  end

  def record_pane_kill(pane_id), do: send(:process_reaper_pane_kill_recorder, {:configured_pane_kill, pane_id})

  test "reap with project: kills only that project's entries", %{reaper: reaper} do
    tp = self()
    project = fn repo -> Aiur.Project.from_machine_entry(%{repo: repo, config: "/x/c"}, "/x/s") end

    Context.put(project.("O/A"))
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 111}, [])
    Context.put(project.("o/b"))
    :ok = ProcessReaper.register(reaper, :agent, {:os_pid, 222}, [])
    Context.delete()

    assert [%{project: "o/a"}] = for({{:os_pid, 111}, _kind, meta} <- ProcessReaper.entries(reaper), do: meta)

    :ok = ProcessReaper.reap(reaper, [:agent], [project: "o/a"] ++ recording_killers(tp))

    assert_receive {:killed_tree, 111}, 1000
    refute_receive {:killed_tree, 222}, 50
    assert [{:os_pid, 222}] = for({ref, _kind, _meta} <- ProcessReaper.entries(reaper), do: ref)
  end
end

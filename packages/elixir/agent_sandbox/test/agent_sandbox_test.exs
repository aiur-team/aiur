defmodule AgentSandboxTest do
  use ExUnit.Case, async: true

  test "git argv disables hooks and fsmonitor while retaining Git's safe file protocol policy" do
    args = AgentSandbox.Git.argv(["-C", "/workspace", "status"])

    assert args == [
             "-C",
             "/workspace",
             "-c",
             "core.fsmonitor=",
             "-c",
             "core.hooksPath=/dev/null",
             "-c",
             "protocol.file.allow=never",
             "status"
           ]
  end

  test "environment filter removes values outside the explicit allowlist" do
    env = [
      {"PATH", "/usr/bin"},
      {"AIUR_SUPERVISOR_TOKEN", "secret"},
      {"SSH_AUTH_SOCK", "/run/agent.sock"},
      {"PATH", "/safe/bin"}
    ]

    assert AgentSandbox.Env.allowlist(env, ["PATH"]) == [{"PATH", "/safe/bin"}]
  end

  test "port env explicitly unsets inherited names outside the explicit child environment" do
    inherited = [{"PATH", "/usr/bin"}, {"AIUR_SUPERVISOR_TOKEN", "secret"}]
    explicit = [{~c"PATH", ~c"/safe/bin"}]

    assert AgentSandbox.Env.port_env(inherited, explicit) == [
             {~c"AIUR_SUPERVISOR_TOKEN", false},
             {~c"PATH", ~c"/safe/bin"}
           ]
  end

  test "policy chooses native jail launchers and refuses the unimplemented VM tier" do
    assert AgentSandbox.Policy.default_tier(:linux) == {:ok, :jail}
    assert AgentSandbox.Policy.default_tier(:darwin) == {:ok, :jail}
    assert AgentSandbox.Policy.default_tier(:windows) == {:error, :unsupported_platform}
    assert AgentSandbox.Policy.backend(:default, :linux) == {:ok, AgentSandbox.Launcher.Bubblewrap}
    assert AgentSandbox.Policy.backend(:jail, :linux) == {:ok, AgentSandbox.Launcher.Bubblewrap}
    assert AgentSandbox.Policy.backend(:jail, :darwin) == {:ok, AgentSandbox.Launcher.Seatbelt}
    assert AgentSandbox.Policy.backend(:jail, :windows) == {:error, :unsupported_platform}
    assert AgentSandbox.Policy.backend(:vm, :linux) == {:error, :unsupported_tier}
  end

  test "none launcher preserves the exact argv vector" do
    argv = ["/usr/bin/agent", "--workspace", "/tmp/task 1"]
    assert AgentSandbox.Launcher.None.wrap(%{argv: argv}) == {:ok, argv}
  end

  test "bubblewrap jail clears inherited state and isolates network and home" do
    argv =
      AgentSandbox.Launcher.Bubblewrap.argv(%{
        argv: ["/usr/bin/agent", "--help"],
        workspace: "/work/issue",
        env: [{"PATH", "/usr/bin"}],
        mounts: [{"/profiles/selected", "/profile", :ro}]
      })

    assert Enum.chunk_every(argv, 2, 1, :discard) |> Enum.member?(["--unshare-net", "--tmpfs"])
    assert Enum.chunk_every(argv, 2, 1, :discard) |> Enum.member?(["--tmpfs", "/home"])
    assert Enum.chunk_every(argv, 3, 1, :discard) |> Enum.member?(["--bind", "/work/issue", "/work/issue"])
    assert Enum.chunk_every(argv, 3, 1, :discard) |> Enum.member?(["--ro-bind", "/profiles/selected", "/profile"])
    assert Enum.chunk_every(argv, 2, 1, :discard) |> Enum.member?(["--setenv", "PATH"])
    assert "--clearenv" in argv
  end

  test "seatbelt jail denies by default and allows writes only in the workspace" do
    profile = AgentSandbox.Launcher.Seatbelt.profile("/work/issue", [])

    assert profile =~ "(deny default)"
    assert profile =~ "(allow file-write* (subpath \"/work/issue\"))"
    refute profile =~ "(allow network*)"
  end

  test "Linux resource wrapper enforces memory, task, and wall-clock limits" do
    assert {:ok, argv} =
             AgentSandbox.ResourceLimits.wrap(["/usr/bin/agent"], :linux, %{
               memory_bytes: 4096,
               timeout_seconds: 12,
               max_tasks: 9
             })

    assert Enum.any?(argv, &String.ends_with?(&1, "systemd-run"))
    assert "--property=MemoryMax=4096" in argv
    assert "--property=TasksMax=9" in argv
    assert "12s" in argv
    refute "--wait" in argv
    assert "/usr/bin/agent" in argv
  end
end

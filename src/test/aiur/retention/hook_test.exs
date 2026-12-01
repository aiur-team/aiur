defmodule Aiur.Retention.HookTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Hook

  test "sends the JSON policy to the project hook and decodes its extension report" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}")
    script = Path.join(root, "hook")
    File.mkdir_p!(root)
    File.write!(script, "#!/bin/sh\n[ -z \"$OPENAI_API_KEY\" ] || exit 9\ncat >/dev/null\nprintf '{\"reclaimable_bytes\":23}'\n")
    File.chmod!(script, 0o700)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, %{"reclaimable_bytes" => 23}} = Hook.run(script, :report, %{log_days: 4})
  end

  test "rejects non executable paths" do
    path = Path.join(System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}")
    File.write!(path, "not executable")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)

    assert {:error, :hook_not_executable} = Hook.run(path, :report, %{})
  end

  test "timeout kills a spawned hook child process" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-hook-timeout-#{System.unique_integer([:positive])}")
    script = Path.join(root, "hook")
    pid_file = Path.join(root, "child.pid")
    File.mkdir_p!(root)
    File.write!(script, "#!/bin/sh\nsleep 30 &\necho \"$! $(ps -o pgid= -p $!)\" > #{pid_file}\nsleep 30\n")
    File.chmod!(script, 0o700)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:error, {:hook_failed, :timeout}} = Hook.run(script, :report, %{}, 1_000, port_opts: [:process_group])
    assert {:ok, child_pid} = File.read(pid_file)
    [pid, group] = String.split(String.trim(child_pid))
    assert eventually_gone?(pid), "child process remains: #{inspect(System.cmd("ps", ["-o", "pid,ppid,pgid,sid,stat,comm", "-p", pid]))}; group=#{group}"
    assert eventually_group_gone?(group)
  end

  defp eventually_gone?(pid, attempts \\ 120)
  defp eventually_gone?(_pid, 0), do: false

  defp eventually_gone?(pid, attempts) do
    case System.cmd("ps", ["-o", "stat=", "-p", pid], stderr_to_stdout: true) do
      {status, 0} when is_binary(status) ->
        status = String.trim(status)

        cond do
          status == "" ->
            true

          String.starts_with?(status, "Z") ->
            true

          true ->
            Process.sleep(25)
            eventually_gone?(pid, attempts - 1)
        end

      _ ->
        true
    end
  end

  defp eventually_group_gone?(group, attempts \\ 120)
  defp eventually_group_gone?(_group, 0), do: false

  defp eventually_group_gone?(group, attempts) do
    case System.cmd("kill", ["-0", "--", "-#{group}"], stderr_to_stdout: true) do
      {_output, 0} ->
        Process.sleep(25)
        eventually_group_gone?(group, attempts - 1)

      _ ->
        true
    end
  end
end

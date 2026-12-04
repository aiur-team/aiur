defmodule Aiur.TestLogTmp do
  @moduledoc false

  @spec test_root(Path.t(), integer(), String.t()) :: Path.t()
  def test_root(base, timestamp, pid) do
    test_root_with_namespace(base, timestamp, pid, pid_namespace_id())
  end

  @spec test_root_with_namespace(Path.t(), integer(), String.t(), String.t() | nil) :: Path.t()
  def test_root_with_namespace(base, timestamp, pid, namespace_id) do
    namespace = namespace_id || "unknown"
    Path.join(base, "aiur-test-logs-#{timestamp}-#{pid}-ns-#{namespace}-#{System.unique_integer([:positive])}")
  end

  # Config runs before compilation/app boot, so this cannot depend on app modules.
  def sweep!(base, owner, alive? \\ &alive?/1, namespace? \\ &same_pid_namespace?/1) do
    for name <- File.ls!(base),
        {pid, recorded_namespace} <- [root_identity(name)],
        namespace = recorded_namespace || pid_namespace_for(pid) do
      remove_dead_run!(Path.join(base, name), owner, pid, namespace, alive?, namespace?)
    end
  end

  defp remove_dead_run!(path, owner, pid, namespace, alive?, namespace?) do
    case File.lstat(path) do
      {:ok, %File.Stat{type: :directory, uid: ^owner}} ->
        # Build-gate hook snapshots under a run's tmp dir are read-only.
        if namespace?.(namespace) and not alive?.(pid),
          do: System.cmd("chmod", ["-R", "u+w", path], stderr_to_stdout: true) && File.rm_rf!(path)

      {:ok, _} ->
        :ok

      {:error, :enoent} ->
        :ok

      {:error, reason} ->
        raise File.Error, reason: reason, action: "stat", path: path
    end
  end

  defp alive?(pid) do
    case System.cmd("kill", ["-0", pid], stderr_to_stdout: true, env: [{"LC_ALL", "C"}]) do
      {output, 1} -> not String.contains?(output, "No such process")
      _ -> true
    end
  rescue
    _ -> true
  end

  defp same_pid_namespace?(namespace) do
    not is_nil(namespace) and namespace == pid_namespace_id()
  end

  defp pid_namespace_id do
    case Regex.run(~r/^pid:\[(\d+)\]$/, File.read_link!("/proc/self/ns/pid")) do
      [_, inode] -> inode
      _ -> nil
    end
  rescue
    _ -> nil
  end

  defp pid_namespace_for(pid) do
    case Regex.run(~r/^pid:\[(\d+)\]$/, File.read_link!("/proc/#{pid}/ns/pid")) do
      [_, inode] -> inode
      _ -> nil
    end
  rescue
    _ -> nil
  end

  defp root_identity(name) do
    case Regex.run(~r/^aiur-test-logs-\d+-(\d+)-ns-(\d+|unknown)-\d+$/, name) do
      [_, pid, "unknown"] ->
        {pid, nil}

      [_, pid, namespace] ->
        {pid, namespace}

      _ ->
        case Regex.run(~r/^aiur-test-logs-\d+-(\d+)(?:-\d+)?$/, name) do
          [_, pid] -> {pid, nil}
          _ -> nil
        end
    end
  end
end

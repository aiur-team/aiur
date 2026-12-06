defmodule Aiur.AgentAiurLauncher do
  @moduledoc """
  Gives local agent workspaces an `aiur` that matches the running daemon.

  The `aiur` an agent finds on its `PATH` may be an older npm install without
  the `experiments` commands, or one that cannot reach this daemon (#8745). When
  the daemon runs from a repo checkout (its build stamp names the root), a
  wrapper in the workspace's first-on-`PATH` guard bin dir execs that checkout's
  `scripts/aiurdev`, the launcher for the running build. Otherwise no wrapper is
  written and the `aiur` on `PATH` is compared with the daemon's version; a
  mismatch raises `system.experiments.cli_version_mismatch`.
  """

  require Logger

  alias Aiur.AgentCommandInstaller
  alias Aiur.Experiments.Auto.BuildStamp

  @relative_bin_dir ".aiur-runtime/bin"

  @spec install(Path.t() | nil, keyword()) :: :ok | {:error, term()}
  def install(workspace, opts \\ [])

  def install(workspace, opts) when is_binary(workspace) do
    case launcher(opts) do
      nil ->
        check_version(workspace, opts)
        :ok

      path ->
        AgentCommandInstaller.install(workspace, @relative_bin_dir, ["aiur"], script(path), :agent_aiur_launcher_install_failed)
    end
  end

  def install(_workspace, _opts), do: :ok

  @doc "The executable `scripts/aiurdev` of the running build's checkout, or nil."
  @spec launcher(keyword()) :: Path.t() | nil
  def launcher(opts \\ []) do
    root = Keyword.get_lazy(opts, :repo_root, fn -> BuildStamp.repo_root() end)
    path = if is_binary(root), do: Path.join([root, "scripts", "aiurdev"])
    if path && File.regular?(path), do: path
  end

  @spec script(Path.t()) :: String.t()
  def script(launcher), do: "#!/usr/bin/env bash\nexec #{Aiur.Shell.escape(launcher)} \"$@\"\n"

  @doc "True when `output` of `aiur --version` names a different daemon version."
  @spec mismatch?(String.t(), String.t()) :: boolean()
  def mismatch?(output, daemon_version) do
    case Regex.run(~r/^aiur (\S+)/, String.trim(output)) do
      [_, version] -> version != daemon_version
      nil -> true
    end
  end

  defp check_version(workspace, opts) do
    daemon = Keyword.get_lazy(opts, :daemon_version, fn -> to_string(Application.spec(:aiur, :vsn)) end)
    runner = Keyword.get(opts, :version_runner, &worker_version/1)

    case runner.(workspace) do
      {:ok, output} -> if mismatch?(output, daemon), do: alert(workspace, daemon, output, opts)
      {:error, reason} -> Logger.warning("could not read worker aiur version workspace=#{workspace} reason=#{inspect(reason)}")
    end
  end

  defp alert(workspace, daemon, output, opts) do
    message = "Worker `aiur` differs from daemon #{daemon} in #{workspace}: #{String.slice(String.trim(output), 0, 120)}"
    emit = Keyword.get(opts, :alert, &Aiur.Alerts.emit_system("system.experiments.cli_version_mismatch", message: &1, needs_attention: true))
    emit.(message)
  end

  defp worker_version(workspace) do
    path = Enum.join([AgentCommandInstaller.bin_dir(workspace, @relative_bin_dir), System.get_env("PATH", "")], ":")

    task = Task.async(fn -> run_version(path) end)

    case Task.yield(task, 10_000) || Task.shutdown(task, :brutal_kill) do
      {:ok, {:missing, reason}} -> {:error, reason}
      {:ok, {output, 0}} -> {:ok, output}
      {:ok, {output, status}} -> {:error, {:exit, status, output}}
      _timeout -> {:error, :timeout}
    end
  end

  defp run_version(path) do
    System.cmd("aiur", ["--version"], env: [{"PATH", path}], stderr_to_stdout: true)
  rescue
    error in ErlangError -> {:missing, error.original}
  end
end

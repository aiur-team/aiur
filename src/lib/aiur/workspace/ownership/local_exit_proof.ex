defmodule Aiur.Workspace.Ownership.LocalExitProof do
  @moduledoc false

  alias Aiur.Handoff.Protection
  alias Aiur.PathSafety
  alias Aiur.ProcessIdentity
  alias Aiur.ProcFs
  alias Aiur.Workspace.HostLock

  @spec for_hold(map(), boolean()) :: :same_daemon_idle | nil
  def for_hold(
        %{owner_dead?: true, provider_scope: :local, provider_boot_id: boot, host_lock: lock, lease: %{ticket: ticket}} = state,
        true
      )
      when is_binary(boot) and boot != "" do
    with {:ok, ^boot} <- state.host_boot_id_fun.(),
         true <- get_in(lock || %{}, [:holder, :ticket]) == ticket,
         true <- HostLock.owned_by_current_daemon?(lock),
         false <- Protection.protected_anywhere?(ticket),
         true <- idle?(lock.workspace) do
      :same_daemon_idle
    else
      _ -> nil
    end
  end

  def for_hold(_state, _orchestrator_idle?), do: nil

  @spec idle?(Path.t(), (-> {:ok, [String.t()]} | {:error, term()})) :: boolean()
  def idle?(workspace, list_processes \\ &list_processes/0) do
    with {:ok, root} <- PathSafety.canonicalize(workspace),
         {:ok, %File.Stat{uid: uid}} <- ProcFs.stat("/proc/self"),
         {:ok, entries} <- list_processes.() do
      stage_prefix = Path.join(Path.dirname(root), ".#{Path.basename(root)}.aiur-stage-")
      ports = live_port_pids()

      Enum.all?(entries, &proc_entry_clear?(&1, root, stage_prefix, uid, ports))
    else
      _ -> false
    end
  end

  @doc false
  @spec list_processes() :: {:ok, [String.t()]} | {:error, term()}
  def list_processes, do: ProcFs.ls("/proc")

  defp proc_entry_clear?(entry, root, stage_prefix, uid, ports) do
    case Integer.parse(entry) do
      {pid, ""} -> cwd_clear?("/proc/#{entry}", root, stage_prefix, uid, MapSet.member?(ports, pid))
      _ -> true
    end
  end

  defp live_port_pids do
    for port <- Port.list(), {:os_pid, pid} <- [Port.info(port, :os_pid)], into: MapSet.new(), do: pid
  end

  defp cwd_clear?(proc, root, stage_prefix, uid, port?) do
    case ProcFs.read_link(Path.join(proc, "cwd")) do
      {:ok, cwd} ->
        not workspace_path?(cwd, root, stage_prefix) and port_clear?(proc, root, stage_prefix, port?)

      {:error, :enoent} ->
        not port? or gone_or_zombie?(proc)

      {:error, :esrch} ->
        gone_or_zombie?(proc)

      {:error, reason} when reason in [:eacces, :eperm] ->
        inaccessible_cwd_clear?(proc, uid, port?)

      {:error, _reason} ->
        false
    end
  end

  defp inaccessible_cwd_clear?(proc, uid, port?) do
    case ProcFs.stat(proc) do
      {:error, reason} when reason in [:enoent, :esrch] -> true
      {:ok, %File.Stat{uid: other_uid}} when not port? -> other_uid != uid or predates_daemon?(proc)
      _ -> gone_or_zombie?(proc)
    end
  end

  # A process that predates this BEAM cannot be one of its unrecorded workers.
  # This matters when procfs hides the working directories of host services.
  defp predates_daemon?(proc) do
    pid = proc |> Path.basename() |> String.to_integer()
    daemon = System.pid() |> String.to_integer()

    with {:ok, {:procfs_birth_and_session, started, _}} <- ProcessIdentity.resolve(pid),
         {:ok, {:procfs_birth_and_session, daemon_started, _}} <- ProcessIdentity.resolve(daemon) do
      String.to_integer(started) < String.to_integer(daemon_started)
    else
      :gone -> true
      _ -> false
    end
  end

  # A procfs entry or BEAM port can survive briefly after the OS process exits.
  defp gone_or_zombie?(proc) do
    case :prim_file.read_file(Path.join(proc, "stat")) do
      {:error, reason} when reason in [:enoent, :esrch] -> true
      {:ok, stat} -> zombie?(stat)
      _ -> false
    end
  end

  defp zombie?(stat) do
    case :binary.split(stat, ") ", [:global]) |> List.last() do
      "Z " <> _fields -> true
      "X " <> _fields -> true
      _ -> false
    end
  end

  defp workspace_path?(path, root, stage_prefix) do
    path = String.replace_suffix(path, " (deleted)", "")
    path == root or String.starts_with?(path, [root <> "/", stage_prefix])
  end

  defp port_clear?(_proc, _root, _stage_prefix, false), do: true

  defp port_clear?(proc, root, stage_prefix, true) do
    case :prim_file.read_file(Path.join(proc, "environ")) do
      {:ok, env} ->
        not Enum.any?(:binary.split(env, <<0>>, [:global]), fn
          "AIUR_AGENT_WORKSPACE=" <> path -> workspace_path?(path, root, stage_prefix)
          _ -> false
        end)

      {:error, _reason} ->
        gone_or_zombie?(proc)
    end
  end
end

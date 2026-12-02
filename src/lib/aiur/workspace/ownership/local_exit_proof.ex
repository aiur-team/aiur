defmodule Aiur.Workspace.Ownership.LocalExitProof do
  @moduledoc false

  alias Aiur.Handoff.Protection
  alias Aiur.PathSafety
  alias Aiur.Workspace.HostLock

  @spec for_hold(map(), GenServer.server() | nil) :: :same_daemon_idle | nil
  def for_hold(
        %{owner_dead?: true, provider_scope: :local, provider_boot_id: boot, host_lock: lock, lease: %{ticket: ticket}} = state,
        orchestrator
      )
      when is_binary(boot) and boot != "" and not is_nil(orchestrator) do
    with {:ok, ^boot} <- state.host_boot_id_fun.(),
         true <- get_in(lock || %{}, [:holder, :ticket]) == ticket,
         true <- HostLock.owned_by_current_daemon?(lock),
         false <- Protection.protected_anywhere?(ticket),
         false <- GenServer.call(orchestrator, {:workspace_running?, ticket}, 1_000),
         true <- idle?(lock.workspace) do
      :same_daemon_idle
    else
      _ -> nil
    end
  catch
    :exit, _ -> nil
  end

  def for_hold(_state, _orchestrator), do: nil

  @spec idle?(Path.t()) :: boolean()
  def idle?(workspace) do
    with {:ok, root} <- PathSafety.canonicalize(workspace),
         {:ok, %File.Stat{uid: uid}} <- File.stat("/proc/self"),
         {:ok, entries} <- File.ls("/proc") do
      stage_prefix = Path.join(Path.dirname(root), ".#{Path.basename(root)}.aiur-stage-")
      ports = live_port_pids()

      Enum.all?(entries, &proc_entry_clear?(&1, root, stage_prefix, uid, ports))
    else
      _ -> false
    end
  end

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
    case File.read_link(Path.join(proc, "cwd")) do
      {:ok, cwd} ->
        not workspace_path?(cwd, root, stage_prefix) and port_clear?(proc, root, stage_prefix, port?)

      {:error, :enoent} ->
        not port?

      {:error, reason} when reason in [:eacces, :eperm] ->
        inaccessible_cwd_clear?(proc, uid, port?)

      {:error, _reason} ->
        false
    end
  end

  defp inaccessible_cwd_clear?(proc, uid, port?) do
    case File.stat(proc) do
      {:error, :enoent} -> true
      {:ok, %File.Stat{uid: other_uid}} -> other_uid != uid and not port?
      _ -> false
    end
  end

  defp workspace_path?(path, root, stage_prefix) do
    path = String.replace_suffix(path, " (deleted)", "")
    path == root or String.starts_with?(path, [root <> "/", stage_prefix])
  end

  defp port_clear?(_proc, _root, _stage_prefix, false), do: true

  defp port_clear?(proc, root, stage_prefix, true) do
    case File.read(Path.join(proc, "environ")) do
      {:ok, env} ->
        not Enum.any?(:binary.split(env, <<0>>, [:global]), fn
          "AIUR_AGENT_WORKSPACE=" <> path -> workspace_path?(path, root, stage_prefix)
          _ -> false
        end)

      {:error, :enoent} ->
        true

      {:error, _reason} ->
        false
    end
  end
end

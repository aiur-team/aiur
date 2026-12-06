defmodule Aiur.AgentRunner.NoopFloor do
  @moduledoc """
  Decides whether a run of no-op turns is a real stall (#8746).

  The no-op cap alone cannot tell a stuck worker from one waiting on its own
  background work (a lint run, a pending tool). The cap trips only when the
  count is reached, no background process is live in the workspace, and at
  least `@floor_ms` has passed since the first no-op turn.
  """

  @floor_ms 20 * 60_000
  @agent_comms ~w(claude codex node)

  @spec stalled?(map(), map()) :: boolean()
  def stalled?(progress, %{opts: opts} = context) do
    not background_alive?(context) and floor_elapsed?(progress, opts)
  end

  defp floor_elapsed?(progress, opts) do
    floor = Keyword.get_lazy(opts, :noop_floor_ms, fn -> Application.get_env(:aiur, :noop_floor_ms, @floor_ms) end)
    now = Keyword.get_lazy(opts, :noop_now_ms, fn -> System.monotonic_time(:millisecond) end)

    case Map.get(progress, :noop_since) do
      since when is_integer(since) -> now - since >= floor
      _none -> true
    end
  end

  defp background_alive?(%{opts: opts, workspace: workspace, worker_host: worker_host}) do
    case Keyword.get(opts, :background_probe) do
      probe when is_function(probe, 2) -> probe.(workspace, worker_host) == true
      _default -> local_background?(workspace, worker_host)
    end
  end

  defp local_background?(workspace, nil) when is_binary(workspace) do
    root = Path.expand(workspace)

    "/proc/[0-9]*"
    |> Path.wildcard()
    |> Enum.any?(fn dir -> in_workspace?(dir, root) and not agent_process?(dir) end)
  rescue
    _error -> false
  end

  defp local_background?(_workspace, _host), do: false

  defp in_workspace?(dir, root) do
    case File.read_link(Path.join(dir, "cwd")) do
      {:ok, cwd} -> cwd == root or String.starts_with?(cwd, root <> "/")
      _unreadable -> false
    end
  end

  defp agent_process?(dir) do
    case File.read(Path.join(dir, "comm")) do
      {:ok, comm} -> String.trim(comm) in @agent_comms
      _unreadable -> true
    end
  end
end

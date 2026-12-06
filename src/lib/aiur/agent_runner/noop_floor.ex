defmodule Aiur.AgentRunner.NoopFloor do
  @moduledoc """
  Decides whether a run of no-op turns is a real stall (#8746).

  The no-op cap alone cannot tell a stuck worker from one waiting on its own
  background work (a lint run, a pending tool). The cap trips only when the
  count is reached, no background process is live in the workspace, and at
  least `@floor_ms` has passed since the first no-op turn.
  """

  @floor_ms 20 * 60_000
  @ceiling_ms 2 * 60 * 60_000
  @agent_comms ~w(claude codex node)

  @spec stalled?(map(), map(), map() | nil) :: boolean()
  def stalled?(progress, %{opts: opts} = context, session \\ nil) do
    floor_elapsed?(progress, opts) and (ceiling_elapsed?(progress, opts) or not background_alive?(context, session))
  end

  # A leftover process must not hold a stuck worker open forever.
  defp ceiling_elapsed?(progress, opts) do
    case Map.get(progress, :noop_since) do
      since when is_integer(since) -> now_ms(opts) - since >= Keyword.get(opts, :noop_ceiling_ms, @ceiling_ms)
      _none -> false
    end
  end

  defp now_ms(opts), do: Keyword.get_lazy(opts, :noop_now_ms, fn -> System.monotonic_time(:millisecond) end)

  defp floor_elapsed?(progress, opts) do
    floor = Keyword.get_lazy(opts, :noop_floor_ms, fn -> Application.get_env(:aiur, :noop_floor_ms, @floor_ms) end)
    now = now_ms(opts)

    case Map.get(progress, :noop_since) do
      since when is_integer(since) -> now - since >= floor
      _none -> true
    end
  end

  defp background_alive?(%{opts: opts, workspace: workspace, worker_host: worker_host}, session) do
    case Keyword.get(opts, :background_probe) do
      probe when is_function(probe, 2) -> probe.(workspace, worker_host) == true
      _default -> worker_host == nil and descendant_jobs?(leader_pid(session))
    end
  end

  defp leader_pid(%{port: port}) when is_port(port) do
    case Port.info(port, :os_pid) do
      {:os_pid, pid} -> pid
      _none -> nil
    end
  rescue
    _error -> nil
  end

  # Relay sessions carry a RelayPort pid, not a Port; the relay reports the
  # provider's OS pid in its attach metadata.
  # Session metadata stringifies the pid (`port_metadata/1`), so accept both.
  defp leader_pid(%{metadata: %{provider_pid: pid}}), do: parse_pid(pid)
  defp leader_pid(_session), do: nil

  defp parse_pid(pid) when is_integer(pid) and pid > 0, do: pid

  defp parse_pid(pid) when is_binary(pid) do
    case Integer.parse(pid) do
      {n, ""} when n > 0 -> n
      _other -> nil
    end
  end

  defp parse_pid(_pid), do: nil

  @doc false
  @spec leader_pid_for_test(map()) :: pos_integer() | nil
  def leader_pid_for_test(session), do: leader_pid(session)

  @doc """
  True when the app-server launched as `leader` has a real background job.

  The launch chain does not count: the leader (a `bash -c` wrapper), its direct
  children (the provider) and any claude/codex/node process. Only the other
  descendants do, such as a lint run the provider started.
  """
  @spec descendant_jobs?(pos_integer() | nil) :: boolean()
  def descendant_jobs?(leader) when is_integer(leader) and leader > 0 do
    parents = parent_map()
    launch = [leader | for({pid, ^leader} <- parents, do: pid)]

    Enum.any?(parents, fn {pid, _ppid} ->
      pid not in launch and not agent_process?(pid) and descends_from?(pid, leader, parents)
    end)
  rescue
    _error -> false
  end

  def descendant_jobs?(_leader), do: false

  defp parent_map do
    for dir <- Path.wildcard("/proc/[0-9]*"),
        {:ok, stat} <- [File.read(Path.join(dir, "stat"))],
        [_, rest] <- [String.split(stat, ") ", parts: 2)],
        [_state, ppid | _] <- [String.split(rest, " ")],
        into: %{} do
      {dir |> Path.basename() |> String.to_integer(), String.to_integer(ppid)}
    end
  end

  defp descends_from?(pid, leader, parents, depth \\ 0)
  defp descends_from?(_pid, _leader, _parents, depth) when depth > 64, do: false

  defp descends_from?(pid, leader, parents, depth) do
    case Map.get(parents, pid) do
      ^leader -> true
      nil -> false
      0 -> false
      ppid -> descends_from?(ppid, leader, parents, depth + 1)
    end
  end

  defp agent_process?(pid) do
    case File.read("/proc/#{pid}/comm") do
      {:ok, comm} -> String.trim(comm) in @agent_comms
      _unreadable -> true
    end
  end
end

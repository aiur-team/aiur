defmodule Aiur.AgentEnvironment.WorkerPriority do
  @moduledoc """
  Starts local agent processes at a lower CPU priority than the daemon.

  The daemon and its workers usually share one systemd cgroup, so the
  scheduler weighs the BEAM against every provider, tool and build an agent
  starts. Under host load the orchestrator's dirty-IO file calls then wait for
  CPU behind its own workers and the dispatch cycle stalls (#8713).

  `nice -n N` raises the launched program's niceness by `N` relative to the
  daemon and then `exec`s it, so the OS pid, session and process group stay
  the launched program's own. Every descendant inherits the niceness.
  """

  require Logger

  alias Aiur.Config

  @doc """
  Prefixes `executable` and `args` with `nice -n <agent.nice>`.

  Returns the launch unchanged when the adjustment is 0 or `nice` is missing.
  Options: `:nice` overrides `agent.nice`; `:nice_executable` overrides the
  `nice` lookup (a `nil` value means it is unavailable).
  """
  @spec wrap(String.t(), [String.t()], keyword()) :: {String.t(), [String.t()]}
  def wrap(executable, args, opts \\ []) when is_binary(executable) and is_list(args) do
    case adjustment(opts) do
      0 -> {executable, args}
      adjustment -> prefix(executable, args, adjustment, opts)
    end
  end

  defp prefix(executable, args, adjustment, opts) do
    case Keyword.get_lazy(opts, :nice_executable, fn -> System.find_executable("nice") end) do
      nice when is_binary(nice) ->
        {nice, ["-n", Integer.to_string(adjustment), executable | args]}

      _missing ->
        Logger.warning("nice is unavailable; starting the agent at the daemon's CPU priority")
        {executable, args}
    end
  end

  defp adjustment(opts), do: Keyword.get_lazy(opts, :nice, fn -> Config.settings!().agent.nice end)
end

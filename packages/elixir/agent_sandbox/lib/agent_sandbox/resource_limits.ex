defmodule AgentSandbox.ResourceLimits do
  @moduledoc "Linux cgroup and wall-clock limits for one agent process tree."

  @default_memory_bytes 4 * 1024 * 1024 * 1024
  @default_timeout_seconds 60 * 60
  @default_tasks 256

  @doc "Wrap argv in a systemd user scope with memory/task caps and a hard timeout."
  @spec wrap([String.t()], atom(), map()) :: {:ok, [String.t()]} | {:error, term()}
  def wrap(argv, :linux, request) when is_list(argv) and argv != [] do
    with systemd when is_binary(systemd) <- System.find_executable("systemd-run"),
         timeout when is_binary(timeout) <- System.find_executable("timeout"),
         {:ok, memory_bytes} <- positive_integer(request, :memory_bytes, @default_memory_bytes),
         {:ok, timeout_seconds} <- positive_integer(request, :timeout_seconds, @default_timeout_seconds),
         {:ok, max_tasks} <- positive_integer(request, :max_tasks, @default_tasks) do
      memory = Integer.to_string(memory_bytes)
      duration = Integer.to_string(timeout_seconds) <> "s"

      {:ok,
       [
         timeout,
         "--signal=TERM",
         "--kill-after=30s",
         duration,
         systemd,
         "--user",
         "--scope",
         "--quiet",
         "--collect",
         "--property=MemoryMax=#{memory}",
         "--property=TasksMax=#{max_tasks}",
         "--",
         argv
       ]
       |> List.flatten()}
    else
      nil -> {:error, :resource_limit_launcher_unavailable}
      {:error, _reason} = error -> error
    end
  end

  def wrap(_argv, _platform, _request), do: {:error, :resource_limits_unsupported}

  defp positive_integer(request, key, default) do
    case Map.get(request, key, default) do
      value when is_integer(value) and value > 0 -> {:ok, value}
      _ -> {:error, {:invalid_resource_limit, key}}
    end
  end
end

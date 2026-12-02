defmodule Aiur.AgentSandbox.ResourceLimits do
  @moduledoc "Linux resource limits for locally spawned worker process trees."

  @doc "Wrap a command in the package's Linux cgroup and wall-clock limits."
  @spec wrap([String.t()], keyword()) :: {:ok, [String.t()]} | {:error, term()}
  def wrap(argv, opts \\ []) when is_list(argv) and argv != [] do
    case :os.type() do
      {:unix, :linux} -> AgentSandbox.ResourceLimits.wrap(argv, :linux, Map.new(opts))
      _ -> {:ok, argv}
    end
  end
end

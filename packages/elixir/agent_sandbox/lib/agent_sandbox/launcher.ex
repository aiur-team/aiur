defmodule AgentSandbox.Launcher do
  @moduledoc "Platform adapter that wraps an argv for an isolated process launch."

  @type request :: %{
          required(:argv) => [String.t()],
          optional(:workspace) => String.t(),
          optional(:env) => AgentSandbox.Env.env()
        }

  @callback available?() :: boolean()
  @callback wrap(request()) :: {:ok, [String.t()]} | {:error, term()}

  @doc "Resolve and apply a launch tier, failing when its host launcher is unavailable."
  @spec wrap(AgentSandbox.Policy.tier(), atom(), request()) :: {:ok, [String.t()]} | {:error, term()}
  def wrap(tier, platform, request) do
    with {:ok, backend} <- AgentSandbox.Policy.backend(tier, platform),
         true <- backend.available?() do
      with {:ok, argv} <- backend.wrap(request),
           {:ok, bounded_argv} <- AgentSandbox.ResourceLimits.wrap(argv, platform, request) do
        {:ok, bounded_argv}
      end
    else
      false -> {:error, :launcher_unavailable}
      {:error, _reason} = error -> error
    end
  end
end

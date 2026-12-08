defmodule Aiur.Ownership.FenceCommand do
  @moduledoc """
  Socket command behind the guards' ownership fence. Moved and unknown are ordinary
  output lines, so a guard can tell them from a socket error (which would be exit 1).
  """

  alias Aiur.Ownership.Fence
  alias Aiur.Project.{Context, Registry}

  @actions ~w(push pr-create pr-ready pr-merge api-pr-write)

  @doc """
  What the daemon's socket runs. An agent started under `github` keeps its fence after a reload
  to `off`, where ownership refuses nothing. The mode is the one of the project the claim was
  registered under; an unregistered ticket or unreadable settings still go to the fence.
  """
  @spec serve([String.t()], keyword()) :: {:ok, String.t()} | {:error, :invalid_request}
  def serve(args, opts \\ [])

  def serve(["fence", "--workspace", workspace, "--action", action] = args, opts) when action in @actions do
    if off?(Path.basename(workspace), opts), do: {:ok, "ok off\n"}, else: execute(args, opts)
  end

  def serve(args, opts), do: execute(args, opts)

  # The socket's process has no project context, so it is taken from the registration.
  defp off?(identifier, opts) do
    case Fence.project(identifier, Keyword.get(opts, :server, Fence)) do
      {:ok, nil} -> settings_off?()
      {:ok, id} -> project_off?(Keyword.get(opts, :project_fun, &Registry.project/1).(id))
      :error -> false
    end
  end

  defp project_off?(nil), do: false
  defp project_off?(project), do: Context.with_project(project, &settings_off?/0)

  defp settings_off?, do: match?({:ok, %{instance: %{ownership: mode}}} when mode != "github", Aiur.Config.settings())

  @spec execute([String.t()], keyword()) :: {:ok, String.t()} | {:error, :invalid_request}
  def execute(args, opts \\ [])

  def execute(["fence", "--workspace", workspace, "--action", action], opts) when action in @actions do
    case Fence.check(Path.basename(workspace), opts) do
      {:ok, %{epoch: epoch}} -> {:ok, "ok epoch=#{epoch}\n"}
      {:moved, %{owner: owner, epoch: epoch, state: state}} -> {:ok, "moved owner=#{token(owner)} epoch=#{epoch} state=#{token(state)}\n"}
      {:unknown, why} -> {:ok, "unknown #{token(why)}\n"}
    end
  end

  def execute(_args, _opts), do: {:error, :invalid_request}

  defp token(value) do
    value |> then(&if(is_binary(&1), do: &1, else: inspect(&1))) |> String.replace(~r/[^\w.=\-]+/, "_") |> String.trim("_")
  end
end

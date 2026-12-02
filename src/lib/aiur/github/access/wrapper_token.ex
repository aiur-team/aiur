defmodule Aiur.GitHub.Access.WrapperToken do
  alias Aiur.GitHub.Access

  @moduledoc """
  Legacy credential-file cleanup for the agent `gh` guard (#2356, retired by #5701).
  """

  @filename "agent-token"

  @doc "The legacy path removed during startup and remote worker installation."
  @spec path() :: Path.t()
  def path, do: Path.join(Access.budget_state_dir(), @filename)

  @doc "Removes the legacy credential file; it never writes a credential."
  @spec ensure(keyword()) :: :ok | :no_credential | {:error, term()}
  def ensure(opts \\ []) do
    path = Keyword.get(opts, :path, path())
    delete_agent_token_file(path)
  end

  # Resolves the daemon publication credential for in-process GitHub budgeting.
  # This value is never written to disk or returned to an agent process.
  @doc false
  @spec resolve_credential(keyword()) :: String.t() | nil
  def resolve_credential(opts \\ []) do
    case Keyword.get(opts, :token) do
      token when is_binary(token) and token != "" ->
        token

      _absent_or_blank ->
        read_env = Keyword.get(opts, :env_reader, &System.get_env/1)
        read_env.("GITHUB_TOKEN") || read_env.("GH_TOKEN")
    end
  end

  defp delete_agent_token_file(path) do
    case File.rm(path) do
      :ok -> :no_credential
      {:error, :enoent} -> :no_credential
      {:error, reason} -> {:error, {:agent_token_file_unavailable, path, reason}}
    end
  end
end

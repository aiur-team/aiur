defmodule Aiur.AgentSandbox.Git do
  @moduledoc "Host process adapter for Git operations in agent-written workspaces."

  @doc "Run Git with checkout hooks, fsmonitor, and local-file transport disabled."
  @spec command([String.t()], keyword()) :: {String.t(), non_neg_integer()}
  def command(args, opts \\ []) when is_list(args) and is_list(opts) do
    System.cmd(executable(), AgentSandbox.Git.argv(args), opts)
  end

  @doc false
  @spec executable() :: String.t()
  def executable do
    case System.get_env("AIUR_REAL_GIT") do
      path when is_binary(path) and path != "" -> path
      _ -> System.find_executable("git") || "git"
    end
  end

  @doc false
  @spec shell_function() :: String.t()
  def shell_function do
    "git() { command git -c core.fsmonitor= -c core.hooksPath=/dev/null -c protocol.file.allow=never \"$@\"; }"
  end
end

defmodule AgentSandbox.Git do
  @moduledoc "Build hardened Git argv for commands operating on untrusted checkouts."

  @git_config [
    "-c",
    "core.fsmonitor=",
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    # Deny file transports so checkout content cannot feed commands from an
    # agent-controlled local remote into privileged daemon Git operations.
    "protocol.file.allow=never"
  ]

  @doc "Prefix a Git argument vector with settings that disable checkout hooks and local-file transports."
  @spec argv([String.t()]) :: [String.t()]
  def argv(args) when is_list(args) do
    case args do
      ["-C", directory | rest] -> ["-C", directory] ++ @git_config ++ rest
      _ -> @git_config ++ args
    end
  end

  @doc "Run Git with hardened config supplied through Git's environment interface."
  @spec command([String.t()], keyword()) :: {String.t(), non_neg_integer()}
  def command(args, opts \\ []) when is_list(args) and is_list(opts) do
    hardening = [
      {"GIT_CONFIG_COUNT", "3"},
      {"GIT_CONFIG_KEY_0", "core.fsmonitor"},
      {"GIT_CONFIG_VALUE_0", ""},
      {"GIT_CONFIG_KEY_1", "core.hooksPath"},
      {"GIT_CONFIG_VALUE_1", "/dev/null"},
      {"GIT_CONFIG_KEY_2", "protocol.file.allow"},
      {"GIT_CONFIG_VALUE_2", "never"}
    ]

    env = Map.new(Keyword.get(opts, :env, [])) |> Map.merge(Map.new(hardening)) |> Enum.to_list()
    System.cmd("git", args, Keyword.put(opts, :env, env))
  end
end

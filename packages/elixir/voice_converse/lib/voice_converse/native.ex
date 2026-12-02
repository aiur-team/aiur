defmodule VoiceConverse.Native do
  @moduledoc "Locates and runs the packaged `voice-converse-native` executable. No compiler is needed at runtime."

  alias VoiceConverse.AgentFork.OsProcess

  @timeout_ms 1_000

  @doc "Absolute path of the executable inside this application's `priv` directory."
  @spec executable() :: Path.t()
  def executable, do: Application.app_dir(:voice_converse, "priv/voice-converse-native")

  @doc "Runs the executable with `args` within one second and returns its stdout on exit 0."
  @spec run([String.t()]) :: {:ok, String.t()} | {:error, :not_built | :timeout | {non_neg_integer(), String.t()}}
  def run(args) do
    path = executable()

    if File.regular?(path) do
      case OsProcess.run(path, args, [], File.cwd!(), @timeout_ms) do
        {:ok, output, 0} -> {:ok, output}
        {:ok, output, status} -> {:error, {status, output}}
        {:error, :timeout} = error -> error
      end
    else
      {:error, :not_built}
    end
  end
end

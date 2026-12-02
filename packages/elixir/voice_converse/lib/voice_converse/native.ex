defmodule VoiceConverse.Native do
  @moduledoc "Locates and runs the packaged `voice-converse-native` executable. No compiler is needed at runtime."

  @doc "Absolute path of the executable inside this application's `priv` directory."
  @spec executable() :: Path.t()
  def executable, do: Application.app_dir(:voice_converse, "priv/voice-converse-native")

  @doc "Runs the executable with `args`; returns its stdout on exit 0."
  @spec run([String.t()]) :: {:ok, String.t()} | {:error, :not_built | {non_neg_integer(), String.t()}}
  def run(args) do
    path = executable()

    if File.regular?(path) do
      case System.cmd(path, args, stderr_to_stdout: true) do
        {output, 0} -> {:ok, output}
        {output, status} -> {:error, {status, output}}
      end
    else
      {:error, :not_built}
    end
  end
end

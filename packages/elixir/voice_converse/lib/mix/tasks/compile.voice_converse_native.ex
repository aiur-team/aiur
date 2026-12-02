defmodule Mix.Tasks.Compile.VoiceConverseNative do
  @moduledoc """
  Builds `native/voice_converse_native.rs` into `priv/voice-converse-native` with the host's `rustc`.

  Each supported target builds on its own runner; there is no cross compilation. The executable is
  rebuilt when the source or the BEAM's system architecture changes, and `mix release` copies it with the rest of `priv`.
  Set `RUSTC` to choose the compiler.
  """
  use Mix.Task.Compiler

  @source "native/voice_converse_native.rs"
  @executable "voice-converse-native"

  @impl Mix.Task.Compiler
  def run(_args) do
    source = Path.expand(@source, Path.dirname(Mix.Project.project_file()))
    {build(source, Path.join([Mix.Project.app_path(), "priv", @executable])), []}
  end

  @doc "Builds `source` into `target` unless the recorded source digest matches. Raises with rustc's output on failure."
  @spec build(Path.t(), Path.t()) :: :ok | :noop
  def build(source, target) do
    # The architecture keeps a checkout shared between hosts (e.g. a container mount) from reusing a foreign binary.
    arch = to_string(:erlang.system_info(:system_architecture))
    digest = Base.encode16(:crypto.hash(:sha256, [arch, 0, File.read!(source)]))

    if File.regular?(target) and File.read(target <> ".sha256") == {:ok, digest} do
      :noop
    else
      compile(source, target, digest)
    end
  end

  defp compile(source, target, digest) do
    File.mkdir_p!(Path.dirname(target))
    temporary = target <> ".#{System.pid()}.tmp"

    rustc =
      System.get_env("RUSTC") || System.find_executable("rustc") ||
        Mix.raise("VoiceConverse native build requires rustc on PATH or RUSTC")

    try do
      case System.cmd(rustc, ["--edition=2021", "-O", "-C", "strip=symbols", source, "-o", temporary],
             stderr_to_stdout: true
           ) do
        {_, 0} ->
          File.chmod!(temporary, 0o755)
          File.rename!(temporary, target)
          File.write!(target <> ".sha256", digest)
          :ok

        {output, status} ->
          Mix.raise("VoiceConverse native build failed for #{source} (rustc exit #{status}):\n#{output}")
      end
    after
      _ = File.rm(temporary)
    end
  end
end

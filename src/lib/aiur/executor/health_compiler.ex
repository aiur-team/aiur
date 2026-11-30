defmodule Mix.Tasks.Compile.ExecutorHealth do
  use Mix.Task.Compiler

  @moduledoc "Builds the Executor health policy for Mix and the OTP release."

  @source Path.expand("../../../native/executor_health.rs", __DIR__)

  @impl Mix.Task.Compiler
  def run(_args) do
    target = Path.join([Mix.Project.app_path(), "priv", "executor-health"])
    digest = Base.encode16(:crypto.hash(:sha256, File.read!(@source)))

    if File.regular?(target) and File.read(target <> ".sha256") == {:ok, digest} do
      {:noop, []}
    else
      compile(target, digest)
    end
  end

  defp compile(target, digest) do
    File.mkdir_p!(Path.dirname(target))
    temporary = target <> ".#{System.pid()}.tmp"
    rustc = System.find_executable("rustc") || Mix.raise("Executor health requires rustc on PATH; see src/README.md")

    try do
      case System.cmd(rustc, ["--edition=2021", "-O", @source, "-o", temporary], stderr_to_stdout: true) do
        {_, 0} ->
          File.chmod!(temporary, 0o755)
          File.rename!(temporary, target)
          File.write!(target <> ".sha256", digest)
          {:ok, []}

        {output, _status} ->
          Mix.raise("Executor health policy compilation failed:\n#{output}")
      end
    after
      _ = File.rm(temporary)
    end
  end
end

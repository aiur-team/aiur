defmodule Mix.Tasks.Compile.FlakePolicy do
  use Mix.Task.Compiler

  @moduledoc "Compiles the flake policy executable into the release's private directory."

  @impl Mix.Task.Compiler
  def run(_args) do
    source = Path.expand("native/flake_policy.rs")
    target = Path.join([Mix.Project.app_path(), "priv", "flake-policy"])

    if Mix.Utils.stale?([source], [target]) do
      File.mkdir_p!(Path.dirname(target))
      compile(source, target)
    else
      {:noop, []}
    end
  end

  defp compile(source, target) do
    temporary = target <> ".#{System.pid()}.tmp"

    try do
      case System.cmd(System.get_env("RUSTC", "rustc"), ["--edition=2021", "-O", source, "-o", temporary], stderr_to_stdout: true) do
        {_, 0} ->
          File.rename!(temporary, target)
          {:ok, []}

        {output, _} ->
          Mix.shell().error(output)
          {:error, []}
      end
    after
      File.rm(temporary)
    end
  end
end

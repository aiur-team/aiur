defmodule Mix.Tasks.Compile.RetentionPolicy do
  use Mix.Task.Compiler

  @moduledoc "Builds the retention policy executable bundled in the release."

  @impl Mix.Task.Compiler
  def run(_args) do
    priv = Path.join(Mix.Project.app_path(), "priv")
    target = Path.join(priv, "retention-policy")
    source = Path.expand("lib/aiur/retention/policy.rs", Path.dirname(Mix.Project.project_file()))

    if Mix.Utils.stale?([source], [target]), do: compile(priv, source, target), else: {:noop, []}
  end

  defp compile(priv, source, target) do
    File.mkdir_p!(priv)
    temporary = target <> "." <> System.pid()

    try do
      case System.cmd("rustc", ["--edition=2021", "-O", "-C", "strip=symbols", "-o", temporary, source], stderr_to_stdout: true) do
        {_output, 0} ->
          File.chmod!(temporary, 0o755)
          File.rename!(temporary, target)
          {:ok, []}

        {output, _exit_status} ->
          Mix.shell().error(output)
          {:error, []}
      end
    after
      File.rm(temporary)
    end
  end
end

defmodule Mix.Tasks.Compile.CommandDelivery do
  use Mix.Task.Compiler

  @moduledoc "Builds the Rust policy executables bundled in the release."

  @policies [
    {"command-delivery-policy", "lib/aiur/commands/delivery_policy.rs"},
    {"gateway-placement-policy", "lib/aiur/gateway/placement_policy.rs"}
  ]

  @impl Mix.Task.Compiler
  def run(_args) do
    Enum.reduce_while(@policies, {:noop, []}, fn {name, source}, status ->
      case build(name, source) do
        {:error, _} = error -> {:halt, error}
        {:ok, _} = built -> {:cont, built}
        {:noop, _} -> {:cont, status}
      end
    end)
  end

  defp build(name, source) do
    priv = Path.join(Mix.Project.app_path(), "priv")
    target = Path.join(priv, name)
    source = Path.expand(source, Path.dirname(Mix.Project.project_file()))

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

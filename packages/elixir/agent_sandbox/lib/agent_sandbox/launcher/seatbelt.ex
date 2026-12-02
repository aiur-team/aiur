defmodule AgentSandbox.Launcher.Seatbelt do
  @moduledoc "macOS launcher backed by the system Seatbelt sandbox profile."
  @behaviour AgentSandbox.Launcher

  @impl true
  def available?, do: System.find_executable("sandbox-exec") != nil

  @impl true
  def wrap(%{argv: argv, workspace: workspace} = request)
      when is_list(argv) and argv != [] and is_binary(workspace) do
    case System.find_executable("sandbox-exec") do
      nil -> {:error, :launcher_unavailable}
      executable -> {:ok, [executable, "-p", profile(workspace, Map.get(request, :mounts, [])), "--" | argv]}
    end
  end

  @doc "Build a deny-by-default Seatbelt profile for the workspace and explicit mounts."
  @spec profile(Path.t(), list()) :: String.t()
  def profile(workspace, mounts) do
    readable = ["/System", "/usr", "/bin", "/sbin", "/Library/Apple/System/Library", "/etc"]

    rules =
      ["(version 1)", "(deny default)", "(allow process*)"] ++
        Enum.map(readable, &"(allow file-read* (subpath #{quote_path(&1)}))") ++
        ["(allow file-write* (subpath #{quote_path(workspace)}))"] ++
        Enum.flat_map(mounts, fn {source, target, mode} ->
          read = "(allow file-read* (subpath #{quote_path(source)}) (subpath #{quote_path(target)}))"
          if mode == :rw, do: [read, "(allow file-write* (subpath #{quote_path(target)}))"], else: [read]
        end)

    Enum.join(rules, "\n")
  end

  defp quote_path(path), do: inspect(path)
end

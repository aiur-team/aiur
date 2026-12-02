defmodule AgentSandbox.Launcher.Bubblewrap do
  @moduledoc "Linux launcher backed by bubblewrap user and mount namespaces."
  @behaviour AgentSandbox.Launcher

  @system_dirs ~w(/usr /bin /sbin /lib /lib64 /etc/ssl /etc/alternatives)
  @system_files ~w(/etc/hosts /etc/passwd /etc/group /etc/nsswitch.conf /etc/resolv.conf /etc/localtime)

  @impl true
  def available?, do: System.find_executable("bwrap") != nil

  @impl true
  def wrap(%{argv: argv, workspace: workspace} = request)
      when is_list(argv) and argv != [] and is_binary(workspace) do
    case System.find_executable("bwrap") do
      nil -> {:error, :launcher_unavailable}
      executable -> {:ok, [executable | argv(request)]}
    end
  end

  @doc "Build bubblewrap argv for the request without starting a process."
  @spec argv(map()) :: [String.t()]
  def argv(%{argv: command, workspace: workspace} = request) when is_list(command) and command != [] do
    mounts = Map.get(request, :mounts, [])

    [
      "--die-with-parent",
      "--new-session",
      "--unshare-user",
      "--unshare-pid",
      "--unshare-ipc",
      "--unshare-uts",
      "--unshare-cgroup-try",
      "--unshare-net",
      "--tmpfs",
      "/",
      system_mounts(),
      ["--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", "/home", "--tmpfs", "/root"],
      mount_args(workspace, workspace, :rw),
      Enum.map(mounts, fn {source, target, mode} -> mount_args(source, target, mode) end),
      ["--chdir", workspace],
      env_args(Map.get(request, :env, [])),
      ["--", command]
    ]
    |> List.flatten()
  end

  defp system_mounts do
    Enum.flat_map(@system_dirs, fn path -> optional_mount_args(path, path, :ro) end) ++
      Enum.flat_map(@system_files, fn path -> optional_mount_args(path, path, :ro) end)
  end

  defp mount_args(source, target, mode) when mode in [:ro, :rw] do
    flag = if mode == :rw, do: "--bind", else: "--ro-bind"
    make_parents(target) ++ [flag, source, target]
  end

  defp optional_mount_args(source, target, mode) do
    if File.exists?(source), do: mount_args(source, target, mode), else: []
  end

  defp make_parents(path) do
    path
    |> Path.dirname()
    |> Path.split()
    |> Enum.reject(&(&1 in ["/", ""]))
    |> Enum.map_reduce("", fn component, parent ->
      next = Path.join("/" <> parent, component)
      {next, String.trim_leading(next, "/")}
    end)
    |> elem(0)
    |> Enum.flat_map(&["--dir", &1])
  end

  defp env_args(env) do
    ["--clearenv"] ++ Enum.flat_map(env, fn {name, value} -> ["--setenv", name, value] end)
  end
end

defmodule Aiur.Init.ExecutorReminder do
  @moduledoc false
  alias Aiur.Fs

  @fragment_path Path.expand("../../../../packaging/npm/aiur-cli/share/executor-reminder.json", __DIR__)
  @external_resource Path.relative_to(@fragment_path, File.cwd!(), force: true)
  @template @fragment_path |> File.read!() |> Jason.decode!()
  @session_start get_in(@template, ["hooks", "SessionStart", Access.at(0)])
  @reminder Map.fetch!(@template, "reminder")

  @spec install(Path.t()) :: :ok | {:error, term()}
  def install(root) do
    with :ok <- install_hook(Path.join(root, ".claude/settings.json")) do
      install_agents(Path.join(root, "AGENTS.md"))
    end
  end

  defp install_hook(path) do
    with {:ok, original} <- read(path),
         {:ok, settings} <- Jason.decode(if(original == "", do: "{}", else: original)),
         {:ok, updated} <- add_session_hook(settings) do
      if updated == settings, do: :ok, else: write(path, Jason.encode!(updated, pretty: true) <> "\n")
    end
  end

  defp add_session_hook(settings) when is_map(settings) do
    with hooks when is_map(hooks) <- Map.get(settings, "hooks", %{}),
         groups when is_list(groups) <- Map.get(hooks, "SessionStart", []) do
      groups = if @session_start in groups, do: groups, else: [@session_start | groups]
      {:ok, Map.put(settings, "hooks", Map.put(hooks, "SessionStart", groups))}
    else
      _ -> {:error, :invalid_hooks_config}
    end
  end

  defp add_session_hook(_), do: {:error, :invalid_hooks_config}

  defp install_agents(path) do
    with {:ok, original} <- read(path) do
      if @reminder in String.split(original, ~r/\R/), do: :ok, else: write(path, @reminder <> "\n\n" <> original)
    end
  end

  defp read(path) do
    case File.read(path) do
      {:error, :enoent} -> {:ok, ""}
      result -> result
    end
  end

  defp write(path, content) do
    with :ok <- File.mkdir_p(Path.dirname(path)) do
      Fs.atomic_write(path, content)
    end
  end
end

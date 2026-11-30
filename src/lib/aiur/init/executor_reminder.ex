defmodule Aiur.Init.ExecutorReminder do
  @moduledoc false
  alias Aiur.Executor.HookMerge
  alias Aiur.Fs

  @fragment_path Path.expand("../../../../packaging/npm/aiur-cli/share/executor-reminder.json", __DIR__)
  @external_resource @fragment_path
  @template @fragment_path |> File.read!() |> Jason.decode!()
  @fragment Map.fetch!(@template, "hooks")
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
         {:ok, updated} <- HookMerge.merge(settings, :install, @fragment) do
      if updated == settings, do: :ok, else: write(path, Jason.encode!(updated, pretty: true) <> "\n")
    end
  end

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

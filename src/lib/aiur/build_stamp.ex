defmodule Aiur.BuildStamp do
  @moduledoc "Reads the release build stamp without depending on telemetry."

  @spec read(Path.t()) :: map()
  def read(path \\ Path.join(to_string(:code.root_dir()), "AIUR_BUILD_STAMP")) do
    case File.read(path) do
      {:ok, text} -> text |> String.split("\n") |> Enum.flat_map(&entry/1) |> Map.new()
      {:error, _reason} -> %{}
    end
  end

  @spec capture_running() :: :ok
  def capture_running do
    path = Path.join(System.get_env("AIUR_RELEASE_DIR") || to_string(:code.root_dir()), "AIUR_BUILD_STAMP")
    Application.put_env(:aiur, :running_build_stamp, read(path))
  end

  @spec running() :: map()
  def running, do: Application.get_env(:aiur, :running_build_stamp, %{})

  defp entry(line) do
    case String.split(line, "=", parts: 2) do
      [key, value] when key in ["source_sha", "package_version", "repo_root", "built_at"] and value != "" -> [{key, value}]
      _other -> []
    end
  end
end

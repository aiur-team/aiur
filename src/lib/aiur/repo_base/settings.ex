defmodule Aiur.RepoBase.Settings do
  @moduledoc false

  alias Aiur.Config
  alias Aiur.Config.Schema.Dispatch
  alias Aiur.RepoBase
  alias Aiur.RepoBase.Clone

  @spec resolve() :: :disabled | {:ok, String.t(), Path.t(), String.t() | nil}
  def resolve do
    with {:ok, settings} <- Config.settings(),
         {:ok, command} <- build_command(settings),
         url when is_binary(url) and url != "" <- Clone.clone_url() do
      {:ok, url, RepoBase.base_path(url), command}
    else
      _ -> :disabled
    end
  end

  @doc false
  @spec build_command(map()) :: :disabled | {:ok, String.t() | nil}
  def build_command(settings) do
    prewarm = Map.get(settings, :prewarm) || %{}
    command = Map.get(prewarm, :base_build)
    gate = Dispatch.command(settings)

    cond do
      Map.get(prewarm, :enabled) == true and is_binary(command) and command != "" -> {:ok, command}
      is_binary(gate) and gate != "" -> {:ok, nil}
      true -> :disabled
    end
  end

  @doc false
  @spec reset_on_change(map(), Path.t(), (map() -> map())) :: map()
  def reset_on_change(%{base_path: path} = state, base, reset) when not is_nil(path) and path != base, do: reset.(state)
  def reset_on_change(state, _base, _reset), do: state

  @doc false
  @spec poll_interval_ms() :: non_neg_integer()
  def poll_interval_ms do
    case Config.settings() do
      {:ok, settings} -> max(settings.prewarm.poll_seconds || 0, 0) * 1000
      _ -> 0
    end
  end
end

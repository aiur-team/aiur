defmodule Aiur.VoiceConverse.Host.BriefingDelivery do
  @moduledoc false

  alias Aiur.Orchestrator.PauseResume
  alias Aiur.VoiceConverse.Host.BriefingSource
  alias VoiceConverse.Native

  @spec request(:refresh | :pause, String.t()) :: {:ok, String.t()} | {:error, term()}
  def request(:refresh, _key), do: native("refresh")

  def request(:pause, key) do
    with {:ok, prompt} <- native("confirm"), do: {:ok, prompt <> "\n" <> marker(key)}
  end

  @spec reply(String.t(), String.t()) :: {:ok, String.t()} | :unrelated
  def reply(text, key) do
    case String.split(String.trim_leading(text), "\n", parts: 2) do
      [prefix, body] ->
        if String.trim(prefix) == marker(key) and String.trim(body) != "",
          do: {:ok, String.trim(body)},
          else: :unrelated

      _ ->
        :unrelated
    end
  end

  @spec finish(map(), String.t(), keyword()) :: String.t()
  def finish(target, briefing, opts) do
    pause = Keyword.get(opts, :pause, &PauseResume.pause_agent/1)

    case pause.(target.identity) do
      {:ok, :already_paused} -> "The agent is paused. Final briefing: " <> briefing
      {:ok, _id} -> "The agent gave its final briefing and a pause was requested. Final briefing: " <> briefing
      {:error, :timeout} -> "The pause outcome is unknown. Final briefing: " <> briefing
      {:error, _reason} -> "The agent's pause request failed. Final briefing: " <> briefing
    end
  end

  @spec queued_mode(map(), map(), keyword()) :: :paused | :pull | :checkpoint | :muted
  def queued_mode(target, receipt, opts) do
    status = Keyword.get(opts, :briefing_status, &BriefingSource.status/2)

    case status.(target, opts) do
      {:ok, %{state: :paused}} -> :paused
      _ -> listener_mode(receipt)
    end
  end

  defp listener_mode(%{listener_mode: :async}), do: :pull
  defp listener_mode(%{listener_mode: :mute}), do: :muted
  defp listener_mode(_), do: :checkpoint

  defp marker(key), do: "[Briefing " <> key <> "]"

  defp native(mode) do
    with {:ok, output} <- Native.run(["briefing", mode]), do: {:ok, String.trim(output)}
  end
end

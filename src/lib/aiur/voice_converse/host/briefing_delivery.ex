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

  @spec finish(map(), String.t() | nil, keyword()) :: String.t()
  def finish(target, briefing, opts) do
    pause = Keyword.get(opts, :pause, &PauseResume.pause_agent/1)
    pause_result(pause.(target.identity), briefing)
  end

  defp pause_result({:ok, :already_paused}, nil), do: "The agent is paused without a briefing."
  defp pause_result({:ok, _id}, nil), do: "A pause was requested without a briefing."
  defp pause_result({:ok, :already_paused}, briefing), do: "The agent is paused. Final briefing: " <> briefing

  defp pause_result({:ok, _id}, briefing),
    do: "The agent gave its final briefing and a pause was requested. Final briefing: " <> briefing

  defp pause_result(error, briefing) do
    message = if error == {:error, :timeout}, do: "The pause outcome is unknown.", else: "The agent's pause request failed."
    if briefing, do: message <> " Final briefing: " <> briefing, else: message <> " No final briefing arrived."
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

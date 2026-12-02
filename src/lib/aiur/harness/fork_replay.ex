defmodule Aiur.Harness.ForkReplay do
  @moduledoc "Read-only briefing and recent conversation fallback for harnesses without a fork."

  alias Aiur.CodingAgent.Backend
  alias Aiur.SecretRedactor
  alias VoiceConverse.AgentFork.Replay

  @doc "Answer with the caller's same-model, tool-free completion function."
  @spec run(Backend.fork_request(), keyword()) :: Backend.fork_result()
  def run(%{read_only: true, prompt: question}, opts) do
    with model when is_function(model, 1) <- Keyword.get(opts, :replay_model),
         read_context when is_function(read_context, 1) <- Keyword.get(opts, :replay_context),
         {:ok, transcript} <- read_context.(40) do
      context = redact(Enum.join([Keyword.get(opts, :briefing, ""), transcript], "\n\n"))
      model.(Replay.prompt(redact(question), context)) |> result()
    else
      nil -> {:error, :replay_unavailable}
      {:error, _} = error -> error
    end
  rescue
    _ -> {:error, :replay_failed}
  catch
    :exit, _ -> {:error, :replay_failed}
  end

  defp redact(text) do
    text
    |> SecretRedactor.redact()
    |> SecretRedactor.redact_urls()
    |> then(&Regex.replace(~r/\bBearer\s+[A-Za-z0-9._~+\/=-]{8,}/i, &1, "Bearer [REDACTED]"))
  end

  defp result({:ok, answer}) when is_binary(answer), do: result({:ok, answer, %{}})

  defp result({:ok, answer, usage}) when is_binary(answer) and is_map(usage) do
    {:ok, %{fork_id: "replay-#{System.unique_integer([:positive, :monotonic])}", answer: answer, usage: usage}}
  end

  defp result({:error, _} = error), do: error
  defp result(_), do: {:error, :invalid_replay_result}
end

defmodule Aiur.Harness.ForkReplay do
  @moduledoc "Read-only briefing and recent conversation fallback for harnesses without a fork."

  alias Aiur.CodingAgent.Backend
  alias Aiur.SecretRedactor
  alias Aiur.VoiceConverse.Host.{Conversation, Worker}
  alias VoiceConverse.AgentFork.Replay
  alias VoiceConverse.Redact

  @doc "Answer with the caller's same-model, tool-free completion function."
  @spec run(Backend.session(), Backend.fork_request(), keyword()) :: Backend.fork_result()
  def run(session, %{read_only: true, prompt: question}, opts) do
    with model when is_function(model, 1) <- Keyword.get(opts, :replay_model),
         {:ok, context} <- context(session, opts) do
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

  defp context(%{identity: identity} = session, opts) do
    target = %Worker{identity: identity, live_source: session[:live_source]}

    opts = Keyword.put(opts, :n, 40)

    with {:ok, transcript} <- transcript(target, opts) do
      {:ok, redact(Enum.join([Keyword.get(opts, :briefing, ""), transcript], "\n\n"))}
    end
  end

  defp context(_session, _opts), do: {:error, :replay_unavailable}

  defp transcript(target, opts) do
    case Conversation.read(target, opts) do
      {:ok, _} = result -> result
      {:error, :unavailable} -> Conversation.read(target, Keyword.put(opts, :history, nil))
    end
  end

  defp redact(text), do: text |> SecretRedactor.redact() |> SecretRedactor.redact_urls() |> Redact.redact()

  defp result({:ok, answer}) when is_binary(answer), do: result({:ok, answer, %{}})

  defp result({:ok, answer, usage}) when is_binary(answer) and is_map(usage) do
    {:ok, %{fork_id: "replay-#{System.unique_integer([:positive, :monotonic])}", answer: answer, usage: usage}}
  end

  defp result({:error, _} = error), do: error
  defp result(_), do: {:error, :invalid_replay_result}
end

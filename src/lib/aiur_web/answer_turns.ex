defmodule AiurWeb.AnswerTurns do
  @moduledoc """
  Private, budget-fenced answer turns for host apps (#9351).

  A turn answers one host message in an opaque thread. It never files an issue,
  queues a ticket or gives the model tools. Each turn carries its own budget
  reservation: admission fences the output-token cap to it before the provider
  call, and the reservation settles exactly once. State stays in daemon files;
  see `AiurWeb.AnswerTurns.Store`.
  """

  alias Aiur.CodingAgent.AnswerTurnProvider, as: Provider
  alias AiurWeb.AnswerTurns.{Policy, Request, Runner, Store, View}

  @contract_version 1
  @max_output_tokens 4_096
  @min_output_tokens 64
  @history_turns 20
  @decisions %{"not_found" => :not_found, "request_conflict" => :request_conflict, "reservation_used" => :reservation_used, "turn_in_progress" => :turn_in_progress}

  @prompt """
  You answer questions in a private conversation inside a host app. You have no
  tools: you cannot create issues, start work or change anything. Answer in plain
  text. If the user asks for work, describe it and append one fenced block tagged
  aiur-proposal holding a JSON object; the host shows it to the user for review.
  """

  @spec availability(keyword()) :: map()
  def availability(opts) do
    base = %{contract: "aiur.answer_turn", contract_version: @contract_version, deadline_ms: Runner.deadline(opts), provider_timeout_ms: Runner.provider_timeout(opts)}
    limits = %{text_bytes: Request.max_text_bytes(), history_turns: @history_turns, max_output_tokens: @max_output_tokens, min_output_tokens: @min_output_tokens}

    case Provider.resolve(opts) do
      {:ok, provider} -> Map.merge(base, %{available: true, model: provider.model, limits: limits})
      {:error, reason} -> Map.merge(base, %{available: false, reason: reason, limits: limits})
    end
  end

  @doc "Admits, runs and waits up to the deadline for one turn. Returns the turn with `pending` when the deadline passes first."
  @spec ask(String.t(), String.t(), map(), keyword()) :: {:ok, map()} | {:error, atom()}
  def ask(scope, ref, params, opts) do
    with {:ok, ref} <- Request.id(ref, :invalid_thread_ref),
         {:ok, request} <- Request.parse(params),
         {:ok, turn} <- Store.locked(opts, fn -> admit(scope, ref, request, opts) end) do
      {:ok, View.turn(ref, Runner.await(ref, turn, opts))}
    end
  end

  @spec thread(String.t(), String.t(), keyword()) :: {:ok, map()} | {:error, atom()}
  def thread(scope, ref, opts) do
    with {:ok, ref} <- Request.id(ref, :not_found),
         {:ok, %{"scope" => ^scope} = thread} <- Store.locked(opts, fn -> Runner.recovered(ref, opts) end) do
      {:ok, %{thread_ref: ref, turns: Enum.map(thread["turns"], &View.turn(ref, &1))}}
    else
      {:error, _reason} = error -> error
      _other -> {:error, :not_found}
    end
  end

  @spec reservation(String.t(), String.t(), keyword()) :: {:ok, map()} | {:error, atom()}
  def reservation(scope, id, opts) do
    with {:ok, id} <- Request.id(id, :not_found),
         {:ok, %{"scope" => ^scope, "thread_ref" => ref, "request_id" => request_id}} <- Store.reservation(id, opts),
         {:ok, %{} = thread} <- Store.locked(opts, fn -> Runner.recovered(ref, opts) end),
         %{} = turn <- Store.turn(thread, request_id) do
      {:ok, View.receipt(ref, turn)}
    else
      {:error, _reason} = error -> error
      _other -> {:error, :not_found}
    end
  end

  defp admit(scope, ref, request, opts) do
    with {:ok, thread} <- Runner.recovered(ref, opts),
         {:ok, reservation} <- Store.reservation(request.reservation_id, opts),
         {:ok, %{"decision" => decision}} <- Policy.run("admit", admit_input(scope, ref, request, thread, reservation)) do
      decide(decision, scope, ref, thread, request, opts)
    end
  end

  defp decide("replay", _scope, _ref, thread, request, _opts), do: {:ok, Store.turn(thread, request.request_id)}
  defp decide("start", scope, ref, thread, request, opts), do: start(scope, ref, thread, request, opts)
  defp decide(decision, _scope, _ref, _thread, _request, _opts), do: {:error, Map.get(@decisions, decision, :policy_unavailable)}

  # Only ids and states cross to the policy: message text could exceed the per-argument limit.
  defp admit_input(scope, ref, request, thread, reservation) do
    thread = thread && %{scope: thread["scope"], turns: Enum.map(thread["turns"], &Map.take(&1, ~w(request_id fingerprint status)))}
    %{scope: scope, thread_ref: ref, request_id: request.request_id, fingerprint: request.fingerprint, thread: thread, reservation: reservation}
  end

  defp start(scope, ref, thread, request, opts) do
    messages = messages(thread, request)

    with {:ok, provider} <- Provider.resolve(opts),
         {:ok, fence} <- fence(request, messages, provider),
         turn = View.new_turn(request, fence, provider, now(opts)),
         :ok <- Store.put_reservation(%{"reservation_id" => request.reservation_id, "scope" => scope, "thread_ref" => ref, "request_id" => request.request_id}, opts),
         thread = thread || %{"scope" => scope, "thread_ref" => ref, "turns" => []},
         :ok <- Store.put_thread(Map.update!(thread, "turns", &(&1 ++ [turn])), opts) do
      with :ok <- Runner.start(ref, turn, provider, messages, opts), do: {:ok, turn}
    end
  end

  defp fence(request, messages, provider) do
    input_bytes = Enum.reduce(messages, 0, &(&2 + byte_size(&1["content"]) + 16))
    input = %{amount: request.amount, input_bytes: input_bytes, prices: provider.prices, max_output_tokens: @max_output_tokens, min_output_tokens: @min_output_tokens}

    case Policy.run("fence", input) do
      {:ok, %{"decision" => "start"} = fence} -> {:ok, fence}
      {:ok, %{"decision" => "budget_exhausted"}} -> {:error, :budget_exhausted}
      _other -> {:error, :policy_unavailable}
    end
  end

  defp messages(thread, request) do
    history =
      (thread || %{"turns" => []})["turns"]
      |> Enum.filter(&(&1["status"] == "answered"))
      |> Enum.take(-@history_turns)
      |> Enum.flat_map(&[%{"role" => "user", "content" => &1["message"]["text"]}, %{"role" => "assistant", "content" => &1["reply"]["text"]}])

    [%{"role" => "system", "content" => @prompt} | history] ++ [%{"role" => "user", "content" => request.message["text"]}]
  end

  defp now(opts), do: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end).()
end

defmodule AiurWeb.AnswerTurns.Runner do
  @moduledoc """
  Runs an admitted answer turn once, records its reply and settles its
  reservation in the same write. A turn still pending after the provider
  timeout plus a grace period (a daemon restart mid-call) is recorded as
  `interrupted` and settled at its worst case.
  """

  alias AiurWeb.AnswerTurns.{Policy, Store}

  @deadline_ms 60_000
  @provider_timeout_ms 300_000
  @grace_ms 60_000
  @poll_ms 100
  @errors ~w(provider_timeout provider_failed rate_limited credit_limited unauthorized)a

  @spec deadline(keyword()) :: pos_integer()
  def deadline(opts), do: Keyword.get(opts, :deadline_ms, @deadline_ms)

  @spec provider_timeout(keyword()) :: pos_integer()
  def provider_timeout(opts), do: Keyword.get(opts, :provider_timeout_ms, @provider_timeout_ms)

  @spec start(String.t(), map(), map(), [map()], keyword()) :: :ok | {:error, :runner_unavailable}
  def start(ref, turn, provider, messages, opts) do
    case Task.Supervisor.start_child(supervisor(opts), fn -> run(ref, turn, provider, messages, opts) end) do
      {:ok, _pid} -> :ok
      _error -> {:error, :runner_unavailable}
    end
  end

  @doc "Waits until the turn leaves `pending` or the deadline passes, then returns its latest state."
  @spec await(String.t(), map(), keyword()) :: map()
  def await(ref, %{"status" => "pending"} = turn, opts), do: poll(ref, turn, now(opts) + deadline(opts), opts)
  def await(_ref, turn, _opts), do: turn

  @spec recovered(String.t(), keyword()) :: {:ok, map() | nil} | {:error, atom()}
  def recovered(ref, opts) do
    with {:ok, %{} = thread} <- Store.thread(ref, opts) do
      now = now(opts)
      stale = for %{"status" => "pending", "created_at_ms" => at, "request_id" => id} <- thread["turns"], now - at > provider_timeout(opts) + @grace_ms, do: id
      if stale == [], do: {:ok, thread}, else: persist(Enum.reduce(stale, thread, &interrupt(&2, &1, now)), opts)
    end
  end

  defp interrupt(thread, id, now), do: Store.update_turn(thread, id, &failed(&1, "interrupted", now))

  defp persist(thread, opts), do: with(:ok <- Store.put_thread(thread, opts), do: {:ok, thread})

  defp poll(ref, %{"request_id" => id} = turn, deadline_at, opts) do
    with true <- now(opts) < deadline_at,
         :ok <- Process.sleep(@poll_ms),
         {:ok, %{} = thread} <- Store.thread(ref, opts),
         %{"status" => "pending"} = latest <- Store.turn(thread, id) do
      poll(ref, latest, deadline_at, opts)
    else
      %{} = finished -> finished
      _deadline_or_unreadable -> turn
    end
  end

  defp run(ref, turn, provider, messages, opts) do
    result = call(provider, messages, turn["budget"]["max_output_tokens"], opts)
    Store.locked(opts, fn -> record(ref, turn["request_id"], result, opts) end)
  end

  defp call(provider, messages, cap, opts) do
    task = Task.Supervisor.async_nolink(supervisor(opts), fn -> provider.complete.(messages, cap) end)

    case Task.yield(task, provider_timeout(opts)) || Task.shutdown(task, :brutal_kill) do
      {:ok, {:ok, %{} = completion}} -> {:ok, completion}
      {:ok, {:error, reason}} -> {:error, reason}
      nil -> {:error, :provider_timeout}
      _crashed -> {:error, :provider_failed}
    end
  end

  defp record(ref, id, result, opts) do
    with {:ok, %{} = thread} <- Store.thread(ref, opts),
         %{"status" => "pending"} = turn <- Store.turn(thread, id),
         {:ok, done} <- complete(turn, result, now(opts)) do
      Store.put_thread(Store.update_turn(thread, id, fn _pending -> done end), opts)
    end
  end

  defp complete(turn, {:ok, completion}, now) do
    usage = Map.get(completion, :usage)

    with {:ok, reply} <- Policy.run("reply", %{text: Map.get(completion, :text) || ""}),
         {:ok, settlement} <- Policy.run("settle", %{usage: if(is_map(usage), do: usage), prices: turn["budget"]["prices"], worst_case_amount: turn["budget"]["worst_case_amount"]}) do
      reply = Map.merge(reply, %{"model" => Map.get(completion, :model), "finish_reason" => Map.get(completion, :finish_reason)})
      {:ok, %{turn | "status" => "answered", "reply" => reply, "completed_at_ms" => now, "budget" => settled(turn["budget"], settlement, now)}}
    end
  end

  defp complete(turn, {:error, reason}, now), do: {:ok, failed(turn, if(reason in @errors, do: Atom.to_string(reason), else: "provider_error"), now)}

  # A failed call may still have been billed, so it settles at the fenced worst case.
  defp failed(turn, code, now) do
    settlement = %{"spent_amount" => turn["budget"]["worst_case_amount"], "coverage" => "worst_case"}
    %{turn | "status" => "failed", "error" => code, "completed_at_ms" => now, "budget" => settled(turn["budget"], settlement, now)}
  end

  defp settled(budget, settlement, now), do: Map.merge(budget, Map.put(settlement, "settled_at_ms", now)) |> Map.put("state", "settled")

  defp supervisor(opts), do: Keyword.get(opts, :task_supervisor, Aiur.TaskSupervisor)
  defp now(opts), do: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end).()
end

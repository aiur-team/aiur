defmodule Aiur.BuildQueueCLI do
  @moduledoc "Human and JSON views of the version 1 build queue read model."
  alias Aiur.BuildOrder.ProgressRenderer
  alias Aiur.{BuildQueue, JSONSafe}
  alias Aiur.BuildQueue.{BudgetHolds, ClaimProbe, DispatchDeclines, MutationCLI, SetSummary}

  @spec run(keyword()) :: 0 | 1 | 64 | 124
  def run(opts \\ [])

  def run(opts) do
    case Keyword.get(opts, :verb, :show) do
      :show ->
        show(opts)

      :order ->
        if is_nil(opts[:queue]) and is_nil(opts[:to]),
          do: show(Keyword.put(opts, :order_only, true)),
          else: MutationCLI.run(opts)

      _ ->
        MutationCLI.run(opts)
    end
  end

  defp show(opts) do
    with :ok <- validate(opts),
         envelope <- BuildQueue.show(Keyword.get(opts, :server, Aiur.Project.via(Aiur.BuildQueue.Server))),
         {:ok, envelope} <- select(envelope, Keyword.get(opts, :queue)) do
      probe = Keyword.get(opts, :claim_probe, ClaimProbe.impl())
      envelope = envelope |> select_next(probe) |> BudgetHolds.annotate(ClaimProbe.budget_holds(probe)) |> mark_stalled(opts) |> JSONSafe.normalize()

      if Keyword.get(opts, :json, false),
        do: IO.puts(Jason.encode!(envelope)),
        else: human(envelope, opts)

      if envelope["status"] in ["running", "writes_paused"], do: 0, else: 1
    else
      {:error, reason} ->
        Keyword.get(opts, :error_fun, &default_error/1).("aiur: queue show #{reason}")
        1
    end
  end

  # Sample dispatch after the queue RPC: orchestrator callers of the read model must not call themselves.
  defp select_next(%{queues: [_ | _] = queues} = envelope, probe) do
    if Enum.all?(queues, &(is_integer(Map.get(&1, :set_rank)) and Map.has_key?(&1, :counts))) do
      envelope
      |> DispatchDeclines.annotate(probe)
      |> SetSummary.select_next(ClaimProbe.next_set(probe))
    else
      envelope
    end
  end

  defp select_next(envelope, _probe), do: envelope

  defp mark_stalled(envelope, opts) do
    capacity = Keyword.get(opts, :capacity, %{})

    free_slots =
      case capacity do
        %{capacity: %{available: available}} when is_integer(available) -> available
        %{available: available} when is_integer(available) -> available
        _ -> 0
      end

    now = Keyword.get(opts, :now_ms, System.system_time(:millisecond))

    Map.update(envelope, :queues, [], fn queues ->
      Enum.map(queues, &Map.put(&1, :stalled?, SetSummary.stalled?(&1, now, free_slots)))
    end)
  end

  defp default_error(message), do: IO.puts(:stderr, message)

  defp validate(opts) do
    if Keyword.get(opts, :queue) in [nil] or (is_binary(opts[:queue]) and opts[:queue] != ""),
      do: :ok,
      else: {:error, "expects a non-empty queue name"}
  end

  defp select(envelope, nil), do: {:ok, envelope}

  defp select(%{status: status} = envelope, _name) when status not in [:running, :writes_paused],
    do: {:ok, envelope}

  defp select(envelope, name) do
    case Enum.filter(envelope.queues, &(&1.name == name)) do
      [] -> {:error, "could not find queue #{inspect(name)}"}
      queues -> {:ok, %{envelope | queues: queues}}
    end
  end

  defp human(envelope, opts) do
    if opts[:order_only] do
      print_order_check(envelope)
    else
      print_model(envelope)
    end
  end

  defp print_model(envelope) do
    IO.puts("build queue  #{envelope["status"]}  captured #{envelope["snapshot"]["captured_at"]}")

    if retry = get_in(envelope, ["build_queue", "store_retry"]) do
      IO.puts("  store error #{retry["last_error"]}  next retry #{retry["next_retry_at"]}")
    end

    print_order(envelope["order"])
    if envelope["github_budget_hold"], do: IO.puts(envelope["github_budget_hold"])

    envelope["sources"]
    |> Enum.sort()
    |> Enum.each(fn {name, source} ->
      IO.puts("#{name}  observed #{source["observed_at"] || "unknown"}  #{freshness(source)}#{reasons(source)}")
    end)

    next = Enum.find(envelope["queues"], &(is_integer(&1["set_rank"]) and &1["next"] == true))
    if next, do: IO.puts("NEXT  #{next["name"]}  rank #{next["set_rank"]}")
    Enum.each(envelope["queues"], &print_queue/1)
  end

  defp freshness(%{"freshness" => freshness, "age_ms" => age}) when is_integer(age),
    do: "#{freshness} (#{age(age)} ago)"

  defp freshness(%{"freshness" => "unknown"}), do: "unknown"
  defp freshness(%{"freshness" => freshness}), do: "#{freshness} (age unknown)"
  defp age(ms) when ms >= 60_000, do: "#{div(ms, 60_000)}m"
  defp age(ms), do: "#{div(ms, 1000)}s"
  defp reasons(%{"reasons" => []}), do: ""
  defp reasons(source), do: "  reasons #{inspect(source["reasons"])}"

  defp print_queue(queue) do
    IO.puts("#{queue["name"]}  #{progress(queue["progress"])}#{if queue["held"], do: "  held", else: ""}#{if queue["stalled?"], do: "  STALLED >1h with free slots", else: ""}")

    if is_integer(queue["effort_weight"]), do: IO.puts("  effort weight #{queue["effort_weight"]}")
    print_summary(queue)

    if queue["start_trigger"],
      do: IO.puts("  start on #{queue["start_trigger"]}#{if queue["start_trigger_source"] == "config", do: " (default)", else: ""}")

    IO.puts("  pos  ticket  state  waiting on  rank")

    Enum.each(queue["items"], fn item ->
      IO.puts("  #{item["position"] || "—"}  ##{item["number"]}  #{item_state(item)}  #{item_waiting(item)}  #{rank(item)}#{attention(item)}#{pending_write(item)}")
    end)

    Enum.each(queue["elsewhere"] || [], fn [number, owner] ->
      IO.puts("  —  ##{number}  owned elsewhere  #{owner || "another set"}")
    end)
  end

  defp print_summary(queue) do
    if is_integer(queue["set_rank"]) and queue["counts"] do
      counts = queue["counts"]

      IO.puts(
        "  set rank #{queue["set_rank"]}  #{queue["state"]}  held #{queue["held"]}  ready #{counts["ready"] || "unknown"} / startable #{counts["startable"] || "unknown"} / started #{counts["started"] || "unknown"} / done #{counts["done"] || "unknown"}#{if queue["waiting_reason"], do: "  #{queue["waiting_reason"]}"}"
      )

      if queue["critical_path"],
        do: IO.puts("  critical path: ##{queue["critical_path"]["number"]} gates #{queue["critical_path"]["gates"]}")
    end
  end

  defp print_order(%{"actual" => actual, "declared" => declared, "source" => source}) do
    IO.puts("queue order  actual #{Enum.join(actual, " > ")}#{if declared, do: "  declared #{Enum.join(declared, " > ")} (#{source})", else: "  declared unavailable"}")
  end

  defp print_order(_), do: :ok

  defp print_order_check(envelope) do
    print_order(envelope["order"])

    case envelope["order"] do
      %{"declared" => declared, "actual" => actual} when is_list(declared) ->
        if declared != actual, do: IO.puts("WARNING: actual queue rank differs from declared order")

      _ ->
        IO.puts("WARNING: no declared feature order is available to compare")
    end

    Enum.each(envelope["queues"], &IO.puts("#{&1["set_rank"] || "unknown"}  #{&1["name"]}"))
  end

  defp progress(progress) do
    completion = %{
      progress: progress["percent"],
      progress_resolution: progress["resolution"],
      progress_resolved_count: progress["resolved"],
      member_count: progress["total"]
    }

    rendered = ProgressRenderer.terminal(completion)

    if is_number(progress["percent"]),
      do: "#{rendered} (completed #{progress["completed"] || "unknown"}/#{progress["total"] || "unknown"})",
      else: rendered
  end

  defp item_state(%{"stale" => %{"age_ms" => age_ms}, "state" => state}), do: "#{state} (stale, observed #{age(age_ms)} ago)"
  defp item_state(%{"state" => "unknown", "reason" => reason}) when is_binary(reason), do: "unknown (#{reason})"
  defp item_state(%{"state" => "unknown"}), do: "unknown (not yet observed)"
  defp item_state(%{"state" => "overridden"}), do: "overridden (todo not set by the queue)"
  defp item_state(item), do: item["state"]

  defp pending_write(%{"pending_write" => %{"age_ms" => age_ms} = write}) do
    kind = if write["action"] == "unmark", do: "marker removal", else: "marker write"
    error = if write["last_error"], do: ", last error #{write["last_error"]}", else: ""
    "  pending #{kind} since #{age(age_ms)} (#{write["attempts"]} failed attempts#{error})"
  end

  defp pending_write(_item), do: ""

  defp item_waiting(%{"reason" => "queue_set_order:" <> _ = reason}), do: reason

  defp item_waiting(%{"dispatch_decline" => decline} = item) when is_binary(decline) do
    case waiting(item["prerequisites"]) do
      "—" -> "dispatch declined: #{decline}"
      prerequisites -> "#{prerequisites}, dispatch declined: #{decline}"
    end
  end

  defp item_waiting(item), do: waiting(item["prerequisites"])

  defp waiting(prerequisites) do
    case Enum.reject(prerequisites, &(&1["verdict"] == "satisfied" and &1["optimistic"] != true)) do
      [] ->
        "—"

      edges ->
        Enum.map_join(
          edges,
          ", ",
          &(&1["description"] || "##{&1["number"]} #{&1["verdict"]} (#{&1["source"]})")
        )
    end
  end

  defp rank(%{"downstream_open" => count, "rank" => [_, priority | _]}) when is_integer(count),
    do: "#{count} downstream · p#{priority}"

  defp rank(_item), do: "unknown"
  defp attention(%{"attention" => nil}), do: ""
  defp attention(item), do: "  attention #{inspect(item["attention"])}"
end

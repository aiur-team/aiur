defmodule Aiur.BuildQueue.Writer do
  @moduledoc "Serial label writes with durable intents and a rolling minute write budget."
  alias Aiur.BuildQueue.{AttentionActions, Bookkeeping, Events, WriteEvidence, WriteProtocol}

  @spec new() :: map()
  def new, do: %{writes: [], failures: %{}, retries: %{}, ensured?: false, paused?: false}

  @spec run(map(), list(), map()) :: map()
  def run(context, actions, runtime) do
    context = Map.merge(context, %{writer: runtime, status: if(runtime.paused?, do: :writes_paused, else: :running), promoted: [], write_attentions: [], write_results: []})
    {bookkeeping, writes} = Enum.split_with(actions, fn {action, _} -> action in [:mark_override, :mark_external_hold, :clear_external_hold, :dequeue] end)
    {attentions, writes} = Enum.split_with(writes, fn {action, _} -> action in [:attention_open, :attention_resolve] end)
    context = Enum.reduce_while(attentions ++ bookkeeping ++ writes, context, &execute/2)
    promoted = Enum.reverse(context.promoted)
    if promoted != [], do: context.claim_probe.notify_demand(promoted)
    context
  end

  defp execute({action, id}, context) when action in [:promote, :withdraw, :mark, :unmark] do
    context =
      case Map.get(context.writer.retries, {action, id}) do
        %{at: at, delays: delays} ->
          if context.clock.() >= at, do: retry(context, action, id, delays), else: record(context, action, id, {:error, :retry_wait})

        nil ->
          retry(context, action, id, [1_000, 4_000, 16_000])
      end

    if context.status == :running, do: {:cont, context}, else: {:halt, context}
  end

  defp execute({:hold_release, id}, context) do
    case context.observations[id] do
      %{labels: labels} ->
        withdrawn? = Enum.any?(context.document.intents, &(&1.issue_id == id and &1.action == :withdraw and &1.outcome in [nil, :ok] and MapSet.new(&1.target_labels) == MapSet.new(labels)))
        if withdrawn?, do: execute({:withdraw_observed, id}, context), else: {:cont, context}

      nil ->
        {:cont, context}
    end
  end

  defp execute({action, _key} = command, context) when action in [:attention_open, :attention_resolve] do
    context = AttentionActions.execute(context, command)
    if context.status == :store_unavailable, do: {:halt, context}, else: {:cont, context}
  end

  defp execute({action, _id} = command, context) when action in [:mark_override, :mark_external_hold, :clear_external_hold, :withdraw_observed, :dequeue] do
    document = Bookkeeping.apply(context.document, command)

    case context.store.save(document) do
      :ok ->
        Events.saved(context.document, document)
        {:cont, %{context | document: document}}

      {:error, _reason} ->
        {:halt, %{context | status: :store_unavailable}}
    end
  end

  defp execute(_action, context), do: {:cont, context}

  defp retry(context, action, id, delays) do
    if action == :promote and not WriteEvidence.fresh?(context, id), do: record(context, action, id, {:error, :stale_observation}), else: attempt(context, action, id, delays)
  end

  defp attempt(context, action, id, delays) do
    case prepare(context, action) do
      {:wait, context} ->
        record(context, action, id, {:error, :paced})

      {:error, context, result} ->
        context |> record(action, id, result) |> outcome(action, id, result, delays)

      {:ok, context} ->
        {context, result} = WriteProtocol.attempt(context, action, id, context.writer)
        context |> record(action, id, result) |> outcome(action, id, result, delays)
    end
  end

  defp record(context, action, id, result), do: %{context | write_results: context.write_results ++ [{action, id, result}]}

  defp prepare(context, :mark) when not context.writer.ensured? do
    case reserve(context) do
      {:wait, context} -> {:wait, context}
      {:ok, context} -> ensure(context)
    end
  end

  defp prepare(context, _action), do: reserve(context)

  defp ensure(context) do
    case context.tracker.ensure_labels([context.marker]) do
      :ok -> prepare(%{context | writer: %{context.writer | ensured?: true}}, :mark)
      result -> {:error, context, result}
    end
  end

  defp reserve(context) do
    now = context.clock.()
    writes = Enum.filter(context.writer.writes, &(now - &1 < 60_000))
    writer = %{context.writer | writes: writes}

    if length(writes) < context.max_writes do
      {:ok, %{context | writer: %{writer | writes: writes ++ [now]}}}
    else
      {:wait, %{context | writer: writer, status: :paced}}
    end
  end

  defp outcome(%{status: :store_unavailable} = context, _action, _id, _result, _delays), do: context

  defp outcome(context, action, id, result, delays) do
    case WriteProtocol.classify(result) do
      :ok -> success(context, action, id)
      :reobserve -> context
      :paused -> %{context | status: :writes_paused, writer: %{context.writer | paused?: true}}
      :retry -> failed(context, action, id, delays)
    end
  end

  defp success(context, action, id) do
    retries = Map.delete(context.writer.retries, {action, id})
    writer = %{context.writer | failures: Map.delete(context.writer.failures, id), retries: retries, paused?: false}
    promoted = if action == :promote, do: [id | context.promoted], else: context.promoted
    context = %{context | writer: writer, promoted: promoted, status: :running}
    AttentionActions.execute(context, {:attention_resolve, {:write_failed, id}})
  end

  defp failed(context, action, id, delays) do
    count = Map.get(context.writer.failures, id, 0) + 1
    context = %{context | writer: %{context.writer | failures: Map.put(context.writer.failures, id, count)}}
    context = if count >= 5, do: latch(context, id), else: context
    again(context, action, id, delays)
  end

  defp again(%{status: :store_unavailable} = context, _action, _id, _delays), do: context
  defp again(context, action, id, []), do: %{context | writer: %{context.writer | retries: Map.delete(context.writer.retries, {action, id})}}

  defp again(context, action, id, [delay | rest]) do
    context.schedule.(self(), :retry_writes, delay)
    retries = Map.put(context.writer.retries, {action, id}, %{at: context.clock.() + delay, delays: rest})
    %{context | writer: %{context.writer | retries: retries}}
  end

  defp latch(context, id) do
    key = {:write_failed, id}
    pending? = not Enum.any?(context.document.latches, &(&1.key == key and &1.emitted?))
    context = AttentionActions.execute(context, {:attention_open, key})
    if pending?, do: %{context | write_attentions: context.write_attentions ++ [{:attention_open, key}]}, else: context
  end
end

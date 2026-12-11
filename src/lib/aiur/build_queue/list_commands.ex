defmodule Aiur.BuildQueue.ListCommands do
  @moduledoc false
  alias Aiur.BuildQueue.{ListMutations, Model.Intent, Observer, Offload, QueueRanks, QueueTriggers, Reconcile, Settings}

  @spec prepare(map(), tuple()) :: {:ok, map(), list(), map(), [String.t()]} | {:error, term()}
  def prepare(state, command) do
    state = Offload.with_snapshot(state)
    observations = Reconcile.observations(state)

    with {:ok, document, actions} <- edit(state.document, command, state.clock.()),
         {:ok, current_labels, missing} <- open_members(state, command) do
      {actions, already_marked} = skip_existing_markers(actions, current_labels, state)
      document = advance_generation(state, command, document, current_labels)
      document = record(state, document, actions, observations, current_labels)
      document = record_existing_markers(document, already_marked, current_labels, state)
      {:ok, document, actions, observations, missing}
    end
  end

  defp advance_generation(state, {:add, _, opts}, document, current_labels) do
    with %{id: id} <- Enum.find(state.document.queues, &(&1.name == opts[:queue])),
         members = for(item <- state.document.items, item.queue_id == id, do: item.issue_id),
         true <- members != [] and Enum.all?(members, &(not Map.has_key?(current_labels, &1))),
         true <- Offload.read(fn -> Enum.all?(members, &match?({:ok, %{open?: false, state_reason: "completed"}}, Observer.closure(state, &1))) end, false) do
      ListMutations.advance_generation(document, id)
    else
      _ -> document
    end
  end

  defp advance_generation(_state, _command, document, _current_labels), do: document

  defp skip_existing_markers(actions, labels, state) do
    marker = "#{state.settings.tracker.github.label_prefix}:queued"

    Enum.split_with(actions, fn
      {:mark, id} -> marker in (get_in(labels, [id, :labels]) || []) and not unmarked_last?(state, id)
      _ -> false
    end)
    |> then(fn {existing, remaining} -> {remaining, Enum.map(existing, &elem(&1, 1))} end)
  end

  # After an unmark, which may still be running, a listed marker proves nothing: write it again.
  defp unmarked_last?(state, id) do
    latest = state.document.intents |> Enum.reverse() |> Enum.find(&(&1.issue_id == id and &1.action in [:mark, :unmark]))
    match?(%{action: :unmark}, latest) or (is_nil(latest) and MapSet.member?(Map.get(state, :cleared, MapSet.new()), id))
  end

  defp record_existing_markers(document, [], _current_labels, _state), do: document

  # `current_labels` is the live listing that found these markers. The reconcile
  # observations can be empty while an earlier marker write is still pending, so
  # they cannot be relied on for an id here.
  defp record_existing_markers(document, ids, current_labels, state) do
    existing =
      Enum.map(ids, fn id ->
        labels = get_in(current_labels, [id, :labels]) || []
        target_labels = Enum.uniq(labels ++ ["#{state.settings.tracker.github.label_prefix}:queued"])
        %Intent{id: Ecto.UUID.generate(), issue_id: id, action: :mark, target_labels: target_labels, recorded_at_ms: state.clock.(), outcome: :ok}
      end)

    %{document | intents: document.intents ++ existing}
  end

  @spec queue_id(map()) :: {:ok, String.t()} | {:error, :queue_limit}
  defdelegate queue_id(document), to: ListMutations

  @spec only_deferred_or_satisfied_marks?(list(), map(), String.t()) :: boolean()
  def only_deferred_or_satisfied_marks?(failures, observations, marker) do
    Enum.all?(failures, fn
      {_action, _id, {:error, :in_flight}} ->
        true

      {:mark, _id, {:error, :paced}} ->
        true

      {:mark, id, _result} ->
        case Map.get(observations, id) do
          %{labels: labels} -> marker in labels
          _ -> false
        end

      _ ->
        false
    end)
  end

  @spec record(map(), map(), list(), map()) :: map()
  @spec record(map(), map(), list(), map(), map()) :: map()
  def record(state, document, actions, observations, current_labels \\ %{}) do
    intents = Enum.map(actions, &intent(&1, observations, current_labels, state))
    %{document | intents: document.intents ++ intents}
  end

  @spec pending(map()) :: list()
  def pending(document) do
    members = MapSet.new(document.items, & &1.issue_id)

    document.intents
    |> Enum.filter(&(&1.action in [:mark, :unmark]))
    |> Enum.reverse()
    |> Enum.uniq_by(& &1.issue_id)
    |> Enum.reverse()
    |> Enum.reject(&(&1.outcome == :ok))
    |> Enum.filter(&wanted?(&1, members))
    |> Enum.map(&{&1.action, &1.issue_id})
  end

  # Replay only what current membership still wants: a stale request recovered after a crash must not strip a member's marker.
  defp wanted?(%{action: :mark, issue_id: id}, members), do: MapSet.member?(members, id)
  defp wanted?(%{action: :unmark, issue_id: id}, members), do: not MapSet.member?(members, id)

  defp edit(document, {:set_trigger, name, trigger}, _now), do: QueueTriggers.set(document, name, trigger)
  defp edit(document, {:set_effort_weight, name, weight}, _now), do: QueueRanks.set_effort_weight(document, name, weight)
  defp edit(document, {:add, ids, opts}, now), do: ListMutations.add(document, ids, opts, DateTime.from_unix!(now, :millisecond))
  defp edit(document, {:remove, id}, _now), do: ListMutations.remove(document, id)
  defp edit(document, {:reorder, id, at}, _now), do: ListMutations.reorder(document, id, at)
  defp edit(document, {:add_edge, prerequisite, dependent}, _now), do: ListMutations.add_edge(document, prerequisite, dependent)

  defp open_members(state, {:add, ids, _}) do
    max_age = Settings.observation_max_age_ms(state.settings)

    # A stale or unavailable observation treats every ID as not yet observed: queue it pending unless a closure read shows it closed.
    {labels, missing} =
      case listing(state, max_age) do
        {:ok, labels, observed_at} ->
          now = state.clock.()
          if observed_at > now or now - observed_at > max_age, do: {%{}, ids}, else: {labels, Enum.reject(ids, &Map.has_key?(labels, &1))}

        _ ->
          {%{}, ids}
      end

    # The listing holds only open issues, so only a closure read tells a closed issue from one not yet polled.
    closed? = Offload.read(fn -> Enum.any?(missing, &match?({:ok, %{open?: false}}, Observer.closure(state, &1))) end, false)
    if closed?, do: {:error, :closed}, else: {:ok, labels, missing}
  end

  defp open_members(_state, _command), do: {:ok, %{}, []}

  # A second, later listing; a tracker that already outran the first read is not asked again.
  defp listing(%{snapshot_read: :none}, _max_age), do: :none
  defp listing(%{tracker: tracker}, max_age), do: Offload.read(fn -> tracker.open_issue_labels(max_age) end, :none, Offload.snapshot_wait_ms())

  defp intent({action, id}, observations, current_labels, state) do
    marker = "#{state.settings.tracker.github.label_prefix}:queued"
    labels = if observations[id], do: observations[id].labels, else: []
    targets = if action == :mark, do: Enum.uniq(labels ++ [marker]), else: Enum.reject(labels, &(&1 == marker))
    # Persist the request as well as each attempt, so pacing or a crash cannot lose marker work.
    preexisting_todo? = action == :mark and "#{state.settings.tracker.github.label_prefix}:todo" in (get_in(current_labels, [id, :labels]) || [])
    %Intent{id: Ecto.UUID.generate(), issue_id: id, action: action, target_labels: targets, recorded_at_ms: state.clock.(), preexisting_todo?: preexisting_todo?, outcome: nil}
  end
end

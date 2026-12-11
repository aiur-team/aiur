defmodule Aiur.BuildQueue.Reconcile do
  @moduledoc false

  alias Aiur.BuildQueue.{ClaimProbe, Hints, Model.Observation, NativeObserver, Observer, Ordering, PendingWrites, Planner, PRObserver, Sets, Settings, Withdrawal}

  alias Aiur.StartTrigger.ProgressStore

  @type plan :: {[Planner.item_state()], [Planner.action()], map(), map(), MapSet.t(String.t()), map(), list()}

  @spec plan(map()) :: plan()
  def plan(state) do
    {freshness, observations} = snapshot(state)
    plan(Map.put(state, :freshness, freshness), observations)
  end

  @spec plan(map(), map()) :: plan()
  def plan(state, observations) do
    input = struct!(Planner.Input, Map.to_list(state.document) ++ [now_ms: state.clock.(), opts: []])
    promoted = Map.new(input.items, &{&1.issue_id, if(&1.promoted_at, do: DateTime.to_unix(&1.promoted_at, :millisecond))})

    latest_label_intents =
      input.intents
      |> Enum.reverse()
      |> Enum.filter(&(&1.action in [:mark, :unmark, :withdraw]))
      |> Enum.uniq_by(& &1.issue_id)
      |> MapSet.new(& &1.id)

    # The last successful mark dates the evidence a marker removal needs, so it outlives the recency window.
    marks = input.intents |> Enum.reverse() |> Enum.filter(&(&1.action == :mark and &1.outcome == :ok)) |> Enum.uniq_by(& &1.issue_id)
    latest_label_intents = MapSet.union(latest_label_intents, MapSet.new(marks, & &1.id))

    intents =
      Enum.filter(input.intents, fn intent ->
        recent? = state.reconciles - Map.get(state.intent_reconciles, intent.id, 0) < 2
        outstanding? = promoted[intent.issue_id] != nil and intent.recorded_at_ms >= promoted[intent.issue_id]
        recent? or MapSet.member?(latest_label_intents, intent.id) or (intent.action == :withdraw and (outstanding? or MapSet.member?(state.holds, intent.issue_id)))
      end)

    opts = [
      start_trigger: Settings.start_trigger(state.settings),
      label_prefix: state.settings.tracker.github.label_prefix,
      observation_max_age_ms: Settings.observation_max_age_ms(state.settings),
      withdrawal_holds: state.holds,
      optimistic_dependents: optimistic_dependents(state.claim_probe),
      source_verdicts: Map.get(state, :source_verdicts, %{}),
      marker_misses: Map.get(state, :marker_misses, %{}),
      pending_writes: PendingWrites.list(state.document),
      write_in_flight: in_flight_transition(state),
      merged_open_grace_ms: state.settings.build_queue.merged_open_grace_seconds * 1000
    ]

    {observations, cache} = closures(state, observations)
    input = %{input | opts: opts, observations: observations, intents: intents}
    {input, cache, published} = enrich_prerequisites(input, state, cache)
    {input, begins} = Withdrawal.prepare(input, state.claim_probe)
    {projections, actions} = Planner.plan(input)
    {projections, begins ++ actions, input.observations, cache, Keyword.fetch!(input.opts, :withdrawal_holds), published, input.edges}
  end

  # The planner gates the item being written, so its write must not make the whole listing unreadable.
  defp in_flight?(%{writer: %{in_flight: %{action: action, id: id}}}, %{action: action, issue_id: id}), do: true
  defp in_flight?(_state, _intent), do: false

  defp in_flight_transition(%{writer: %{in_flight: %{action: action, id: id}}}) when action in [:promote, :withdraw], do: id
  defp in_flight_transition(_state), do: nil

  defp optimistic_dependents(probe) do
    case ClaimProbe.optimistic_records(probe) do
      {:ok, records} -> MapSet.new(records, & &1["ticket"])
      {:error, _} -> MapSet.new()
    end
  end

  defp enrich_prerequisites(input, state, cache) do
    # Keep existing PR evidence fixed while selecting native-dependency candidates.
    {observations, published} = PRObserver.observe(input.observations, state)
    {input, cache} = NativeObserver.observe(%{input | observations: observations}, state, cache)
    watch_approvals(input, state)
    known = MapSet.new(state.document.edges, & &1.prerequisite)
    new_edges = Enum.reject(input.edges, &MapSet.member?(known, &1.prerequisite))
    state = %{state | document: %{state.document | edges: new_edges}} |> Map.put(:published_pr_versions, published)
    {observations, published} = PRObserver.observe(input.observations, state)
    {%{input | observations: observations}, cache, published}
  end

  defp watch_approvals(input, state) do
    queues = Map.new(input.queues, &{&1.id, &1})
    triggers = Map.new(input.items, &{&1.issue_id, Settings.effective_trigger(queues[&1.queue_id], state.settings)})
    ids = for edge <- input.edges, triggers[edge.dependent] == :pr_approved, do: edge.prerequisite
    ProgressStore.watch(Enum.uniq(ids), :pr_approved, observation_max_age_ms: Settings.observation_max_age_ms(state.settings))
  end

  @spec write_hints([Planner.item_state()], MapSet.t(String.t()), map(), Aiur.Config.Schema.t(), map() | nil) :: true
  def write_hints(projections, holds, document, settings \\ Aiur.Config.settings!(), observations \\ nil) do
    held_queues = for queue <- document.queues, queue.held, do: queue.id
    persisted = for item <- document.items, item.hold != nil or item.queue_id in held_queues, do: item.issue_id
    holds = MapSet.union(holds, MapSet.new(persisted))

    ranks = critical_ranks(projections, document)

    rows =
      for p <- projections,
          p.state not in [:removed, :completed, :cancelled],
          do:
            {p.issue_id, hint(p.rank), MapSet.member?(holds, p.issue_id) or p.state == :held or (p.state == :unknown and Hints.held?(p.issue_id)), trigger(p.issue_id, document, settings),
             elem(Map.get(ranks, p.issue_id, {0, 0}), 0)}

    :ets.insert(Hints.table_ref(), rows)
    retained = MapSet.new(rows, &elem(&1, 0))
    for row <- :ets.tab2list(Hints.table_ref()), not MapSet.member?(retained, elem(row, 0)), do: :ets.delete(Hints.table_ref(), elem(row, 0))
    Hints.publish_sets(Sets.snapshot(document, projections, settings, observations))
  end

  defp critical_ranks(projections, document) do
    open = for p <- projections, p.state not in [:removed, :completed, :cancelled, :unknown], do: p.issue_id
    Ordering.critical_ranks(Map.get(document, :edges, []), open)
  end

  defp hint({downstream, _priority, position, _age, _id}), do: {downstream, position}

  defp trigger(id, document, settings) do
    item = Enum.find(document.items, &(&1.issue_id == id))
    queue = item && Enum.find(document.queues, &(&1.id == item.queue_id))
    if queue, do: Settings.effective_trigger(queue, settings), else: Settings.start_trigger(settings)
  end

  # Prerequisite closure evidence extends a fresh open listing; an unknown listing yields none.
  defp closures(state, observations) do
    rows = Map.values(observations)

    cond do
      rows != [] -> Observer.enrich(state, observations, rows |> Enum.map(& &1.observed_at_ms) |> Enum.max())
      Map.get(state, :freshness) == :fresh -> Observer.enrich(state, observations, state.clock.())
      true -> {%{}, Map.get(state, :closure_cache, %{})}
    end
  end

  @spec observations(map()) :: %{String.t() => Observation.t()}
  def observations(state) do
    {_freshness, observations} = snapshot(state)
    observations
  end

  @spec snapshot(map()) :: {:fresh | :unknown, map()}
  def snapshot(state) do
    {freshness, observations, _observed_at_ms} = observed_snapshot(state)
    {freshness, observations}
  end

  @spec observed_snapshot(map()) :: {:fresh | :unknown, map(), integer() | nil}
  def observed_snapshot(state) do
    max_age = Settings.observation_max_age_ms(state.settings)
    pending = if state.document, do: Enum.filter(state.document.intents, &(is_nil(&1.outcome) and not in_flight?(state, &1))), else: []
    after_intent = pending |> Enum.map(& &1.recorded_at_ms) |> Enum.max(fn -> 0 end)

    listing = Map.get_lazy(state, :snapshot_read, fn -> state.tracker.open_issue_labels(max_age) end)
    # The tracker can publish a newer observation while this read is in progress.
    now = state.clock.()

    case listing do
      {:ok, labels, observed_at_ms} when observed_at_ms >= after_intent and observed_at_ms <= now and now - observed_at_ms <= max_age ->
        observations =
          Map.new(labels, fn {id, row} ->
            {id, %Observation{issue_id: id, open?: true, labels: row.labels, state_reason: nil, pr: nil, observed_at_ms: observed_at_ms}}
          end)

        {:fresh, observations, observed_at_ms}

      _ ->
        {:unknown, %{}, nil}
    end
  end
end

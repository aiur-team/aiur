defmodule AiurWeb.Build.IndexReader do
  @moduledoc false
  alias Aiur.BuildOrder.{Index, Metadata}
  alias Aiur.Orchestrator.WaitingReason.Dispatch
  alias AiurWeb.Build.{Freshness, NowRows, PackRead, PlannedRows, ProgressPRFacts}
  alias AiurWeb.BuildOrder.PlanningSource.PackLoader
  alias AiurWeb.OperatorControlCenter.PayloadLoader

  @spec read(MapSet.t() | :all, map(), keyword()) :: map()
  def read(dirty, previous, opts) do
    core = Index.read_core_parts(dirty, opts)
    parts = Map.merge(previous, core)
    feature_packs = read_part(:packs, dirty, Map.put(parts, :packs, Map.get(parts, :feature_packs, parts[:packs])), fn -> load_packs(opts) end)
    parts = Map.put(parts, :feature_packs, feature_packs)

    repo =
      case parts[:repository] do
        {:ok, repo} -> repo
        _ -> nil
      end

    todo_ids = open_todo_ids(parts[:open], parts[:settings])

    now =
      read_part(:now, dirty, parts, fn -> read_now(repo, todo_ids, opts) end)

    now = attach_now_waits(now)
    parts = Map.put(parts, :now, now)
    active = MapSet.new(producer_rows(now), & &1.num)
    context = Index.planning_context(parts, active)

    planned =
      read_part(:planned, dirty, parts, fn ->
        PlannedRows.build(parts[:queue], context.history_snapshot, active: active, todo_label: context.todo_label, capacity: capacity_reasons(now))
        |> attach_dispatch_waits(now)
      end)

    nq = read_part(:not_queued, dirty, parts, fn -> attach_dispatch_waits(context.not_queued, now) end)
    parts = parts |> Map.put(:planned, planned) |> Map.put(:not_queued, nq)
    Map.put(parts, :packs, fn index -> PackRead.read(index, opts) end)
  end

  defp read_part(key, dirty, previous, fun) do
    if dirty == :all or MapSet.member?(dirty, key), do: Index.safe_read(key, fun), else: previous[key]
  end

  defp load_packs(opts), do: Keyword.get(opts, :pack_loader, &PackLoader.load_packs/0).()

  defp read_now(repo, todo_ids, opts) do
    units_fun = Keyword.get(opts, :units_fun, fn -> PayloadLoader.load(:last_built).units end)
    catalog = units_fun.()
    pr_facts = ProgressPRFacts.read(catalog, lookup: Keyword.get(opts, :pr_lookup))
    unit_rows = unit_rows(catalog, repo)
    units_now = NowRows.build(catalog, repository: repo, todo_ids: todo_ids, pr_facts: pr_facts)

    if map_size(units_now.rows) > 0 do
      Map.put(units_now, :unit_rows, unit_rows)
    else
      read_fleet_rows(repo, unit_rows, opts)
    end
  end

  defp read_fleet_rows(repo, unit_rows, opts) do
    snapshot_fun = Keyword.get(opts, :running_rows_fun, &Freshness.read_running_rows/1)

    case snapshot_fun.(opts) do
      {:ok, %{statuses: statuses, running: running}} when is_list(statuses) and is_list(running) ->
        rows = fleet_rows(statuses, running)

        NowRows.build(%{status: :ready, snapshot: %{rows: rows}}, repository: repo, pr_facts: ProgressPRFacts.read(rows, lookup: Keyword.get(opts, :pr_lookup)))
        |> Map.put(:unit_rows, merge_dispatch_waits(unit_rows, statuses, repo))

      {:error, :timeout} ->
        {:error, :running_snapshot_timeout}

      {:error, _unavailable} ->
        {:error, :running_snapshot_unavailable}
    end
  end

  defp open_todo_ids(%{status: :available, tickets: tickets}, settings) when is_list(tickets) do
    prefix =
      case settings do
        {:ok, settings} -> settings.tracker.github.label_prefix
        _ -> "agent"
      end

    label = prefix <> ":todo"

    tickets
    |> Enum.filter(&(is_list(Map.get(&1, :labels)) and label in Map.get(&1, :labels)))
    |> MapSet.new(&Map.get(&1, :identifier))
  end

  defp open_todo_ids(_open, _settings), do: MapSet.new()

  defp unit_rows(%{status: status, snapshot: %{rows: rows}}, {owner, repo}) when status in [:ready, :empty] do
    rows
    |> Enum.filter(fn row ->
      case row[:identity] do
        %{owner: ^owner, repository: ^repo} -> true
        _ -> false
      end
    end)
    |> Map.new(&{&1.identity.identifier, &1})
  end

  defp unit_rows(_catalog, _repo), do: %{}

  defp merge_dispatch_waits(units, statuses, {owner, repo}) do
    Enum.reduce(statuses, units, fn
      %{tracker_identity: %{owner: ^owner, repository: ^repo, identifier: id}, dispatch_wait: wait}, rows ->
        Map.update(rows, id, %{dispatch_wait: wait}, &Map.put(&1, :dispatch_wait, wait))

      _status, rows ->
        rows
    end)
  end

  defp merge_dispatch_waits(units, _fleet, _repo), do: units

  defp fleet_rows(statuses, running) do
    running_by_identifier = Map.new(running, &{Map.get(&1, :identifier), &1})

    Enum.map(statuses, fn status ->
      identifier = Map.get(status, :identifier)
      running = Map.get(running_by_identifier, identifier)
      now_row(status, running)
    end)
    |> Enum.reject(&is_nil/1)
  end

  # Waiting text for queued tickets the capacity policy holds, from their Units rows (#7892).
  defp capacity_reasons(%{unit_rows: rows}) when is_map(rows),
    do: for({id, %{capacity_reason: text}} when is_binary(text) <- rows, {num, ""} <- [Integer.parse(id)], into: %{}, do: {num, String.slice(text, 0, 400)})

  defp capacity_reasons(_now), do: %{}

  defp attach_now_waits(%{rows: rows, unit_rows: unit_rows} = now) do
    %{now | rows: Map.new(rows, fn {id, row} -> {id, put_dispatch_wait(row, unit_rows)} end)}
  end

  defp attach_now_waits(now), do: now

  defp attach_dispatch_waits(%{rows: rows} = part, %{unit_rows: unit_rows}) do
    %{part | rows: Enum.map(rows, &put_dispatch_wait(&1, unit_rows))}
  end

  defp attach_dispatch_waits(part, _now), do: part

  defp put_dispatch_wait(row, unit_rows) do
    with %{dispatch_wait: %{} = wait} <- unit_rows[to_string(row.num)],
         text when is_binary(text) <- Dispatch.render(wait) do
      Map.put(row, :dispatch_wait, String.slice(text, 0, 400))
    else
      _ -> row
    end
  end

  defp producer_rows(%{rows: rows}) when is_map(rows), do: Map.values(rows)
  defp producer_rows(_), do: []

  defp now_row(%{identifier: _identifier, state: :running} = summary, running) when is_map(running), do: now_row(summary, running, :running)

  defp now_row(%{identifier: _identifier, state: :paused, work_state: :retrying} = summary, running) when is_map(running), do: now_row(summary, running, :retrying)

  defp now_row(%{identifier: _identifier, state: :paused, session_id: session} = summary, running) when is_binary(session) and is_map(running),
    do: now_row(summary, running, :running)

  defp now_row(_summary, _running), do: nil

  defp now_row(summary, running, bucket) do
    identity = Map.get(summary, :tracker_identity)
    waiting = Map.get(summary, :waiting_reason)
    summary = Map.merge(summary, Map.take(running, [:started_at, :agent_family, :backend, :resolved_model, :effort, :progress_percent, :progress_freshness, :usage_limit_reset_at]))

    %{
      identity: identity,
      labels: Map.get(summary, :labels, []),
      reason_labels: Map.get(summary, :reason_labels),
      runtime: %{
        bucket: bucket,
        work_state: Map.get(summary, :work_state, :working),
        usage_limit_reset_at: Map.get(summary, :usage_limit_reset_at) || get_in(summary, [:runtime, :usage_limit_reset_at])
      },
      reasons: %{waiting: waiting, pause: Map.get(summary, :pause_reason), native_hold: Map.get(running, :native_hold)},
      timestamps: %{started_at: Map.get(summary, :started_at)},
      effort: Map.get(summary, :effort),
      priority: Map.get(summary, :priority),
      build_lane: Metadata.parse(Map.get(summary, :labels, [])).lane,
      open_command_count: Map.get(summary, :open_decision_count, 0),
      agent_family: Map.get(summary, :agent_family),
      backend: Map.get(summary, :backend),
      progress_percent: Map.get(summary, :progress_percent),
      progress_freshness: Map.get(summary, :progress_freshness)
    }
  end
end

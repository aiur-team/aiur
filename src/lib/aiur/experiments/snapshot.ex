defmodule Aiur.Experiments.Snapshot do
  @moduledoc false
  alias Aiur.Experiments.{Catalog, Evaluation, Evidence, Journal, Paths, Persistence, Reader, Schema, SnapshotPersistence, WindowData}

  alias Aiur.Experiments.Packs.DeliverySpeed.TicketFlow

  @spec freeze(String.t(), String.t() | nil, keyword()) :: {:ok, map()} | {:error, term()}
  def freeze(id, name \\ nil, opts \\ []) do
    with :ok <- Persistence.recover_one(id), {:ok, prepared} <- prepare(id, name, opts), do: commit_prepared(prepared)
  end

  @spec prepare(String.t(), String.t() | nil, keyword()) :: {:ok, map()} | {:error, term()}
  def prepare(id, name, opts) do
    ctx = context(opts)

    with :ok <- Persistence.writable(id),
         {:ok, spec, false} <- Reader.spec(id),
         name = name || default_window(spec),
         {:ok, snapshots} <- all(id),
         old = latest_window(snapshots, name),
         :new <- disposition(snapshots, old, opts),
         :ok <- Evaluation.report_progress(ctx, %{stage: :evaluating_metrics}),
         {:ok, data} <- WindowData.evaluate(spec, name, ctx),
         :ok <- Evaluation.report_progress(ctx, %{stage: :building_snapshot}),
         {:ok, snapshot} <- prepare_spec(spec, name, old, data, opts) do
      {:ok, %{id: id, spec: spec, name: name, old: old, snapshot: snapshot, opts: opts}}
    end
  end

  defp disposition(snapshots, old, opts) do
    case opts[:freeze_job_id] do
      nil -> with :ok <- reason(old, opts), do: :new
      job_id -> replay(snapshots, old, opts[:reason], job_id)
    end
  end

  defp replay(_snapshots, old, nil, _job_id) when not is_nil(old), do: {:ok, %{existing: old}}

  defp replay(snapshots, _old, _reason, job_id) do
    case Enum.find(snapshots, &(&1["freeze_job_id"] == job_id)) do
      nil -> :new
      snapshot -> {:ok, %{existing: snapshot}}
    end
  end

  @spec prepare_spec(map(), String.t(), map() | nil, map(), keyword()) :: {:ok, map()} | {:error, term()}
  def prepare_spec(spec, name, old, data, opts) do
    data = retain_old(old, data, spec["design"]["assign_by"] || "start")
    with :ok <- reason(old, opts), :ok <- size_guard(data.metrics, opts), do: {:ok, build(spec, name, old, data, opts)}
  end

  @spec commit_prepared(map()) :: {:ok, map()} | {:error, term()}
  def commit_prepared(%{existing: snapshot}), do: {:ok, snapshot}

  def commit_prepared(prepared) do
    with :ok <- unchanged_spec(prepared.id, prepared.spec),
         {:ok, old} <- latest(prepared.id, prepared.name),
         true <- old == prepared.old,
         :ok <- SnapshotPersistence.commit(prepared.id, prepared.name, prepared.snapshot, prepared.opts) do
      {:ok, prepared.snapshot}
    else
      false -> {:error, :stale_preparation}
      error -> error
    end
  end

  @spec unchanged_spec(String.t(), map()) :: :ok | {:error, term()}
  def unchanged_spec(id, expected) do
    with {:ok, current, false} <- Reader.spec(id) do
      if Map.delete(current, "registered_at") == Map.delete(expected, "registered_at"), do: :ok, else: {:error, :stale_preparation}
    end
  end

  @spec default_window(map()) :: String.t()
  def default_window(spec), do: if(spec["design"]["kind"] == "before_after", do: "before", else: "observation")

  defp context(opts) do
    ctx = Keyword.get(opts, :context, %{})
    if opts[:now], do: Map.put(ctx, :clock, opts[:now]), else: ctx
  end

  defp reason(nil, _opts), do: :ok
  defp reason(old, opts), do: if(is_binary(opts[:reason]) and String.trim(opts[:reason]) != "", do: :ok, else: {:error, {:reason_required, old["revision"]}})

  defp retain_old(nil, data, _assign_by), do: data

  defp retain_old(old, data, assign_by) do
    metrics = Map.new(data.metrics, fn {ref, result} -> {ref, retain_metric(ref, result, old, data.window, assign_by)} end)
    %{data | metrics: metrics}
  end

  defp retain_metric(ref, result, old, window, assign_by) do
    if TicketFlow.window_relative?(ref) do
      result
    else
      saved = (get_in(old, ["metrics", ref, "observations"]) || []) |> Enum.filter(&retained?(&1, window, assign_by))
      {pending, completed} = Enum.split_with(saved, & &1["censored"])
      rows = (completed ++ result["observations"] ++ pending) |> Enum.uniq_by(& &1["unit_id"]) |> Enum.sort_by(& &1["unit_id"])
      Map.put(result, "observations", rows)
    end
  end

  defp retained?(row, window, assign_by) do
    alias Aiur.Experiments.Sources.Common
    at = if assign_by == "finish", do: row["finished_at"] || row["at"], else: row["started_at"] || row["at"]

    case Common.timestamp(at) do
      %DateTime{} = time -> Common.in_window?(time, %{start: Common.timestamp(window["start"]), end: Common.timestamp(window["end"])})
      _unknown -> false
    end
  end

  defp size_guard(metrics, opts) do
    counts = Map.new(metrics, fn {ref, metric} -> {ref, length(metric["observations"])} end)
    limit = Keyword.get(opts, :max_observations, settings_limit())
    if Enum.sum(Map.values(counts)) > limit, do: {:error, {:too_many_observations, counts}}, else: :ok
  end

  defp settings_limit do
    case Aiur.Config.settings() do
      {:ok, %{experiments: config}} -> config.max_snapshot_observations
      _ -> 50_000
    end
  end

  defp build(spec, name, old, data, opts) do
    snapshot = %{
      "schema_version" => Schema.current(),
      "experiment_id" => spec["id"],
      "window_name" => name,
      "window" => data.window,
      "revision" => if(old, do: old["revision"] + 1, else: 1),
      "computed_at" => timestamp(opts),
      "aiur_version" => to_string(Application.spec(:aiur, :vsn)),
      "packs" => packs(spec, context(opts)),
      "metrics" => Map.new(data.metrics, fn {ref, result} -> {ref, Map.put(result, "summary", result_summary(ref, result))} end)
    }

    snapshot = Map.put(snapshot, "observation_count", Enum.sum(for {_ref, result} <- data.metrics, do: length(result["observations"])))
    snapshot = if opts[:freeze_job_id], do: Map.put(snapshot, "freeze_job_id", opts[:freeze_job_id]), else: snapshot
    Map.put(snapshot, "sha256", Evidence.hash(snapshot))
  end

  defp timestamp(opts), do: (opts[:now] || DateTime.utc_now()) |> DateTime.to_iso8601()

  @spec packs(map(), map()) :: [map()]
  def packs(spec, ctx) do
    catalog = Map.get_lazy(ctx, :catalog, fn -> Catalog.load(ctx) end)
    spec["metrics"] |> Enum.map(&(String.split(&1["ref"], "/") |> hd())) |> Enum.uniq() |> Enum.sort() |> Enum.map(&pack(&1, catalog))
  end

  defp pack(id, catalog) do
    case catalog.packs[id] do
      nil -> %{"id" => id, "version" => nil, "definition_sha256" => nil}
      module when is_atom(module) -> %{"id" => id, "version" => module.version(), "definition_sha256" => Evidence.hash(module.metrics())}
      pack -> %{"id" => id, "version" => pack["version"], "definition_sha256" => Evidence.hash(Map.delete(pack, "file"))}
    end
  end

  @spec summary([map()]) :: map()
  def summary(rows) do
    values = Enum.map(rows, & &1["value"]) |> Enum.sort()
    %{"n" => length(values), "median" => quantile(values, 0.5), "p25" => quantile(values, 0.25), "p75" => quantile(values, 0.75), "min" => List.first(values), "max" => List.last(values)}
  end

  defp result_summary(ref, result) do
    if TicketFlow.window_relative?(ref) and get_in(result, ["coverage", "state"]) in ["not_captured", "unavailable"] do
      summary([])
    else
      metric_summary(ref, result["observations"])
    end
  end

  @spec metric_summary(String.t(), [map()]) :: map()
  def metric_summary("delivery-speed/creation_to_final_merge", rows) do
    {censored, completed} = Enum.split_with(rows, & &1["censored"])
    values = Enum.map(completed, & &1["value"]) |> Enum.sort()
    pending = Enum.map(censored, & &1["value"])
    Map.merge(summary(completed), %{"p50" => quantile(values, 0.5), "p90" => quantile(values, 0.9), "censored_n" => length(censored), "censored_max" => Enum.max(pending, fn -> nil end)})
  end

  def metric_summary("delivery-speed/hung_tickets", rows), do: %{"n" => length(rows), "total" => Enum.sum_by(rows, & &1["value"])}

  def metric_summary("delivery-speed/no_progress_hours", rows) do
    totals = Enum.group_by(rows, &get_in(&1, ["attrs", "progress_class"]), & &1["value"])
    %{"n" => length(rows), "inactive" => Enum.sum(totals["inactive"] || []), "deliberate_wait" => Enum.sum(totals["deliberate_wait"] || [])}
  end

  def metric_summary("delivery-speed/post_merge_open_hours", rows) do
    {pending, completed} = Enum.split_with(rows, & &1["censored"])
    Map.merge(summary(completed), %{"censored_n" => length(pending), "censored_total" => Enum.sum_by(pending, & &1["value"])})
  end

  def metric_summary(_ref, rows), do: summary(rows)

  defp quantile([], _q), do: nil

  defp quantile(values, q) do
    index = (length(values) - 1) * q
    low = Enum.at(values, floor(index))
    low + (Enum.at(values, ceil(index)) - low) * (index - floor(index))
  end

  @spec latest(String.t(), String.t()) :: {:ok, map() | nil} | {:error, term()}
  def latest(id, name) do
    with {:ok, snapshots} <- all(id) do
      {:ok, latest_window(snapshots, name)}
    end
  end

  defp latest_window(snapshots, name),
    do:
      snapshots
      |> Enum.filter(&(&1["window_name"] == name))
      |> Enum.max_by(& &1["revision"], fn -> nil end)

  @spec all(String.t()) :: {:ok, [map()]} | {:error, term()}
  def all(id) do
    with {:ok, journal} <- Journal.read(Paths.file(id, "journal.ndjson")),
         :ok <- existing_revisions(id, journal) do
      Paths.file(id, "snapshots/*.r*.json") |> Path.wildcard() |> Enum.sort() |> Enum.reduce_while({:ok, []}, &read_next(&1, &2, journal))
    end
  end

  defp existing_revisions(id, journal) do
    missing? =
      journal
      |> Enum.filter(&(&1["kind"] in ["frozen", "baseline_imported"]))
      |> Enum.any?(fn entry ->
        not File.regular?(Paths.file(id, "snapshots/#{entry["window"]}.r#{entry["revision"]}.json"))
      end)

    if missing?, do: {:error, :tampered}, else: :ok
  end

  defp read_next(path, {:ok, snapshots}, journal) do
    with {:ok, snapshot} <- read(path), :ok <- journaled(snapshot, journal) do
      {:cont, {:ok, snapshots ++ [snapshot]}}
    else
      error -> {:halt, error}
    end
  end

  @spec read(Path.t()) :: {:ok, map()} | {:error, term()}
  def read(path) do
    with {:ok, snapshot} <- Reader.json(path),
         true <- Evidence.hash(Map.delete(snapshot, "sha256")) == snapshot["sha256"],
         :ok <- imported_source_valid(snapshot),
         {:ok, snapshot} <- Schema.migrate(snapshot) do
      {:ok, snapshot}
    else
      {:error, {:newer_version, _}} = error -> error
      _ -> {:error, :tampered}
    end
  end

  defp imported_source_valid(%{"baseline_import" => %{"source_bytes_base64" => encoded, "source_sha256" => sha}}) do
    with {:ok, bytes} <- Base.decode64(encoded),
         true <- :crypto.hash(:sha256, bytes) |> Base.encode16(case: :lower) == sha do
      :ok
    else
      _ -> {:error, :tampered}
    end
  end

  defp imported_source_valid(_snapshot), do: :ok

  defp journaled(snapshot, entries) do
    kind = if snapshot["baseline_import"], do: "baseline_imported", else: "frozen"

    found =
      Enum.any?(entries, fn entry ->
        entry["kind"] == kind and entry["window"] == snapshot["window_name"] and entry["revision"] == snapshot["revision"] and
          entry["sha256"] == snapshot["sha256"] and
          (kind == "frozen" or entry["source_sha256"] == get_in(snapshot, ["baseline_import", "source_sha256"]))
      end)

    if found, do: :ok, else: {:error, :tampered}
  end
end

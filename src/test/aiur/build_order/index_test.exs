Code.require_file("../../support/build_home/queue_read_model_fixture.ex", __DIR__)

defmodule Aiur.BuildOrder.IndexTest do
  use ExUnit.Case, async: true
  import Aiur.TestSupport.BuildHome.IndexParts
  alias Aiur.BuildOrder.{Epic, Index, Lifecycle, ProviderHealth}
  alias Aiur.Heroicons
  alias Aiur.Test.BuildHome.QueueReadModelFixture, as: Queue
  alias AiurWeb.Build.{Payload, PlannedRows}

  test "legacy feature epics without stored colors receive distinct palette hues" do
    row = row(7)
    feature = %{slug: "legacy", label: "Legacy", hue: 175, epics: [%{key: "first", label: "First"}, %{key: "second", label: "Second"}], from: row.created_at, to: :none, baseline: :none}
    features = %{features: %{"legacy" => feature}, owners: %{}, also: %{}, health: health()}
    p = parts([row])
    p = put_in(p[:features], {:ok, features})

    assert {:ok, index} = assemble(p)
    assert index.lanes["first"].hue == 280
    assert index.lanes["second"].hue == 170
    assert index.lanes["first"].hue != index.lanes["second"].hue
  end

  test "legacy epic colours follow creation order, not day-of-month" do
    # "early" starts on the 28th and "late" on the 3rd of the next month, so a
    # raw DateTime struct comparison (day-of-month first) would order "late"
    # first and recolour "early" as more features appear.
    early = %{slug: "early", label: "Early", hue: 175, epics: [%{key: "f-early", label: "Early"}], from: ~U[2026-09-28 00:00:00Z], to: :none, baseline: :none}
    late = %{slug: "late", label: "Late", hue: 175, epics: [%{key: "f-late", label: "Late"}], from: ~U[2026-10-03 00:00:00Z], to: :none, baseline: :none}
    p = parts([row(7)]) |> put_in([:features], {:ok, %{features: %{"early" => early, "late" => late}, owners: %{}, also: %{}, health: health()}})

    assert {:ok, index} = assemble(p)
    assert index.lanes["f-early"].hue == 280
    assert index.lanes["f-late"].hue == 170
  end

  test "joins history facts, resolved membership, timing, edges and merged PR" do
    r = row(7, %{labels: ["bug", "complexity:2"], merged_at: ~U[2026-10-07 14:20:00Z], pr_number: 233, agent_model: "codex", agent_effort: "high"})
    p = parts([r])
    feature = %{slug: "pag", label: "Pagination", hue: 175, epics: [%{key: "f-pag", label: "Page"}], from: r.created_at, to: :none, baseline: :none}
    p = put_in(p, [:features], {:ok, %{features: %{"pag" => feature}, owners: %{7 => %{feature: "pag", epic: "f-pag", joined_at: r.created_at}}, also: %{}, health: health()}})
    assert {:ok, index} = assemble(p)
    t = index.all["7"]

    assert Map.take(t, [:sec, :status, :pct, :type, :cx, :pts, :feature, :epic, :pr]) ==
             %{sec: "hist", status: "done", pct: 100, type: "bug", cx: 2, pts: 2, feature: "pag", epic: "f-pag", pr: %{num: 233, state: "merged"}}

    assert t.start == now() and t.end == now() and t.start_src == "label"
    assert t.agent == %{model: "codex", name: nil, effort: "high", state: nil}
    assert t.deps_missing == 0
    assert index.features["pag"].stats["done"] == 1
    assert index.features["pag"].stats["pct"] == 100
    assert {:ok, ^t} = Payload.row(t)
    p = put_in(p, [:history], {:ok, %{rows: %{7 => %{r | end: :unknown}}, health: health()}})
    assert {:ok, undated} = assemble(p)
    assert undated.hist == [] and undated.history_meta.undated == 1
    assert undated.features["pag"].stats["done"] == 1
    assert undated.features["pag"].stats["pct"] == 100
  end

  test "now wins over history and plan; every resolver result survives unknown inputs" do
    p = parts([row(12), row(13), row(14)]) |> Map.put(:features, {:error, :down}) |> Map.put(:overrides, {:error, :down})
    p = p |> put_in([:now, :rows], %{"12" => now_row(12)}) |> put_in([:planned, :rows], [plan_row(12)])
    assert {:ok, index} = assemble(p)
    assert map_size(index.all) == 3
    assert index.sources.features.state == "unavailable"
    assert index.feature_progress.reason == "states unavailable · planned count unavailable"
    assert index.all["12"].sec == "now"

    for {_id, row} <- index.all do
      assert row.epic == "unsorted"
      assert row.feature == nil and row.also == []
    end

    context = Index.resolver_context(p, 13)
    assert context.owning_feature == :unknown and context.override == :unknown
    assert Epic.resolve(context, %{general: general(), features: :unknown}).source == "unknown"
  end

  test "planning context keeps an open ticket read timeout unavailable without raising" do
    parts = parts() |> Map.put(:open, {:error, :timeout})

    context = Index.planning_context(parts, MapSet.new())

    assert context.not_queued == %{
             state: :unavailable,
             reasons: [:open_tickets_timeout],
             observed_at: nil,
             truncated?: false,
             skipped: 0,
             rows: []
           }
  end

  test "preserves closure causes and unknown title, model and complexity" do
    p =
      parts([
        row(1, %{lifecycle: %Lifecycle{state: :closed, state_reason: :not_planned}}),
        row(2, %{title: :unknown, lifecycle: %Lifecycle{state: :closed, state_reason: :duplicate}}),
        row(3, %{lifecycle: %Lifecycle{state: :closed, state_reason: :unknown}})
      ])

    assert {:ok, index} = assemble(p)
    assert index.all["1"].status == "not_planned"
    for id <- ~w(2 3), do: assert(index.all[id].status == "closed")
    for {_id, t} <- index.all, do: assert(t.pct == nil and t.agent == nil and t.cx == nil and t.pts == nil)
    assert index.all["2"].title == ""
  end

  test "catalogue follows general config then feature start date then unsorted; counts cover all rows" do
    p = parts([row(1)]) |> put_in([:now, :rows], %{"2" => now_row(2)}) |> put_in([:planned, :rows], [plan_row(3)])
    p = put_in(p, [:not_queued, :rows], [%{num: 4, sec: "nq", status: "open", ord: 4, cx: 3, pts: 3}])
    feature = fn slug, date -> %{slug: slug, label: slug, hue: 42, epics: [%{key: "f-#{slug}", label: slug}], from: date, to: :none, baseline: :none} end
    p = put_in(p, [:features], {:ok, %{features: %{"aaa" => feature.("aaa", ~U[2026-10-01 00:00:00Z]), "zzz" => feature.("zzz", ~U[2026-09-01 00:00:00Z])}, owners: %{}, also: %{}, health: health()}})
    p = Map.put(p, :pack_metadata, %{"workstreams" => [%{"id" => "aaa", "icon" => "home", "summary" => "Feature summary", "wave" => "0b"}]})
    assert {:ok, index} = assemble(p)
    assert index.order == ~w(bugs design infra docs f-zzz f-aaa unsorted)
    design = __DIR__ |> Path.join("../../fixtures/build_home/live.json") |> File.read!() |> Jason.decode!()
    # E1: actual schema defaults must retain the frozen design catalogue.
    for key <- ~w(bugs design infra docs) do
      assert Payload.scrub(Map.delete(index.lanes[key], :svg)) |> Map.delete("hue") == Map.delete(design["lanes"][key], "hue")
      assert index.lanes[key].svg =~ "<svg"
    end

    assert Enum.map(~w(bugs design infra docs), &index.lanes[&1].hue) == [8, 120, 55, 215]

    assert index.lanes["f-aaa"] == %{
             key: "f-aaa",
             label: "aaa",
             hue: 170,
             icon: "home",
             svg: Heroicons.svg("home"),
             summary: "Feature summary",
             wave: "0b",
             feature: "aaa",
             temp: true
           }

    assert index.features["aaa"].icon == "home"
    assert index.features["aaa"].summary == "Feature summary"
    assert index.features["aaa"].wave == "0b"
    assert index.counts == Map.new(index.order, &{&1, if(&1 == "unsorted", do: 4, else: 0)})
    assert index.all["4"].cx == 3 and index.all["4"].pts == 3
  end

  test "producer fields win over older history fields" do
    p = parts([row(4, %{labels: ["complexity:2"], lifecycle: %Lifecycle{state: :open}})])
    p = put_in(p, [:not_queued, :rows], [%{num: 4, sec: "nq", status: "open", ord: 4, title: "Fresher", created: 123, cx: 3, pts: 3}])
    assert {:ok, %{all: %{"4" => t}}} = assemble(p)
    assert t.cx == 3 and t.pts == 3 and t.title == "Fresher" and t.created == 123
  end

  test "projects the lifecycle status and leaves unobserved disposition unknown" do
    active = row(4, %{labels: ["agent:ci-wait"], lifecycle: %Lifecycle{state: :open}})
    incomplete = row(5, %{labels: ["agent:todo"], labels_complete: false, lifecycle: %Lifecycle{state: :open}})
    p = parts([active, incomplete]) |> put_in([:now, :rows], %{"4" => now_row(4), "5" => now_row(5)})

    assert {:ok, %{all: %{"4" => projected, "5" => unknown}}} = assemble(p)
    assert projected.lifecycle_status == "in_progress"
    assert Payload.ticket(projected, "epoch", 1)["lifecycle_status"] == "in_progress"
    refute Map.has_key?(Payload.scrub(projected), "lifecycle_status")
    assert Map.fetch(unknown, :lifecycle_status) == {:ok, nil}
  end

  test "remaining work gives explicit holds precedence and includes ready queue members" do
    open = %Lifecycle{state: :open}

    p =
      parts([
        row(6, %{labels: ["status:open", "agent:parked"], lifecycle: open}),
        row(7, %{labels: ["agent:queued"], lifecycle: open}),
        row(8, %{labels: ["agent:queued"], lifecycle: open}),
        row(9, %{labels: ["status:deferred", "agent:queued"], lifecycle: open}),
        row(10, %{labels: ["agent:todo"], lifecycle: open, blocked_by: [%{owner: "acme", repository: "widgets", number: 6}]})
      ])

    queue = Queue.show([Queue.item(6), Queue.item(7, state: :ready, verdict: :ready), Queue.item(8), Queue.item(9, state: :ready, verdict: :ready)])

    p =
      p
      |> Map.put(:planned, PlannedRows.build(queue, p.history, todo_label: "agent:todo"))
      |> put_in([:open, Access.key(:tickets)], [open(11, ["agent:parked"])])

    assert {:ok, %{all: rows} = index} = assemble(p)
    assert rows["6"].lifecycle_status == "open"
    assert rows["7"].lifecycle_status == "deferred"

    data = index |> Index.base() |> Index.window("Etc/UTC", now())
    # Row 9's `status:deferred` only mirrors its queue marker (#8626), so it counts like row 7.
    expected = %{"excluded" => ["10", "6", "8"], "deferred" => 2}
    assert Payload.snapshot(data, "epoch", 1)["remaining_work"] == expected

    changes = Index.diff(Map.delete(index, :remaining_work), index)
    diff = Payload.diff(Map.put(changes, :now, now()), "epoch", 2, nil)
    assert diff["set"]["remaining_work"] == expected
    assert Payload.validate(diff) == :ok
  end

  test "history failure keeps other sections and unknown totals; incomplete history has no exact counts" do
    p = parts([row(1)]) |> put_in([:now, :rows], %{"2" => now_row(2)})
    bad = %{p | history: {:error, %ProviderHealth{state: :unavailable, failure: :history_corrupt}}}
    assert {:ok, failed} = assemble(bad)
    assert failed.hist == [] and failed.history_meta == %{total: nil, undated: nil} and failed.counts == nil
    assert failed.sources.history.state == "unavailable" and failed.sources.history.reason == "history_corrupt"
    assert failed.all["2"].sec == "now"
    assert {:ok, page} = Index.earlier(failed, now(), "Etc/UTC", 1)
    assert page.history.from == nil and page.history.total == nil
    assert {:ok, stopped} = assemble(%{p | health: %ProviderHealth{failure: :history_not_running}})
    assert stopped.hist == [] and stopped.history_meta.total == nil and stopped.counts == nil
    assert stopped.sources.history.reason == "history_not_running"
    incomplete = %{health() | complete?: false, failure: :backfill_pending}
    assert {:ok, partial} = assemble(%{p | health: incomplete, history: {:ok, %{rows: %{1 => row(1)}, health: incomplete}}})
    assert length(partial.hist) == 1 and partial.counts == nil
    assert partial.sources.history == %{state: "incomplete", reason: "backfill_pending", observed_at: now()}
  end

  test "catch-up preserves the older observation and open-ticket failures preserve every cause" do
    p = %{parts([row(1)]) | catch_up: %{status: :held, at: ~U[2026-10-06 14:20:00Z]}}
    p = put_in(p, [:not_queued], %{rows: [], state: :stale, reasons: [:open_tickets_stale, :queue_stale], observed_at: ~U[2026-10-05 14:20:00Z], truncated?: true})
    assert {:ok, i} = assemble(p)
    assert i.sources.history == %{state: "stale", reason: "catch_up_held", observed_at: now() - 86_400_000}
    assert i.counts["unsorted"] == 1
    assert i.sources.open_tickets == %{state: "stale", reason: "open_tickets_stale,queue_stale", observed_at: now() - 2 * 86_400_000, truncated: true}
    assert {:ok, stopped} = assemble(%{p | catch_up: {:error, :not_running}})
    assert stopped.sources.history.reason == "catch_up_not_running"
    unsupported = put_in(p, [:not_queued], %{rows: [], state: :unsupported, reasons: [:tracker_unsupported], observed_at: nil, truncated?: false})
    assert {:ok, i} = assemble(unsupported)
    assert i.sources.open_tickets.state == "unsupported"
    assert i.sources.open_tickets.reason == "tracker_unsupported"
  end

  test "epic config failure never supplies defaults" do
    assert {:error, :epic_config_unavailable} = assemble(%{parts() | settings: {:error, :down}})
  end

  test "workflow settings still loading is distinct from an invalid or failed config" do
    assert {:error, :settings_loading} = assemble(%{parts() | settings: {:error, :workflow_not_loaded}})
    assert {:error, :epic_config_unavailable} = assemble(%{parts() | settings: {:error, :invalid_config}})
  end

  test "missing and timed out settings stay in the startup loading state" do
    assert {:error, :settings_loading} = assemble(%{read_stale: %{settings: :timeout}})
    assert {:error, :settings_loading} = assemble(%{})
  end

  test "all open tickets appear exactly once including active labels absent from history" do
    p = parts() |> put_in([:open, Access.key(:tickets)], [open(50, ["agent:todo"]), open(51, ["agent:human-review"]), open(52), open(53, ["bug"])])
    p = p |> put_in([:now, :rows], %{"51" => now_row(51)}) |> put_in([:planned, :rows], [plan_row(50), plan_row(52)])
    assert {:ok, index} = assemble(p)
    assert Enum.sort(Map.keys(index.all)) == ~w(50 51 52 53)
    assert Enum.map(~w(50 51 52 53), &index.all[&1].sec) == ~w(plan now plan nq)
    assert index.all["53"].title == "Open 53"
    assert index.all["53"].epic == "bugs"
  end

  test "moves upsert once, removal and arrival share one diff, no-op emits no blocks" do
    assert {:ok, old} = assemble(parts() |> put_in([:planned, :rows], [plan_row(12), plan_row(41)]))
    p = parts() |> put_in([:now, :rows], %{"12" => now_row(12)}) |> put_in([:planned, :rows], [plan_row(640)])
    assert {:ok, new} = assemble(p)
    diff = Index.diff(old, new)
    assert Enum.map(diff.upsert, & &1.id) == ~w(12 640)
    assert diff.remove == ["41"]
    assert diff.set == %{}
    assert Index.diff(new, new) == %{upsert: [], remove: [], set: %{}}
  end
end

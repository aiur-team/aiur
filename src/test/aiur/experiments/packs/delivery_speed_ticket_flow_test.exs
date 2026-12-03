defmodule Aiur.Experiments.Packs.DeliverySpeedTicketFlowTest do
  use ExUnit.Case, async: true
  alias Aiur.Experiments.{Evaluator, Snapshot}

  @repo "owner/repo"
  @start ~U[2026-12-01 00:00:00Z]
  @window %{start: @start, end: DateTime.add(@start, 72, :hour)}

  defp at(hour), do: DateTime.add(@start, hour, :hour)
  defp stamp(hour), do: hour |> at() |> DateTime.to_iso8601()

  defp pull(number, created, merged),
    do: %{"number" => number, "createdAt" => stamp(created), "mergedAt" => stamp(merged), "repository" => %{"nameWithOwner" => @repo}}

  defp linked_pull(number, created, merged, issue),
    do: Map.put(pull(number, created, merged), "closingIssuesReferences", %{"nodes" => [%{"number" => issue, "repository" => %{"nameWithOwner" => @repo}}]})

  defp event(type, hour, attrs), do: Map.merge(%{"__typename" => type, "createdAt" => stamp(hour)}, attrs)
  defp label(type, hour, name), do: event(type, hour, %{"label" => %{"name" => name}})

  defp issue(number, hour, events) do
    %{"number" => number, "createdAt" => stamp(hour), "timelineItems" => %{"nodes" => events, "pageInfo" => %{"hasNextPage" => false}}}
  end

  defp result(metric, issues, pulls \\ []) do
    ref = "delivery-speed/" <> metric
    ctx = %{telemetry_enabled: false, repo: @repo, label_prefixes: ["agent"], github_window: %{"ticket_history" => issues, "pulls" => pulls}}
    Evaluator.observations([ref], @window, ctx)[ref]
  end

  test "creation duration ends at the closing PR after an earlier Refs merge" do
    first = pull(9, 4, 8)
    final = pull(10, 12, 20)
    row = issue(1, 2, [event("CrossReferencedEvent", 4, %{"source" => first}), event("ClosedEvent", 21, %{"closer" => final})])
    later = linked_pull(20, 24, 25, 1)
    assert %{coverage: %{state: :captured}, observations: [observation]} = result("creation_to_final_merge", [row], [later])
    assert %{unit_id: "ticket:1", value: 64_800_000, at: created, finished_at: merged, censored: false} = observation
    assert DateTime.compare(created, at(2)) == :eq
    assert DateTime.compare(merged, at(20)) == :eq
  end

  test "open issues are right-censored even if a Refs PR merged" do
    row = issue(2, 12, [event("CrossReferencedEvent", 13, %{"source" => pull(11, 13, 14)})])
    assert %{observations: [%{censored: true, finished_at: nil, value: 216_000_000} = observed]} = result("creation_to_final_merge", [row])
    completed = %{observed | value: 3_600_000, censored: false}
    rows = Aiur.JSONSafe.normalize([observed, completed, %{completed | value: 10_800_000}])

    assert %{"p50" => 7_200_000.0, "p90" => 10_080_000.0, "max" => 10_800_000, "censored_n" => 1, "censored_max" => 216_000_000} =
             Snapshot.metric_summary("delivery-speed/creation_to_final_merge", rows)
  end

  test "wait hours stay separate when a stale ticket is parked" do
    row = issue(3, 0, [label("LabeledEvent", 0, "agent:todo"), label("LabeledEvent", 56, "agent:parked")])
    assert %{observations: rows} = result("no_progress_hours", [row])
    assert Map.new(rows, &{&1.attrs["progress_class"], &1.value}) == %{"inactive" => 8, "deliberate_wait" => 16}
    assert %{observations: []} = result("hung_tickets", [row])
  end

  test "counts an open work ticket at the 48-hour boundary and recent PR movement clears it" do
    old = issue(4, 10, [label("LabeledEvent", 24, "agent:todo")])
    recent = issue(5, 0, [label("LabeledEvent", 0, "agent:todo"), event("CrossReferencedEvent", 24, %{"source" => pull(12, 24, 25)})])
    assert %{observations: rows} = result("hung_tickets", [recent, old])
    assert Map.new(rows, &{&1.attrs["ticket"], {&1.value, &1.attrs["quiet_hours"]}}) == %{4 => {1, 48}, 5 => {0, 47}}
  end

  test "post-merge timer waits for both close and active label cleanup" do
    final = pull(13, 8, 12)

    row =
      issue(6, 0, [
        label("LabeledEvent", 1, "agent:ci-wait"),
        label("LabeledEvent", 11, "agent:body-fix"),
        event("ClosedEvent", 14, %{"closer" => final}),
        label("UnlabeledEvent", 16, "agent:ci-wait"),
        label("UnlabeledEvent", 18, "agent:body-fix")
      ])

    assert %{observations: [%{value: 6, finished_at: cleaned, censored: false}]} = result("post_merge_open_hours", [row])
    assert DateTime.compare(cleaned, at(18)) == :eq

    linked = linked_pull(13, 8, 12, 6)
    assert %{observations: [%{value: 60, finished_at: nil, censored: true}]} = result("post_merge_open_hours", [issue(6, 0, [])], [linked])
  end

  test "a daemon-only lifecycle event resets an otherwise hung ticket" do
    ref = "delivery-speed/hung_tickets"
    start = ~U[2026-10-09 09:00:00Z]
    window = %{start: start, end: DateTime.add(start, 50, :hour)}

    row = %{
      "number" => 101,
      "createdAt" => "2026-10-09T09:00:00Z",
      "timelineItems" => %{
        "nodes" => [%{"__typename" => "LabeledEvent", "createdAt" => "2026-10-09T09:00:00Z", "label" => %{"name" => "agent:in-progress"}}],
        "pageInfo" => %{"hasNextPage" => false}
      }
    }

    ctx = %{
      repo: @repo,
      label_prefixes: ["agent"],
      github_window: %{"ticket_history" => [row], "pulls" => []},
      telemetry_enabled: true,
      boot_id: "boot-b",
      telemetry_path: Path.expand("../../../fixtures/experiments/telemetry/boot-b.ndjson", __DIR__),
      prior_loader: fn "boot-b" -> {[], false} end
    }

    assert %{observations: [%{value: 0}]} = Evaluator.observations([ref], window, ctx)[ref]

    assert %{observations: [%{value: 1}], coverage: %{state: :partial, reason: :telemetry_incomplete}} =
             Evaluator.observations([ref], window, %{ctx | telemetry_enabled: false})[ref]
  end

  test "incomplete timelines mark coverage partial and cannot become hung tickets" do
    row = issue(7, 0, [label("LabeledEvent", 1, "agent:todo")]) |> put_in(["timelineItems", "pageInfo", "hasNextPage"], true)
    assert %{observations: [], coverage: %{state: :partial, filtered: 1}} = result("hung_tickets", [row])
  end
end

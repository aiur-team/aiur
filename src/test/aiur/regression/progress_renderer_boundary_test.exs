Code.require_file("../../support/progress_renderer_census.exs", __DIR__)

defmodule Aiur.Regression.ProgressRendererBoundaryTest do
  @moduledoc """
  Source census for the RootSummary progress-resolution boundary.

  Progress presentation belongs in `Aiur.BuildOrder.ProgressRenderer`. Build
  Order surfaces may consume its terminal, JSON, or HTML projection, but may
  not reconstruct a two-state completion enum or format raw progress fields.
  The explicit call-site census makes additions deliberate and reviewable.
  """

  use ExUnit.Case, async: true

  alias Aiur.TestSupport.ProgressRendererCensus

  @lib_root Path.expand("../../../lib", __DIR__)

  # These files define or populate the RootSummary progress contract itself
  # rather than presenting it, so they name the resolution fields by necessity.
  # `progress_observer.ex` is a producer: it copies each catalog root's contract
  # fields unchanged into a BuildProgress fact, which validates them itself. It
  # must not go through ProgressRenderer, whose fail-closed display projection
  # would turn a partial or unknown reading into a different fact. The queue
  # CLI and the dashboard queue copy map a queue's progress into the contract
  # shape and then render it through ProgressRenderer. The Build Now-band rows
  # do the same with a Units row's progress reading, and feature statistics
  # with each running member's reading. The ticket progress API does the same
  # with a ticket's TicketActivity or retained reading.
  # The deck adapter copies BuildQueue read-model progress fields unchanged to the wire; it formats nothing.
  # The published `build-order.v1` encoder does the same for the contract document:
  # it copies each member's raw reading and each catalog root's resolved percent
  # into the wire fields and renders no terminal string. The encoder is split by
  # document shape, so every module that touches a progress field is named here.
  @contract_boundary_files [
    "aiur/build_queue_cli.ex",
    "aiur/build_queue/read_model.ex",
    "aiur/build_queue/sources/build_order.ex",
    "aiur/build_order/catalog_store.ex",
    "aiur/build_order/feature_stats.ex",
    "aiur/build_order/github_graph/normalizer.ex",
    "aiur/build_order/progress_observer.ex",
    "aiur/build_order/progress_renderer.ex",
    "aiur/build_order/published/catalog.ex",
    "aiur/build_order/published/document.ex",
    "aiur/build_order/published/selected_root.ex",
    "aiur/build_order/root_summary.ex",
    "aiur_web/api/usage_progress.ex",
    "aiur_web/build_order/planning_source.ex",
    "aiur_web/build/now_rows.ex",
    "aiur_web/build/queue_order.ex",
    "aiur_web/components/operator_control_center/build_order_grid_model.ex",
    "aiur_web/streamdeck/deck/build_order.ex"
  ]

  @renderer_calls %{
    "aiur/build_queue_cli.ex" => ["ProgressRenderer.terminal("],
    "aiur/build_queue/sources/build_order.ex" => ["ProgressRenderer.json("],
    "aiur/build_order/feature_stats.ex" => ["ProgressRenderer.json("],
    "aiur/voice_conversation/briefing_source.ex" => ["ProgressRenderer.terminal("],
    "aiur_web/api/usage_progress.ex" => ["ProgressRenderer.json("],
    "aiur_web/build/now_rows.ex" => ["ProgressRenderer.json("],
    "aiur_web/build/queue_order.ex" => ["ProgressRenderer.json("],
    "aiur/build_orders_cli.ex" => [
      "ProgressRenderer.terminal(",
      "ProgressRenderer.terminal(",
      "ProgressRenderer.terminal(",
      "ProgressRenderer.terminal(",
      "ProgressRenderer.json(",
      "ProgressRenderer.json(",
      "ProgressRenderer.json("
    ]
  }

  # These files own separate live-execution progress domains — including the
  # Stream Deck key-face surface, whose contract module and live view render a
  # key's progress bar rather than a Build Order RootSummary. The exact file
  # census keeps the exemption visible without blessing new files or paths.
  # The Units surfaces are one such domain: `units_presentation.ex` holds the
  # progress label lifted out of the already-exempt `units_table.ex`, and
  # `units_cli.ex` reprints that same label for the terminal.
  # Ticket-activity retention is another: `ticket_activity.ex` and
  # `progress_retention.ex` store, serialize, and reload the raw progress
  # reading that the already-exempt `ticket_activity/projection.ex` holds in
  # memory. They persist the reading; they never present it.
  # Outbound events likewise serialize an agent's execution-progress sample;
  # that fact is not Build Order completion and must not create an event-bus
  # dependency on the higher-level Build Orders renderer.
  @raw_progress_exempt_files [
    "aiur/agent_list/activation.ex",
    "aiur/agent_list/activity_intake.ex",
    "aiur/build_order/member.ex",
    "aiur/build_order/ticket_history_provider.ex",
    "aiur/build_order/ticket_history_store.ex",
    "aiur/current_run_projections/finalizer.ex",
    "aiur/current_run_projections/source_adapter.ex",
    "aiur/current_run_summary/facts.ex",
    "aiur/current_run_summary/progress.ex",
    "aiur/current_run_summary/projection.ex",
    "aiur/current_run_summary/status.ex",
    "aiur/events/outbound/event.ex",
    "aiur/orchestrator/status_report/progress.ex",
    "aiur/progress_retention.ex",
    "aiur/progress_retention/checkpoint.ex",
    "aiur/project/status_rows.ex",
    "aiur/ticket_activity.ex",
    "aiur/project/status_rows.ex",
    "aiur/ticket_activity/projection.ex",
    "aiur/ticket_activity/projection/publication.ex",
    "aiur/ticket_activity/projection/snapshot.ex",
    "aiur/units_cli.ex",
    "aiur_web/build_order/ticket_context_presenter.ex",
    "aiur_web/build_order/ticket_context_presenter/normalize.ex",
    "aiur_web/build_order_presenter.ex",
    "aiur_web/build_order_presenter/activity.ex",
    "aiur_web/components/operator_control_center/run_summary.ex",
    "aiur_web/components/operator_control_center/ticket_context.ex",
    "aiur_web/live/streamdeck_live/components.ex",
    "aiur_web/operator_control_center/run_summary_presenter.ex",
    "aiur_web/operator_control_center/units_presentation.ex",
    "aiur_web/presenter/entries.ex"
  ]

  # Walk and read lib/ once per module. `File.read!/1` queues every read on the
  # VM-wide file server, which other async source-scanning tests saturate in CI;
  # `:prim_file` reads in the calling process instead.
  setup_all do
    sources =
      Path.join(@lib_root, "**/*.ex")
      |> Path.wildcard()
      |> Enum.sort()
      |> Enum.map(fn path ->
        {:ok, source} = :prim_file.read_file(path)
        {Path.relative_to(path, @lib_root), source}
      end)

    %{sources: sources}
  end

  test "Build Order presentation surfaces do not bypass the shared renderer", %{sources: sources} do
    offenders = raw_resolution_offenders(sources) ++ Enum.flat_map(sources, &raw_progress_offenders/1)

    assert offenders == [], """
    Build Order progress presentation bypasses ProgressRenderer:

    #{Enum.join(offenders, "\n")}

    Pass the contract-shaped value to ProgressRenderer.terminal/1,
    ProgressRenderer.json/1, or ProgressRenderer.html/1. Do not add another
    completion_state/completion_known enum or format a raw percentage.
    """
  end

  test "raw access detector rejects parser-visible bypass forms in any presentation path" do
    source = """
    defmodule FutureAnalytics do
      def dot(entry), do: entry.progress
      def bracket(entry), do: entry[:progress]
      def get(entry), do: Map.get(entry, :progress)
      def fetch(entry), do: Map.fetch(entry, :progress)
      def fetch!(entry), do: Map.fetch!(entry, :progress)
      def nested(entry), do: get_in(entry, [:progress])
      def map_pattern(%{progress: progress}), do: progress
      def struct_pattern(%RootSummary{progress: progress}), do: progress
    end
    """

    offenders = ProgressRendererCensus.offenders("aiur_web/live/future_analytics_live.ex", source)

    assert length(offenders) >= 8
    assert Enum.any?(offenders, &String.contains?(&1, "%{progress: progress}"))
    assert Enum.any?(offenders, &String.contains?(&1, "%RootSummary{progress: progress}"))
  end

  test "census ignores an event-topic string literal that is not a progress field access" do
    relay = ~S"""
    defmodule Relay do
      defp dispatch("agent.progress.status", event, %{kind: :briefing} = state), do: {event, state}
    end
    """

    assert ProgressRendererCensus.offenders("aiur/relay.ex", relay) == []

    access = ~S"""
    defmodule Card do
      def face(entry), do: "#{entry.progress.value}"
    end
    """

    assert Enum.any?(ProgressRendererCensus.offenders("aiur/card.ex", access), &String.ends_with?(&1, "entry.progress"))
  end

  test "renderer call sites match the reviewed census", %{sources: sources} do
    actual =
      sources
      |> Map.new(fn {relative, source} ->
        calls =
          ["ProgressRenderer.terminal(", "ProgressRenderer.json(", "ProgressRenderer.html("]
          |> Enum.flat_map(fn call -> List.duplicate(call, count_occurrences(source, call)) end)

        {relative, calls}
      end)
      |> Map.reject(fn {_file, calls} -> calls == [] end)

    assert actual == @renderer_calls, """
    ProgressRenderer call-site census changed.

    Expected: #{inspect(@renderer_calls, pretty: true)}
    Actual:   #{inspect(actual, pretty: true)}

    New progress surfaces must use the matching shared renderer. If this is a
    legitimate new surface, add its exact call to @renderer_calls so review
    sees the boundary expansion.
    """
  end

  defp raw_resolution_offenders(sources) do
    sources
    |> Enum.reject(fn {relative, _source} -> relative in @contract_boundary_files end)
    |> Enum.flat_map(fn {relative, source} ->
      source
      |> String.split("\n")
      |> Enum.with_index(1)
      |> Enum.flat_map(&raw_resolution_offender(&1, relative))
    end)
  end

  defp raw_resolution_offender({line, number}, relative) do
    if String.contains?(line, ["progress_resolution", "progress_resolved_count"]),
      do: ["#{relative}:#{number}: #{String.trim(line)}"],
      else: []
  end

  defp raw_progress_offenders({relative, source}) do
    cond do
      relative in @contract_boundary_files or relative in @raw_progress_exempt_files -> []
      String.contains?(source, ["progress", "completion_state", "completion_known"]) -> ProgressRendererCensus.offenders(relative, source)
      true -> []
    end
  end

  defp count_occurrences(source, needle), do: source |> :binary.matches(needle) |> length()
end

defmodule Aiur.BuildOrdersCLI do
  @moduledoc """
  Terminal read of the Build Order projection: packs, members, completion, edges.

  Completion is never formatted here. Every human string comes from
  `Aiur.BuildOrder.ProgressRenderer.terminal/1` and every JSON object from
  `ProgressRenderer.json/1`, so this command and the page cannot describe the
  same pack differently. These call sites are enumerated in
  `Aiur.Regression.ProgressRendererBoundaryTest`; adding one is a reviewed
  change.
  """

  alias Aiur.BuildOrder.{Catalog, ProgressRenderer, ProviderHealth, RootSummary}
  alias Aiur.BuildOrder.GraphProjection
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.BuildOrder.Published
  alias Aiur.{JSONSafe, TrackerIdentity}
  alias AiurWeb.BuildOrder.{DataSource, Runtime}
  alias AiurWeb.BuildOrderPresenter
  alias AiurWeb.OperatorControlCenter.BuildOrderGridModel

  @contract_name "build-order.v1"

  @spec run(keyword()) :: 0 | 1
  def run(opts \\ []) do
    error_fun = Keyword.get(opts, :error_fun, &default_error/1)

    case build(Keyword.delete(opts, :error_fun)) do
      {:ok, envelope} ->
        if Keyword.get(opts, :json, false) or Keyword.has_key?(opts, :contract),
          do: IO.puts(Jason.encode!(envelope)),
          else: print_human(envelope)

        0

      {:error, reason} ->
        error_fun.("aiur: build-orders #{reason}")
        1
    end
  end

  defp default_error(message), do: IO.puts(:stderr, message)

  @doc false
  @spec build(keyword()) :: {:ok, map()} | {:error, String.t()}
  def build(opts \\ [])

  def build(opts) when is_list(opts) do
    case Keyword.get(opts, :contract) do
      nil ->
        envelope_build(opts)

      @contract_name ->
        case published(opts) do
          {:ok, document} -> {:ok, JSONSafe.normalize(document)}
          {:error, reason} -> {:error, reason}
        end

      _other ->
        {:error, "expected --contract #{@contract_name}"}
    end
  end

  def build(_opts), do: {:error, "expects command options"}

  @doc """
  The published `build-order.v1` document for the catalog or one selected root.

  The same projection the dashboard reads is encoded once, so the endpoint and
  `aiur build-orders --json --contract build-order.v1` cannot disagree.
  """
  @spec published(keyword()) :: {:ok, map()} | {:error, String.t()}
  def published(opts \\ [])

  def published(opts) when is_list(opts) do
    source = Keyword.get(opts, :source, Application.get_env(:aiur, :build_order_data_source, DataSource))
    captured_at = Keyword.get(opts, :now, DateTime.utc_now())

    with {:ok, request} <- request(opts),
         %Snapshot{} = catalog_snapshot <- Runtime.safe_source_call(source, :catalog, [], nil) do
      case request do
        request when map_size(request) == 0 ->
          {:ok, Published.encode(catalog_snapshot, now: captured_at)}

        %{root: root} ->
          published_selected(source, catalog_snapshot.data, root, captured_at, Keyword.get(opts, :cached_only, false))
      end
    else
      {:error, reason} when is_binary(reason) -> {:error, reason}
      _other -> {:error, "could not read the Build Order projection"}
    end
  end

  def published(_opts), do: {:error, "could not read the Build Order projection"}

  # The projection source reports a typed atom when a read fails, while the
  # published contract promises a message. Translate at the projection seam so
  # `published/1`'s contract stays honest and neither the CLI's error line nor
  # the endpoint's envelope ever sees a bare atom.
  defp published_error(:unavailable), do: "could not read the Build Order projection"
  defp published_error(reason) when is_binary(reason), do: reason
  defp published_error(_reason), do: "could not read the Build Order projection"

  defp published_selected(source, %Catalog{} = catalog, root, captured_at, cached_only?) do
    selection = if cached_only?, do: :selected, else: :demand

    with {:ok, identity} <- root_identity(catalog, root),
         {:ok, %Snapshot{} = demanded} <- Runtime.safe_source_call(source, selection, [identity], {:error, :unavailable}) do
      planning = if cached_only?, do: demanded, else: refresh_due(source, identity, demanded, captured_at)
      {:ok, Published.encode(planning, now: captured_at)}
    else
      {:error, reason} -> {:error, published_error(reason)}
    end
  end

  defp published_selected(_source, _data, root, _captured_at, _cached_only?),
    do: {:error, "could not find Build Order #{inspect(root)}"}

  defp envelope_build(opts) do
    source = Keyword.get(opts, :source, Application.get_env(:aiur, :build_order_data_source, DataSource))
    captured_at = Keyword.get(opts, :now, DateTime.utc_now())

    with {:ok, request} <- request(opts),
         %Snapshot{} = catalog_snapshot <- Runtime.safe_source_call(source, :catalog, [], nil),
         {:ok, envelope} <- envelope(request, catalog_snapshot, source, captured_at) do
      {:ok, envelope |> plain() |> JSONSafe.normalize()}
    else
      {:error, reason} -> {:error, reason}
      _other -> {:error, "could not read the Build Order catalog"}
    end
  end

  defp request(opts) do
    case Keyword.get(opts, :root) do
      nil -> {:ok, %{}}
      root when is_binary(root) and root != "" -> {:ok, %{root: root}}
      _root -> {:error, "accepts one non-empty Build Order root"}
    end
  end

  defp envelope(request, %Snapshot{} = snapshot, _source, captured_at) when map_size(request) == 0 do
    {:ok,
     %{
       schema_version: 2,
       page: "build-orders",
       snapshot: %{captured_at: captured_at},
       request: %{},
       sources: Map.merge(%{planning_catalog: planning_source(snapshot, captured_at)}, planning_runtime_sources(snapshot, captured_at)),
       data: %{catalog: snapshot.data},
       auxiliary: %{}
     }}
  end

  defp envelope(%{root: root}, %Snapshot{data: %Catalog{} = catalog}, source, captured_at) do
    with {:ok, identity} <- root_identity(catalog, root),
         {:ok, %Snapshot{} = demanded} <- Runtime.safe_source_call(source, :demand, [identity], {:error, :unavailable}),
         sources when is_map(sources) <- Runtime.safe_source_call(source, :load_runtime_sources, [], %{}) do
      planning = refresh_due(source, identity, demanded, captured_at)

      model = BuildOrderPresenter.present(planning, Map.get(sources, :execution), Map.get(sources, :activity))
      grid = BuildOrderGridModel.build(model, nil)

      {:ok,
       %{
         schema_version: 2,
         page: "build-orders",
         snapshot: %{captured_at: captured_at},
         request: %{root: root},
         sources:
           Map.merge(
             %{
               planning_graph: graph_source(planning, captured_at),
               execution: runtime_source(model.execution_health),
               activity: runtime_source(model.activity_health)
             },
             planning_runtime_sources(planning, captured_at)
           ),
         data: %{
           root: model.root,
           graph: graph(model, grid, planning),
           runtime: %{execution: model.execution_health, activity: model.activity_health}
         },
         auxiliary: %{}
       }}
    else
      {:error, reason} -> {:error, reason}
      _other -> {:error, "could not read Build Order #{inspect(root)}"}
    end
  end

  defp envelope(_request, _snapshot, _source, _captured_at), do: {:error, "could not read the Build Order catalog"}

  # Demand alone never fetches. An explicit CLI read recovers a missing or stale
  # graph, including roots with no live dashboard watcher. Keep provider backoff
  # and in-flight coalescing; the retained snapshot is returned without waiting
  # for the network, and its observation time remains truthful while refreshing.
  defp refresh_due(source, identity, %Snapshot{health: health} = demanded, now) do
    needs_read? = is_nil(demanded.data) or health.state == :stale

    if needs_read? and not health.refreshing? and GraphProjection.read_due?(demanded, now),
      do: refresh_held(source, identity, demanded),
      else: demanded
  end

  defp refresh_held(source, identity, demanded) do
    _ = Runtime.safe_source_call(source, :refresh, [identity], :ok)

    case Runtime.safe_source_call(source, :selected, [identity], {:error, :unavailable}) do
      {:ok, %Snapshot{} = selected} -> selected
      _failure -> demanded
    end
  end

  # A graph that was never read and has no recorded failure is loading, not
  # unavailable: the same rule the page's route state applies before it shows its
  # shimmer. A recorded failure is the only honest "unavailable".
  defp loading?(%Snapshot{data: nil, health: %ProviderHealth{state: :unavailable, failure: nil}}), do: true
  defp loading?(_snapshot), do: false

  defp root_identity(%Catalog{entries: entries}, root) do
    case Enum.filter(entries, &(match?(%{identity: %TrackerIdentity{identifier: ^root}}, &1) and TrackerIdentity.joinable?(&1.identity))) do
      [%{identity: identity}] -> {:ok, identity}
      [] -> {:error, "could not find Build Order #{inspect(root)}"}
      _duplicates -> {:error, "cannot select ambiguous Build Order #{inspect(root)}"}
    end
  end

  defp graph(model, grid, planning) do
    %{
      status: graph_status(model, planning),
      summary: model.summary,
      completion: ProgressRenderer.json(grid.overall_completion),
      # `ProgressRenderer.json/1` is the shared contract and carries no
      # denominator. Publishing the member count beside it — never inside it —
      # keeps the completion object byte-identical to every other surface while
      # letting a reader say what a partial percentage is a percentage *of*.
      member_count: grid.overall_completion.member_count,
      lanes: grid.columns,
      waves: grid.waves,
      members: members(model, grid),
      edges: edges(grid),
      diagnostics: graph_diagnostics(model, planning)
    }
  end

  defp graph_status(model, planning), do: if(loading?(planning), do: :loading, else: model.status)

  # The presenter's `provider_unavailable` diagnostic describes a fetch that
  # failed; a first read still in flight has not failed, so it does not carry it.
  defp graph_diagnostics(model, planning) do
    if loading?(planning),
      do: Enum.reject(model.diagnostics, &match?(%{code: :provider_unavailable}, &1)),
      else: model.diagnostics
  end

  defp members(model, grid) do
    nodes = Map.new(model.nodes, &{&1.key, &1})
    incoming = Enum.group_by(grid.edges, & &1.target)

    Enum.map(grid.cards, fn card ->
      node = Map.get(nodes, card.key)

      %{
        id: card.id,
        title: card.title,
        lane: card.lane,
        phase: card.phase,
        complexity: card.complexity,
        state: node && node.plan.lifecycle.state,
        display_state: card.status_word,
        lifecycle: node && node.plan.lifecycle,
        completion: ProgressRenderer.json(card.completion),
        blocked_by: incoming |> Map.get(card.id, []) |> Enum.map(&%{from: &1.source, state: &1.state})
      }
    end)
  end

  defp edges(grid) do
    Enum.map(grid.edges, fn edge ->
      %{from: edge.source, to: edge.target, direction: :blocker_to_blocked, state: edge.state}
    end)
  end

  defp graph_source(%Snapshot{} = snapshot, captured_at) do
    if loading?(snapshot),
      do: %{state: :loading, observed_at: nil, age_ms: nil, freshness: :unknown, partial: true, reasons: []},
      else: planning_source(snapshot, captured_at)
  end

  defp planning_source(%Snapshot{data: data, health: health}, captured_at) do
    source(health, captured_at, empty?: empty?(data), diagnostics: diagnostics(data))
  end

  defp planning_source(_snapshot, _captured_at), do: unavailable_source(:planning_unavailable)

  defp planning_runtime_sources(%Snapshot{} = snapshot, captured_at) do
    [membership: snapshot.membership_health, ticket_status: snapshot.status_health]
    |> Enum.reduce(%{}, fn
      {name, %ProviderHealth{} = health}, sources -> Map.put(sources, name, source(health, captured_at, []))
      {_name, _health}, sources -> sources
    end)
  end

  defp runtime_source(:available), do: unknown_source(:available)
  defp runtime_source(_health), do: unavailable_source(:runtime_unavailable)

  defp source(%ProviderHealth{} = health, captured_at, opts) do
    state =
      cond do
        health.state == :healthy and Keyword.get(opts, :empty?, false) -> :empty
        health.state == :healthy -> :available
        health.state == :stale -> :stale
        health.state == :structurally_invalid -> :invalid
        true -> :unavailable
      end

    %{
      state: state,
      observed_at: health.observed_at,
      age_ms: age_ms(health.observed_at, captured_at),
      freshness: freshness(health.state),
      partial: not health.complete?,
      reasons: Enum.reject([health.failure | Keyword.get(opts, :diagnostics, [])], &is_nil/1)
    }
  end

  defp source(_health, _captured_at, _opts), do: unavailable_source(:planning_unavailable)

  defp unknown_source(state), do: %{state: state, observed_at: nil, age_ms: nil, freshness: :unknown, partial: false, reasons: []}
  defp unavailable_source(reason), do: %{state: :unavailable, observed_at: nil, age_ms: nil, freshness: :unknown, partial: true, reasons: [reason]}

  defp freshness(:healthy), do: :current
  defp freshness(:stale), do: :stale
  defp freshness(_state), do: :unknown

  defp age_ms(%DateTime{} = observed_at, %DateTime{} = captured_at), do: max(DateTime.diff(captured_at, observed_at, :millisecond), 0)
  defp age_ms(_observed_at, _captured_at), do: nil

  defp empty?(%Catalog{entries: []}), do: true
  defp empty?(%{members: []}), do: true
  defp empty?(_data), do: false

  defp diagnostics(%{diagnostics: diagnostics}) when is_list(diagnostics), do: Enum.map(diagnostics, &Map.get(&1, :code))
  defp diagnostics(_data), do: []

  defp print_human(envelope) do
    IO.puts("Build Orders captured #{get_in(envelope, ["snapshot", "captured_at"])}")

    envelope["sources"]
    |> Enum.sort_by(&elem(&1, 0))
    |> Enum.each(fn {name, source} ->
      IO.puts("#{name}: #{source["state"]}; freshness #{source["freshness"]}; age #{source["age_ms"] || "unknown"}ms")
    end)

    if Map.has_key?(envelope["data"], "catalog"), do: print_catalog(envelope["data"]["catalog"]), else: print_selected(envelope)
  end

  defp print_catalog(%{"entries" => []}), do: IO.puts("No Build Orders for this repository.")

  defp print_catalog(%{"entries" => entries}) do
    if IO.ANSI.enabled?() do
      IO.puts("ROOT  TITLE  COMPLETION  MEMBERS  EPICS  WAVES")

      Enum.each(entries, fn entry ->
        IO.puts(
          "#{get_in(entry, ["identity", "identifier"]) || "unknown"}  #{entry["title"]}  #{ProgressRenderer.terminal(entry)}  #{entry["member_count"] || "unresolved"}  #{entry["epic_count"] || "unresolved"}  #{entry["phase_count"] || "unresolved"}"
        )
      end)
    else
      Enum.each(entries, fn entry ->
        IO.puts("#{get_in(entry, ["identity", "identifier"]) || "unknown"}: #{entry["title"]} (completion #{ProgressRenderer.terminal(entry)}, members #{entry["member_count"] || "unresolved"})")
      end)
    end
  end

  defp print_catalog(_catalog), do: IO.puts("Build Order catalog unavailable.")

  defp print_selected(envelope) do
    root = get_in(envelope, ["data", "root", "title"]) || "Build Order"
    # Last-known ages are measured from the capture time the envelope already
    # carries, so human and JSON output describe the same instant.
    now = captured_at(envelope)
    IO.puts("#{root} (completion #{ProgressRenderer.terminal(root_completion(envelope), now: now)})")

    Enum.each(get_in(envelope, ["data", "graph", "members"]) || [], fn member ->
      blockers =
        member["blocked_by"]
        |> Enum.map(&"#{&1["from"]} (#{&1["state"]})")
        |> case do
          [] -> "none"
          values -> Enum.join(values, ", ")
        end

      IO.puts("#{member["id"]}: #{member["title"]}")
      IO.puts("  Lane: #{member["lane"]}; Phase: #{member["phase"]}; Complexity: #{member["complexity"] || "unresolved"}; State: #{member["state"]}; Display state: #{member["display_state"]}")
      IO.puts("  Completion: #{ProgressRenderer.terminal(member["completion"], now: now)}; blocked by #{blockers}")
    end)
  end

  defp captured_at(envelope) do
    case get_in(envelope, ["snapshot", "captured_at"]) do
      %DateTime{} = value ->
        value

      value when is_binary(value) ->
        case DateTime.from_iso8601(value) do
          {:ok, parsed, _offset} -> parsed
          _error -> nil
        end

      _value ->
        nil
    end
  end

  # Reassembles the renderer's own input contract — the shared completion object
  # plus the denominator published beside it — rather than formatting any field.
  defp root_completion(envelope) do
    case get_in(envelope, ["data", "graph", "completion"]) do
      completion when is_map(completion) -> Map.put(completion, "member_count", get_in(envelope, ["data", "graph", "member_count"]))
      other -> other
    end
  end

  defp plain(%DateTime{} = value), do: value

  defp plain(%RootSummary{} = value) do
    completion = value |> ProgressRenderer.json() |> Map.new(fn {key, item} -> {String.to_existing_atom(key), item} end)

    value
    |> Map.from_struct()
    |> Map.merge(completion)
    |> plain()
  end

  # The CLI reports the same unresolved counts the dashboard does, so it gets
  # the same cause. Withholding it left `aiur build-orders --json` showing null
  # epic and wave counts with no way to tell a real gap from a failed read —
  # the very ambiguity this work exists to remove (#2250). Both keys are
  # additive to schema version 2, so existing consumers are unaffected.
  defp plain(%Catalog{} = value) do
    value |> Map.from_struct() |> plain()
  end

  defp plain(%{__struct__: _} = value), do: value |> Map.from_struct() |> plain()
  defp plain(value) when is_map(value), do: Map.new(value, fn {key, item} -> {key, plain(item)} end)
  defp plain(value) when is_list(value), do: Enum.map(value, &plain/1)
  defp plain(value), do: value
end

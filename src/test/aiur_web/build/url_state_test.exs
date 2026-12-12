defmodule AiurWeb.Build.URLStateTest do
  use ExUnit.Case, async: true
  use ExUnitProperties
  alias AiurWeb.Build.URLState

  test "parse keeps every valid design key in canonical order" do
    q =
      "view=gantt&list=lanes&fsort=left&trees=1&live=min&span=7&feature=f-docs&features=khala,pag&fmode=compact&lane=bugs,docs&model=claude&tstate=in+progress&astate=error,retries,command&stage=implementation,mock_review&ticket=2748"

    assert URLState.parse(URI.decode_query(q)) == %{
             view: "gantt",
             list: "lanes",
             fsort: "left",
             span: 7,
             feature: "f-docs",
             features: ["khala", "pag"],
             fmode: "compact",
             lane: ["bugs", "docs"],
             model: ["claude"],
             tstate: ["in progress"],
             astate: ["error", "retries", "command"],
             stage: ["implementation", "mock_review"],
             live_min: true,
             trees: true,
             ticket: "2748"
           }

    assert canonical(q) == q
    assert canonical("span=7&view=gantt") == "view=gantt&span=7"
    assert canonical("") == ""
  end

  test "stage filters keep workflow stage slugs and drop anything else (#8852)" do
    assert URLState.parse(%{"stage" => "verification,unknown,Bad,<x>,9x"}).stage == ["verification", "unknown"]
  end

  test "agent-state filters accept runtime reason labels" do
    assert URLState.parse(%{"astate" => "ci-red,paused-usage-limit,unknown"}).astate == ["ci-red", "paused-usage-limit"]
  end

  test "span accepts only complete supported integers" do
    assert canonical("span=07") == "span=7"
    for value <- ["7.0", "4", "-1", " 7", "0x7"], do: assert(URLState.parse(%{"span" => value}).span == 1)
  end

  test "invalid and non-string values are dropped" do
    assert canonical("view=Gantt&span=4&fmode=compact&astate=bogus,active,active&model=none&ticket=AIUR-12&zoom=2&models=7&example=dense") == "astate=active"

    for key <- ~w(view list span feature features fmode lane epic model tstate astate live trees ticket), value <- [nil, [], %{}, 1] do
      assert URLState.parse(%{key => value}) == URLState.defaults()
    end

    assert canonical("feature=%3Cscript%3E&epic=%zz") == ""
    assert canonical("feature=" <> String.duplicate("x", 65)) == ""
    assert canonical("feature=" <> String.duplicate("x", 64)) == "feature=" <> String.duplicate("x", 64)
  end

  test "list selection accepts known values and defaults unknown values to priority" do
    assert URLState.parse(%{"list" => "bogus"}).list == "priority"
    assert canonical("view=list&list=features") == "list=features"
    assert canonical("list=tickets") == "list=tickets"
    for value <- ~w(tickets features lanes priority), do: assert(URLState.parse(%{"list" => value}).list == value)
  end

  test "pre-rename epic bookmarks load as lanes and the canonical query rewrites the address bar" do
    params = URI.decode_query("view=list&list=epics&epic=ui")
    state = URLState.parse(params)

    assert state.list == "lanes"
    assert state.lane == ["ui"]
    assert URLState.to_query(state) == "list=lanes&lane=ui"

    both = URLState.parse(URI.decode_query("lane=docs&epic=ui"))
    assert both.lane == ["docs", "ui"]
  end

  test "bare /build opens the Priority feature list; the timeline and Gantt stay explicit" do
    assert %{view: "list", list: "priority"} = URLState.parse(%{})
    assert canonical("view=list&list=priority") == ""
    assert canonical("view=graph") == "view=graph"
    assert canonical("view=gantt&list=tickets") == "view=gantt&list=tickets"
  end

  test "view selection accepts the package-rendered build order and Kanban and defaults unknown values to the list" do
    assert URLState.parse(%{"view" => "bogus"}).view == "list"
    for value <- ~w(kanban graph gantt list build-order), do: assert(URLState.parse(%{"view" => value}).view == value)
    # Kanban is opt-in: the Priority list default stays out of the URL and Kanban is named.
    assert canonical("view=kanban") == "view=kanban"
    assert canonical("view=build-order&feature=bo-42") == "view=build-order&feature=bo-42"
  end

  test "models accept unknown shape-valid keys" do
    assert canonical("model=zz-new,claude,openrouter,muse") == "model=zz-new,claude,openrouter,muse"
    for value <- ["Claude", "-x", String.duplicate("x", 33), "none"], do: assert(URLState.parse(%{"model" => value}).model == [])
    assert canonical("tstate=not+planned") == "tstate=not+planned"
  end

  test "lists preserve order, deduplicate, drop empties and cap at 32" do
    assert canonical("astate=parked,,paused,parked") == "astate=parked,paused"
    assert canonical("astate=paused,parked") == "astate=paused,parked"
    assert canonical("tstate=in+progress,queued") == "tstate=in+progress,queued"
    values = Enum.map(1..40, &"lane-#{&1}")
    assert URLState.parse(%{"lane" => Enum.join(values, ",")}).lane == Enum.take(values, 32)
    assert URLState.parse(%{"epic" => Enum.join(values, ",")}).lane == Enum.take(values, 32)
  end

  test "ticket keeps unknown positive ids and canonicalizes leading zeros" do
    assert canonical("ticket=007") == "ticket=7"
    assert canonical("ticket=99999") == "ticket=99999"
    for value <- ["0", "-3", "+7", "12a", "#12", "12345678901"], do: assert(URLState.parse(%{"ticket" => value}).ticket == nil)
  end

  test "legacy presets keep now-band order and use one group for mixed conditions" do
    cases = [
      {"v=1", ""},
      {"scope=all", ""},
      {"scope=none", ""},
      {"v=1&scope=unfinished", "tstate=in+progress,queued,held,blocked"},
      {"conditions=active", "astate=active"},
      {"conditions=alert", "astate=error,retries,command,native_question"},
      {"conditions=paused", "astate=paused,parked"},
      {"conditions=stuck,alert", "astate=error,retries,command,native_question"},
      {"conditions=active,paused", "astate=active,paused,parked"},
      {"conditions=active,queued", "tstate=in+progress,queued,held,blocked"},
      {"scope=all&conditions=finished&sort=units:age:desc", "tstate=merged,failed"},
      {"conditions=active,finished,queued", "tstate=merged,failed,in+progress,queued,held,blocked"},
      {"v=999&conditions=alert", ""}
    ]

    for {query, expected} <- cases do
      params = URI.decode_query(query)
      assert URLState.legacy?(params)
      assert params |> URLState.legacy_preset() |> URLState.parse() |> URLState.to_query() == expected
    end

    refute URLState.legacy?(%{"sort" => "fleet:age:desc"})
  end

  property "canonical state and query are fixed points" do
    check all(
            params <-
              map(
                list_of(
                  tuple(
                    {member_of(~w(view span feature fmode lane epic model tstate astate live trees ticket unknown)),
                     one_of([string(:printable), member_of(["gantt", "compact", "07", "active,active", "min", "1", "f-docs"])])}
                  )
                ),
                &Map.new/1
              ),
            max_runs: 200
          ) do
      state = URLState.parse(params)
      query = URLState.to_query(state)
      assert URLState.parse(URI.decode_query(query)) == state
      assert canonical(query) == query
    end
  end

  property "200 generated valid states round trip every field" do
    check all(
            view <- member_of(["kanban", "graph", "gantt", "list", "build-order"]),
            list <- member_of(["tickets", "features", "lanes"]),
            fsort <- member_of(["goal", "pct", "left"]),
            span <- member_of([1, 2, 3, 5, 7, 10, 14, 21, 30]),
            feature <- member_of([nil, "f-docs", "Outside-window._1"]),
            features <- ordered_subset(["khala", "pag", "mp-e2"]),
            compact <- boolean(),
            trees <- boolean(),
            live_min <- boolean(),
            lanes <- ordered_subset(["bugs", "docs", "lane-3"]),
            models <- ordered_subset(["claude", "zz-new", "muse"]),
            tstates <- ordered_subset(["merged", "in progress", "not planned", "queued"]),
            astates <- ordered_subset(~w(active error retries command paused parked none)),
            stages <- ordered_subset(~w(mock prototype_review unknown)),
            ticket <- member_of([nil, "7", "99999"]),
            max_runs: 200
          ) do
      state = %{
        view: view,
        list: list,
        fsort: fsort,
        span: span,
        feature: feature,
        features: features,
        fmode: if(feature && compact, do: "compact", else: "focus"),
        trees: trees,
        live_min: live_min,
        lane: lanes,
        model: models,
        tstate: tstates,
        astate: astates,
        stage: stages,
        ticket: ticket
      }

      assert URLState.parse(URI.decode_query(URLState.to_query(state))) == state
    end
  end

  test "golden parity with the unmodified design and declared differences" do
    fixture = File.read!(Path.expand("../../fixtures/build_home/url_cases.json", __DIR__)) |> Jason.decode!()

    for row <- fixture["cases"] do
      params = URI.decode_query(row["query"])
      params = if URLState.legacy?(params), do: Map.merge(URLState.legacy_preset(params), Map.drop(params, ~w(v scope conditions))), else: params
      assert params |> URLState.parse() |> URLState.to_query() == row["canonical"]
      assert canonical(row["canonical"]) == row["canonical"]
      if row["differs"], do: assert(row["differs"] != ""), else: assert(row["canonical"] == row["design_output"])
    end
  end

  defp ordered_subset(values), do: map(list_of(member_of(values), max_length: 10), &Enum.uniq/1)

  defp canonical(query), do: query |> URI.decode_query() |> URLState.parse() |> URLState.to_query()
end

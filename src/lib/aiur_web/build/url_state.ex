defmodule AiurWeb.Build.URLState do
  @moduledoc """
  Validated, canonical build-home URL state shared by navigation and hook events.

  The address bar names technical columns `lane` and the lane list `list=lanes`.
  The pre-rename `epic=` and `list=epics` parameters still load, and each logs one
  deprecation notice naming the new form; the canonical query the LiveView pushes
  back uses the new names, so the address bar is rewritten on load.
  """
  require Logger
  alias AiurWeb.OperatorControlCenter.UnitsURL

  @views ~w(kanban graph gantt list build-order)
  @spans [1, 2, 3, 5, 7, 10, 14, 21, 30]
  @tstates ["merged", "failed", "in progress", "queued", "held", "blocked", "open", "not planned"]
  @astates ~w(native_question active error retrying retries command paused parked merge-queued ci-red paused-usage-limit paused-decision paused-agent blocked handed-off rate-limit-fallback none)
  # ponytail: C5-T01/C6-T01 share this slug shape; widen together if their slugs change.
  @slug ~r/\A[A-Za-z0-9._-]{1,64}\z/
  # Workflow stage ids (`definition.mts` slug), plus `unknown` for a stage the engine did not name.
  @stage ~r/\A[a-z][a-z0-9_-]{0,39}\z/
  @model_key ~r/\A[a-z0-9][a-z0-9._-]{0,31}\z/
  @agent_presets %{
    active: ["active"],
    alert: ~w(error retries command native_question),
    paused: ~w(paused parked),
    stuck: ~w(error retries command native_question)
  }
  @ticket_presets %{
    active: ["in progress"],
    alert: ["in progress"],
    paused: ["in progress"],
    stuck: ["in progress"],
    queued: ~w(queued held blocked),
    finished: ~w(merged failed)
  }
  @defaults %{
    view: "list",
    list: "priority",
    span: 1,
    feature: nil,
    features: [],
    fmode: "focus",
    fsort: "goal",
    lane: [],
    model: [],
    tstate: [],
    astate: [],
    stage: [],
    live_min: false,
    trees: false,
    ticket: nil
  }

  @type t :: %{
          view: String.t(),
          list: String.t(),
          span: pos_integer(),
          feature: String.t() | nil,
          features: [String.t()],
          fmode: String.t(),
          fsort: String.t(),
          lane: [String.t()],
          model: [String.t()],
          tstate: [String.t()],
          astate: [String.t()],
          stage: [String.t()],
          live_min: boolean(),
          trees: boolean(),
          ticket: String.t() | nil
        }

  @spec defaults() :: t()
  def defaults, do: @defaults

  @spec parse(map()) :: t()
  def parse(params) do
    feature = valid_string(params["feature"], @slug)

    %{
      view: if(params["view"] in @views, do: params["view"], else: "list"),
      list: list(params["list"]),
      span: span(params["span"]),
      feature: feature,
      features: items(params["features"], &(valid_string(&1, @slug) != nil)),
      fmode: if(feature && params["fmode"] == "compact", do: "compact", else: "focus"),
      fsort: if(params["fsort"] in ~w(pct left), do: params["fsort"], else: "goal"),
      lane: lane_items(params),
      model: items(params["model"], &(&1 != "none" and valid_string(&1, @model_key) != nil)),
      tstate: items(params["tstate"], &(&1 in @tstates)),
      astate: items(params["astate"], &(&1 in @astates)),
      stage: items(params["stage"], &(valid_string(&1, @stage) != nil)),
      live_min: params["live"] == "min",
      trees: params["trees"] == "1",
      ticket: ticket(params["ticket"])
    }
  end

  @spec to_query(t()) :: String.t()
  def to_query(state) do
    [
      {"view", if(state.view != "list", do: state.view)},
      {"list", if(state.list != "priority", do: state.list)},
      {"fsort", if(state.fsort != "goal", do: state.fsort)},
      {"trees", if(state.trees, do: "1")},
      {"live", if(state.live_min, do: "min")},
      {"span", if(state.span != 1, do: Integer.to_string(state.span))},
      {"feature", state.feature},
      {"features", Enum.join(state.features, ",")},
      {"fmode", if(state.feature && state.fmode == "compact", do: "compact")},
      {"lane", Enum.join(state.lane, ",")},
      {"model", Enum.join(state.model, ",")},
      {"tstate", Enum.join(state.tstate, ",")},
      {"astate", Enum.join(state.astate, ",")},
      {"stage", Enum.join(state.stage, ",")},
      {"ticket", state.ticket}
    ]
    |> Enum.reject(fn {_key, value} -> value in [nil, ""] end)
    |> URI.encode_query()
    |> String.replace("%2C", ",")
  end

  @spec legacy?(map()) :: boolean()
  def legacy?(params), do: Enum.any?(~w(v scope conditions), &Map.has_key?(params, &1))

  @spec legacy_preset(map()) :: %{optional(String.t()) => String.t()}
  def legacy_preset(params) do
    case UnitsURL.decode(params) do
      %{scope: :unfinished, conditions: []} -> %{"tstate" => "in progress,queued,held,blocked"}
      %{conditions: []} -> %{}
      %{conditions: conditions} -> condition_preset(conditions)
    end
  end

  defp condition_preset(conditions) do
    if Enum.any?(conditions, &(&1 in [:queued, :finished])) do
      selected = Enum.flat_map(conditions, &Map.fetch!(@ticket_presets, &1))
      %{"tstate" => @tstates |> Enum.filter(&(&1 in selected)) |> Enum.join(",")}
    else
      %{
        "astate" =>
          conditions
          |> Enum.flat_map(&Map.fetch!(@agent_presets, &1))
          |> Enum.uniq()
          |> Enum.join(",")
      }
    end
  end

  defp valid_string(value, pattern) when is_binary(value) do
    if Regex.match?(pattern, value), do: value
  end

  defp valid_string(_value, _pattern), do: nil

  defp span(value) when is_binary(value) do
    case Integer.parse(value) do
      {n, ""} when n in @spans -> n
      _ -> 1
    end
  end

  defp span(_value), do: 1

  defp ticket("pack:" <> _ = value) do
    valid_string(
      value,
      ~r/\Apack:(?!\.{1,2}\/)[A-Za-z0-9._-]{1,64}\/(?!\.{1,2}\z)[A-Za-z0-9._-]{1,64}\z/
    )
  end

  defp ticket(value) do
    with value when is_binary(value) <- valid_string(value, ~r/\A[0-9]{1,10}\z/),
         n when n > 0 <- String.to_integer(value) do
      Integer.to_string(n)
    else
      _ -> nil
    end
  end

  # Canonical list names, plus the pre-rename "epics" bookmark.
  defp list("features"), do: "features"
  defp list("lanes"), do: "lanes"
  defp list("tickets"), do: "tickets"
  defp list("epics"), do: "lanes"
  defp list(_value), do: "priority"

  # "lane" is canonical; "epic" is the pre-rename alias and keeps old bookmarks working.
  defp lane_items(params) do
    note_legacy(params)

    [params["lane"], params["epic"]]
    |> Enum.filter(&is_binary/1)
    |> Enum.join(",")
    |> items(&(valid_string(&1, @slug) != nil))
  end

  defp note_legacy(params) do
    if Map.has_key?(params, "epic"),
      do: Logger.info("build URL epic= is deprecated; use lane= instead")

    if params["list"] == "epics",
      do: Logger.info("build URL list=epics is deprecated; use list=lanes instead")
  end

  defp items(value, valid?) when is_binary(value) do
    value |> String.splitter(",") |> Stream.filter(valid?) |> Stream.uniq() |> Enum.take(32)
  end

  defp items(_value, _valid?), do: []
end

defmodule AiurWeb.Streamdeck.Deck.Tickets do
  @moduledoc "Ticket keys from the Build window, ordered by attention then queue position."
  alias Aiur.BuildOrder.TicketStatus
  alias AiurWeb.Streamdeck.Deck.Counts

  @order ~w(error native_question command retrying active ci_wait usage_limited parked paused)
  @models %{"claude" => "Claude", "codex" => "Codex", "deepseek" => "DeepSeek", "kimi" => "Kimi"}
  @states TicketStatus.agent_states()

  @spec read(keyword()) :: map()
  def read(opts \\ []) do
    case Keyword.fetch(opts, :window) do
      {:ok, result} -> project(result)
      :error -> project(Counts.window(opts))
    end
  end

  @spec keys(map(), :all | {:feature | :lane | :state, term()}) :: [map()]
  def keys(sections, filter \\ :all) do
    now = field(sections, :now) || []
    plan = field(sections, :plan) || []

    now = Enum.filter(now, &filed?/1) |> Enum.sort_by(&{rank(state(&1)), field(&1, :num)})
    plan = Enum.filter(plan, &filed?/1) |> Enum.sort_by(&{field(&1, :qpos) || :unknown, field(&1, :num)})

    extra = if match?({:lane, _}, filter), do: (field(sections, :nq) || []) ++ (field(sections, :hist) || []), else: []

    (now ++ plan ++ Enum.filter(extra, &filed?/1))
    |> Enum.uniq_by(&field(&1, :num))
    |> Enum.filter(&matches?(&1, filter, sections))
    |> Enum.map(&key/1)
  end

  defp project({:ok, window}) do
    source = window |> field(:sources) |> field(:agents)
    status = field(source, :state) || "unavailable"
    keys = Enum.map(keys(field(window, :sections) || %{}), &source_freshness(&1, status))
    %{status: status, keys: keys}
  end

  defp project(_error), do: %{status: "unavailable", keys: []}
  defp filed?(row), do: is_integer(field(row, :num)) and field(row, :num) > 0
  defp state(row), do: row |> field(:agent) |> field(:state)
  defp rank(state), do: Enum.find_index(@order, &(&1 == state)) || if(state in @states, do: 8, else: 9)
  defp matches?(_row, :all, _sections), do: true
  defp matches?(row, {:state, :queued}, _sections), do: field(row, :sec) == "plan"
  defp matches?(row, {:state, states}, sections) when is_list(states), do: Enum.any?(states, &matches?(row, {:state, &1}, sections))
  defp matches?(row, {:state, :unknown}, _sections), do: field(row, :sec) == "now" and TicketStatus.category(state(row)) not in @order
  defp matches?(row, {:state, :live}, _sections), do: field(row, :sec) == "now"
  defp matches?(row, {:state, state}, _sections), do: field(row, :sec) == "now" and state in [state(row), TicketStatus.category(state(row))]

  defp matches?(row, {:feature, slug}, sections) do
    case field(sections, :features) do
      features when is_map(features) -> field(row, :epic) in (field(Map.get(features, slug), :epics) || [])
      _ -> field(row, :feature) == slug
    end
  end

  defp matches?(row, {:lane, key}, _sections) do
    case field(row, :general_epics) do
      nil -> field(row, :epic) == key
      epics -> key in epics
    end
  end

  defp key(row) do
    queued = field(row, :sec) == "plan"
    state = if queued, do: :queued, else: state(row)
    status = TicketStatus.encode(%{sec: field(row, :sec), agent: %{state: state}})
    label = if queued, do: "Queued ##{field(row, :qpos) || "?"}", else: status.label
    face = if queued, do: :queued, else: face(state, status.tone)
    pct = if queued, do: nil, else: percent(field(row, :pct))

    %{
      id: field(row, :id) || to_string(field(row, :num)),
      title: field(row, :title),
      state: state,
      label: TicketStatus.with_lifecycle(label, field(row, :lifecycle_status)),
      face: face,
      native_hold: field(field(row, :agent), :native_hold),
      pct: pct,
      model: if(!queued, do: model(field(row, :agent)))
    }
    |> render_fields(row, queued)
  end

  defp model(agent), do: field(agent, :name) || @models[field(agent, :model)]

  defp render_fields(key, row, queued) do
    family = row |> field(:agent) |> field(:model) |> Aiur.CodingAgent.family_for()
    provider = Aiur.CodingAgent.provider_descriptor(family) || %{}
    freshness = if is_nil(key.pct), do: "unknown", else: to_string(field(row, :progress_freshness) || "fresh")
    pct = if freshness != "unknown", do: key.pct
    priority = field(row, :priority)

    Map.merge(key, %{
      identifier: key.id,
      vendor: Map.get(provider, :provider, family),
      vendor_logo: Map.get(provider, :logo),
      icon: field(row, :lane),
      priority: is_integer(priority) and priority > 0 and priority < 5,
      dependency_ready: field(row, :dependency_ready),
      bucket: bucket(key.state, queued),
      pct: pct,
      progress_percent: pct,
      progress_freshness: freshness
    })
  end

  defp face(state, _tone) when state not in @states, do: :unknown
  defp face(_state, "active"), do: :active
  defp face(_state, "stuck"), do: :stuck
  defp face(_state, "queued"), do: :queued
  defp face(_state, _tone), do: :idle
  # Bucket remains a compatibility token for existing control/footer consumers.
  defp bucket(_face, true), do: :queued
  defp bucket("active", false), do: :running
  defp bucket("native_question", false), do: :alert
  defp bucket("command", false), do: :alert
  defp bucket(state, false) when state in ~w(paused parked usage_limited ci_wait), do: :paused
  defp bucket(_state, false), do: :stuck
  defp source_freshness(%{progress_freshness: "fresh"} = key, status) when status != "ok", do: %{key | progress_freshness: "stale"}
  defp source_freshness(key, _status), do: key
  defp percent(value) when is_integer(value) and value in 0..100, do: value
  defp percent(_value), do: nil
  defp field(map, key) when is_map(map), do: Map.get(map, key, Map.get(map, Atom.to_string(key)))
  defp field(_map, _key), do: nil
end

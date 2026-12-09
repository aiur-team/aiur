defmodule AiurWeb.Streamdeck.Deck.Meters do
  @moduledoc "Deck usage from the Build page, selecting the account closest to its limit."
  alias Aiur.Accounts
  alias AiurWeb.Build.Usage
  alias AiurWeb.EndpointConfig
  alias AiurWeb.OperatorControlCenter.RedactedMeterSource
  alias AiurWeb.Streamdeck.Deck.MeterDetail

  @doc "Provider-keyed readings, excluding the separate API rows."
  @spec providers(map()) :: map()
  def providers(usage), do: Map.drop(usage, [:apis, "apis"])

  @spec read(keyword()) :: map()
  def read(opts \\ []) do
    load = EndpointConfig.get(:streamdeck_usage_load_fun) || (&Usage.load/2)
    inputs = load.(:streamdeck, Keyword.put(opts, :meter_source, RedactedMeterSource))
    now = Keyword.get(opts, :now, DateTime.utc_now())
    # The deck keys meters by family position, so every family keeps its row here.
    block = Usage.block({:ok, :streamdeck}, Map.put(inputs, :configured, inputs.families), now)

    inputs.families
    |> Usage.order_families()
    |> Enum.zip(block.providers)
    |> Map.new(fn {family, row} -> {Atom.to_string(family), meter(family, row, inputs.accounts)} end)
    |> Map.put("apis", for(row <- block.apis, row.lines != nil, do: api(row, DateTime.to_unix(now, :millisecond))))
  end

  defp api(row, now_ms) do
    lines =
      Enum.map(row.lines, fn line ->
        %{tag: line.tag, remaining_percent: remaining(line, 0), reset_at: line.reset_at, hold_until: line.hold_until, tip: Enum.map_join(line.tip, " · ", &Enum.join(&1, ": "))}
      end)

    age = if is_integer(row.observed_at), do: max(div(now_ms - row.observed_at, 1000), 0)
    %{name: row.name, lines: lines, stale: row.stale, observed_at: row.observed_at, age_seconds: age}
  end

  @spec detail(String.t(), keyword()) :: map()
  def detail(provider, opts \\ []) do
    load = EndpointConfig.get(:streamdeck_usage_load_fun) || (&Usage.load/2)
    inputs = load.(:streamdeck, Keyword.put(opts, :meter_source, RedactedMeterSource))
    MeterDetail.from_inputs(provider, detail_accounts(provider, inputs, opts), Keyword.get(opts, :now, DateTime.utc_now()))
  end

  defp detail_accounts("claude", inputs, opts) do
    names = Keyword.get_lazy(opts, :account_names, &Accounts.configured_names/0)
    names = Enum.uniq(names ++ Map.keys(inputs.accounts))
    names = if names == [], do: ["default"], else: names
    unknown = %{reading: nil, observed_at: nil, freshness: :unavailable}
    %{inputs | accounts: Map.new(names, &{&1, Map.get(inputs.accounts, &1, unknown)})}
  end

  defp detail_accounts(_provider, inputs, _opts), do: inputs

  defp meter(family, row, accounts) do
    names = row.accounts || if(family == :claude, do: Enum.sort(Map.keys(accounts)))
    {index, label} = closest(%{row | accounts: names})
    # Several logins and no reading from any of them is unknown, not an observed empty meter.
    unread? = row.accounts != nil and label == nil
    row = for_login(row, index, label)
    windows = if row.none or unread?, do: %{}, else: windows(row, index)

    %{
      "provider" => Atom.to_string(family),
      "state" => if(map_size(windows) == 0, do: "unknown", else: "observed"),
      "freshness" => if(row.stale, do: "stale", else: "fresh"),
      "summary_label" => label,
      "reason" => if(unread?, do: unread_reason(row), else: row.note),
      "windows" => windows
    }
  end

  # Cached readings can be old while the provider card is not marked stale.
  defp for_login(row, _index, nil), do: row
  defp for_login(row, index, _label), do: %{row | stale: row.stale or Enum.at((row.session || %{})[:states] || [], index) == "stale"}

  defp unread_reason(row), do: Enum.find((row.session || %{})[:notes] || [], "Awaiting first observation", & &1)

  defp closest(%{accounts: names} = row) when is_list(names) and names != [] do
    observed =
      names
      |> Enum.with_index()
      |> Enum.flat_map(fn {name, index} ->
        values = Enum.filter([remaining(row.session, index), remaining(row.weekly, index)], &is_number/1)
        if values == [], do: [], else: [{Enum.min(values), name, index}]
      end)

    case Enum.min(observed, fn -> nil end) do
      nil ->
        {0, nil}

      {_, name, index} ->
        count = length(observed)
        suffix = if count == length(names), do: "closest of #{count}", else: "#{count}/#{length(names)} observed"
        {index, "#{name} · #{suffix}"}
    end
  end

  defp closest(_row), do: {0, nil}

  defp windows(%{credits: %{pct: value}} = row, _index) do
    %{"session" => window(value, nil, row.stale)}
  end

  defp windows(row, index) do
    Map.new(
      for slot <- [:session, :weekly], window = row[slot], window != nil do
        value = remaining(window, index)
        # A split row shows the chosen login's own reset, never the earliest of all logins.
        reset_at = Enum.at(Map.get(window, :resets, [window.reset_at]), index)

        {Atom.to_string(slot), window(value, reset(reset_at), row.stale)}
      end
    )
  end

  defp window(value, reset, stale) do
    %{"remaining_percent" => value, "used_percent" => if(is_number(value), do: 100 - value), "resets_at" => reset, "freshness" => if(stale, do: "stale", else: "fresh")}
  end

  defp remaining(%{acc: values}, index), do: Enum.at(values, index)
  defp remaining(_, _), do: nil
  defp reset(at) when is_integer(at), do: at |> DateTime.from_unix!(:millisecond) |> DateTime.truncate(:second) |> DateTime.to_iso8601()
  defp reset(_), do: nil
end

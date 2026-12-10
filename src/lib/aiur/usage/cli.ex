defmodule Aiur.Usage.CLI do
  @moduledoc false
  alias Aiur.Accounts.UsageReadings
  alias Aiur.AccountsCLI
  alias Aiur.ProviderMeterRefresh
  require Logger
  import Aiur.ControlCLI.Protocol, only: [control_error: 1, exit_marker: 1, guarded: 2]

  @spec rpc(binary() | nil, boolean(), boolean()) :: :ok
  def rpc(provider \\ nil, json \\ false, summary \\ false) do
    guarded("usage", fn ->
      result = run(provider, json, summary: summary)
      exit_marker(result)
    end)
  end

  @spec refresh_codex() :: :ok
  def refresh_codex do
    guarded("usage codex --refresh", fn ->
      case ProviderMeterRefresh.refresh_codex() do
        :ok ->
          IO.puts("Codex usage refresh requested. Run aiur usage codex to read the latest observation.")
          exit_marker(0)

        {:error, :disabled} ->
          control_error("aiur: Codex is disabled for this daemon")
          exit_marker(1)
      end
    end)
  end

  @doc false
  @spec legacy_accounts(boolean(), String.t() | nil) :: :ok
  def legacy_accounts(json, harness) do
    guarded("accounts", fn ->
      AccountsCLI.accounts(json, harness, &UsageReadings.snapshot_for_accounts/1)
      exit_marker(0)
    end)
  end

  @spec run(binary() | nil, boolean(), keyword()) :: 0 | 64
  def run(provider \\ nil, json \\ false, opts \\ []) do
    case payload(provider, opts) do
      {:ok, payload} ->
        payload = if opts[:summary], do: payload, else: with_accounts(payload, provider, opts)
        IO.puts(if json, do: Jason.encode!(payload), else: Enum.join([render(payload, provider) | account_lines(payload, provider)], "\n"))
        0

      {:error, :unknown_provider} ->
        IO.puts(:stderr, "aiur: usage provider must be one of #{Enum.join(Aiur.Usage.providers(), ", ")}")
        64
    end
  end

  def payload(provider, opts \\ [])
  @spec payload(binary() | nil, keyword()) :: {:ok, map()} | {:error, :unknown_provider}
  def payload(nil, opts) do
    %{"providers" => providers} = snapshot = Aiur.Usage.json_snapshot(opts)
    accounts = accounts_by_harness(opts)
    {:ok, %{snapshot | "providers" => Map.new(providers, fn {name, item} -> {name, with_accounts(item, accounts[name])} end)}}
  end

  def payload(provider, opts) do
    with {:ok, item} <- Aiur.Usage.provider(provider, opts) do
      item = with_accounts(item, accounts_by_harness(opts)[provider])
      {:ok, Aiur.JSONSafe.normalize(%{contract: "aiur.usage", contract_version: 1, provider: item})}
    end
  end

  # One row per registered account, from the same rows `aiur accounts` prints (#8807).
  # `--summary` drops them; a provider without accounts carries no key.
  defp accounts_by_harness(opts) do
    if opts[:summary], do: %{}, else: read_accounts(Keyword.get(opts, :account_rows_fun, &account_rows/0))
  end

  # A broken account registry must not take the provider table down with it.
  defp read_accounts(rows_fun) do
    rows_fun.() |> Enum.group_by(& &1.harness, &account/1)
  rescue
    error ->
      Logger.warning("usage account rows unavailable: #{Exception.message(error)}")
      %{}
  end

  defp account_rows, do: AccountsCLI.rows(nil, &UsageReadings.snapshot_for_accounts/1)

  defp account(row) do
    %{name: row.name, identity: row[:email], freshness: row[:freshness] || "unavailable", last_error: row[:last_error]}
    |> Map.merge(Map.new([:remaining_percent, :weekly_percent, :five_hour_percent, :weekly_resets_at, :five_hour_resets_at, :age_ms], &{&1, row[&1]}))
    |> Map.merge(Map.take(row, [:fix, :duplicate_of]))
    |> Aiur.JSONSafe.normalize()
  end

  defp with_accounts(item, nil), do: item
  defp with_accounts(item, accounts), do: Map.put(item, "accounts", accounts)

  @account_providers ["claude", "codex"]

  # Per-account rows without identity labels: which entries are duplicates or
  # unconfigured, and the fix (#8806).
  defp with_accounts(payload, provider, opts) do
    rows = Keyword.get(opts, :account_rows, &account_rows/1)

    case {payload, provider} do
      {%{"providers" => providers}, nil} ->
        %{payload | "providers" => Enum.reduce(@account_providers, providers, &put_accounts(&2, &1, rows))}

      {%{"provider" => item}, provider} when provider in @account_providers ->
        %{payload | "provider" => Map.fetch!(put_accounts(%{provider => item}, provider, rows), provider)}

      _other ->
        payload
    end
  end

  defp put_accounts(providers, provider, rows) do
    accounts = provider |> rows.() |> Enum.map(&Map.take(&1, [:name, :freshness, :remaining_percent, :duplicate_of, :fix]))
    Map.update!(providers, provider, &put_in(&1, ["fields", "accounts"], Aiur.JSONSafe.normalize(accounts)))
  rescue
    # `payload/2` already logged the broken registry; keep the provider table.
    _error -> providers
  end

  defp account_rows(harness), do: AccountsCLI.rows(harness, &UsageReadings.snapshot_for_accounts/1)

  defp account_lines(%{"providers" => providers}, nil), do: Enum.flat_map(@account_providers, &flagged_lines(&1, providers[&1]))
  defp account_lines(%{"provider" => item}, provider), do: flagged_lines(provider, item)

  defp flagged_lines(provider, %{"fields" => %{"accounts" => accounts}}) do
    for %{"freshness" => freshness, "fix" => fix, "name" => name} <- accounts, freshness in ["duplicate", "not_configured"] do
      "ACCOUNT #{provider}/#{name} #{String.replace(freshness, "_", " ")}: #{fix}"
    end
  end

  defp flagged_lines(_provider, _item), do: []

  @spec render(map(), binary() | nil) :: String.t()
  def render(%{"providers" => snapshot}, nil) do
    header = ["PROVIDER  FRESHNESS  AGE       SOURCE"]

    rows =
      Enum.flat_map(Aiur.Usage.providers(), fn provider ->
        record = Map.fetch!(snapshot, Atom.to_string(provider))
        [row(provider, record) | account_lines(record)]
      end)

    Enum.join(header ++ rows ++ UsageReadings.failure_lines(), "\n")
  end

  def render(payload, provider) do
    item = payload["provider"]
    header = "#{provider}  #{item["freshness"] || "unknown"}  #{age(item["age_ms"])}  #{item["source"] || "unknown"}"
    fields = item["fields"]
    {callers, display_fields} = if provider == "github", do: Map.pop(fields, "callers", []), else: {[], Map.delete(fields, "accounts")}
    details = display_fields |> Enum.sort_by(&elem(&1, 0)) |> Enum.map(fn {key, value} -> "  #{key}: #{inspect(value)}" end)
    details = Enum.join(details ++ github_caller_lines(callers), "\n")
    details = if provider == "netlify", do: netlify_summary(item["fields"]) <> if(details == "", do: "", else: "\n" <> details), else: details
    details = if provider == "openrouter", do: openrouter_summary(item["fields"]), else: details
    Enum.join([header | account_lines(item)] ++ if(details == "", do: [], else: [details]), "\n")
  end

  defp account_lines(item), do: Enum.map(Map.get(item, "accounts", []), &account_line/1)

  defp account_line(account) do
    [
      "  " <> account["name"],
      account["identity"] || "identity unknown",
      percent(account["remaining_percent"], "left"),
      "weekly " <> percent(account["weekly_percent"], "used") <> " (" <> reset(account["weekly_resets_at"]) <> ")",
      "5h " <> percent(account["five_hour_percent"], "used") <> " (" <> reset(account["five_hour_resets_at"]) <> ")",
      account["freshness"],
      "age " <> short_age(account["age_ms"]),
      account["last_error"] && "last error " <> account["last_error"],
      account["duplicate_of"] && "duplicate of " <> account["duplicate_of"],
      account["fix"] && "fix: " <> account["fix"]
    ]
    |> Enum.filter(& &1)
    |> Enum.join("  ")
  end

  # An account with no reading says so; it never prints as 0.
  defp percent(value, suffix) when is_number(value), do: "#{round(value)}% #{suffix}"
  defp percent(_value, suffix), do: "unknown #{suffix}"

  defp reset(iso) when is_binary(iso) do
    with {:ok, at, _offset} <- DateTime.from_iso8601(iso),
         ms when ms > 0 <- DateTime.diff(at, DateTime.utc_now(), :millisecond) do
      "resets in " <> short_age(ms)
    else
      _past_or_invalid -> "reset unknown"
    end
  end

  defp reset(_missing), do: "reset unknown"

  defp short_age(ms) when is_integer(ms) and ms < 60_000, do: "#{div(ms, 1_000)}s"
  defp short_age(ms) when is_integer(ms) and ms < 3_600_000, do: "#{div(ms, 60_000)}m"
  defp short_age(ms) when is_integer(ms), do: "#{div(ms, 3_600_000)}h"
  defp short_age(_ms), do: "unknown"

  defp github_caller_lines(callers) do
    Enum.map(callers, fn row ->
      share = if is_number(row["share_of_attributed"]), do: "#{Float.round(row["share_of_attributed"] * 100, 2)}%", else: "unknown"
      rate = row["points_per_hour"] || "unknown"
      "  #{row["resource"]}  #{row["caller"]}  calls=#{row["calls"]}  points=#{row["points"]}  points/hr=#{rate}  share of attributed=#{share}"
    end)
  end

  # OpenRouter's reading is two facts a reader wants line by line: what is left
  # on the key, and what each route has spent. The generic field dump would
  # print both as nested maps.
  defp openrouter_summary(fields) do
    [credit_line(Map.get(fields, "credits")), key_line(Map.get(fields, "key")) | route_lines(Map.get(fields, "routes"))]
    |> Enum.reject(&is_nil/1)
    |> Enum.join("\n")
  end

  defp key_line(%{"state" => "reported"} = key) do
    limit = if is_number(key["limit"]), do: ", #{money(key["limit_remaining"])} remaining of #{money(key["limit"])} limit", else: ", no limit"
    tier = if key["is_free_tier"], do: ", free tier", else: ""
    "  key: #{money(key["usage"])} used#{limit}#{tier} (reported #{key["observed_at"]})"
  end

  defp key_line(%{"reason" => reason}), do: "  key: no reading (#{reason})"
  defp key_line(_absent), do: nil

  defp credit_line(%{} = credits) do
    remaining = number(Map.get(credits, "remaining"))
    limit = number(Map.get(credits, "limit"))
    used = number(Map.get(credits, "used_percent"))

    text =
      cond do
        is_nil(remaining) and is_nil(limit) -> "no reading"
        is_nil(limit) -> money(remaining) <> " remaining"
        is_nil(remaining) -> money(limit) <> " limit"
        true -> money(remaining) <> " remaining of " <> money(limit) <> " limit"
      end

    "  credits: " <> if(is_number(used), do: "#{text} (#{used}% used)", else: text)
  end

  defp credit_line(_absent), do: "  credits: no reading"

  defp route_lines(routes) when is_list(routes) and routes != [] do
    Enum.flat_map(routes, &route_line/1)
  end

  defp route_lines(_absent), do: ["  routes: none configured"]

  defp route_line(%{} = route) do
    head = "  route: #{Map.get(route, "route")}"

    case Map.get(route, "readings") do
      [] ->
        [head <> "  no reading"]

      readings when is_list(readings) ->
        Enum.map(readings, fn reading -> head <> "  " <> spend_line(reading) end)
    end
  end

  defp route_line(_absent), do: []

  defp spend_line(%{} = reading) do
    via = Map.get(reading, "upstream")
    amount = money(Map.get(reading, "amount"))
    basis = Map.get(reading, "basis")
    label = if is_binary(via), do: "via #{via}", else: "upstream unknown"
    "#{label} #{amount} #{Map.get(reading, "currency")} (#{basis})"
  end

  defp money(value) when is_number(value), do: "$" <> to_string(value)
  defp money(value) when is_binary(value), do: "$" <> value
  defp money(_value), do: "unknown"

  defp number(value) when is_number(value), do: value
  defp number(_value), do: nil

  defp netlify_summary(fields) do
    credits = Map.get(fields, "credits", %{})
    remaining = Map.get(credits, "estimated_remaining")

    case remaining do
      value when is_number(value) -> "  estimated credits: #{Float.round(value * 1.0, 1)}"
      _ -> "  estimated credits: unavailable"
    end
  end

  defp row(provider, record), do: "#{String.pad_trailing(to_string(provider), 8)}  #{String.pad_trailing(to_string(record["freshness"]), 10)}  #{age(record["age_ms"])}  #{record["source"]}"
  defp age(age) when is_integer(age), do: "#{age}ms"
  defp age(_), do: "unknown"
end

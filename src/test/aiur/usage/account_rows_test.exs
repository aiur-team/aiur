defmodule Aiur.Usage.AccountRowsTest do
  use ExUnit.Case, async: true

  alias Aiur.Usage.CLI

  @opts [meter_views: %{}, github_quota: %{state: :unknown, windows: %{}}, broker_usage: %{actors: []}, ticket_usage: %{}]

  defp in_hours(hours), do: DateTime.utc_now() |> DateTime.add(hours * 3600 + 60) |> DateTime.to_iso8601()

  defp rows do
    [
      %{
        name: "second",
        harness: "claude",
        email: "b@example.com",
        remaining_percent: 12,
        weekly_percent: 88,
        five_hour_percent: 30,
        freshness: "stale",
        age_ms: 7_200_000,
        last_error: "token_expired"
      },
      %{
        name: "default",
        harness: "claude",
        email: "a@example.com",
        remaining_percent: 71,
        weekly_percent: 29,
        five_hour_percent: 10,
        weekly_resets_at: in_hours(72),
        five_hour_resets_at: in_hours(3),
        freshness: "fresh",
        age_ms: 42_000
      },
      %{name: "unread", harness: "claude", email: nil, remaining_percent: nil, weekly_percent: nil, five_hour_percent: nil, freshness: "usage_not_observed", age_ms: nil}
    ]
  end

  defp opts, do: Keyword.put(@opts, :account_rows_fun, &rows/0)

  test "the summary table lists every account under its provider with its own percent and age" do
    {:ok, payload} = CLI.payload(nil, opts())
    lines = payload |> CLI.render(nil) |> String.split("\n")
    claude = Enum.find_index(lines, &String.starts_with?(&1, "claude "))

    assert [second, default, unread] = Enum.slice(lines, claude + 1, 3)
    assert second == "  second  b@example.com  12% left  weekly 88% used (reset unknown)  5h 30% used (reset unknown)  stale  age 2h  last error token_expired"
    assert default == "  default  a@example.com  71% left  weekly 29% used (resets in 72h)  5h 10% used (resets in 3h)  fresh  age 42s"
    assert unread == "  unread  identity unknown  unknown left  weekly unknown used (reset unknown)  5h unknown used (reset unknown)  usage_not_observed  age unknown"
  end

  test "JSON carries one entry per account and keeps an unread account unknown" do
    {:ok, %{"providers" => providers}} = CLI.payload(nil, opts())

    assert [%{"name" => "second", "remaining_percent" => 12}, %{"name" => "default", "identity" => "a@example.com"}, unread] = providers["claude"]["accounts"]
    assert %{"remaining_percent" => nil, "weekly_percent" => nil, "five_hour_percent" => nil, "age_ms" => nil} = unread
    assert %{"weekly_resets_at" => nil, "five_hour_resets_at" => nil} = unread
    assert %{"weekly_resets_at" => weekly, "five_hour_resets_at" => five_hour} = Enum.at(providers["claude"]["accounts"], 1)
    assert {:ok, _, 0} = DateTime.from_iso8601(weekly)
    assert {:ok, _, 0} = DateTime.from_iso8601(five_hour)
    refute Map.has_key?(providers["codex"], "accounts")

    {:ok, %{"provider" => provider}} = CLI.payload("claude", opts())
    assert length(provider["accounts"]) == 3
    assert CLI.render(%{"provider" => provider}, "claude") =~ "  default  a@example.com  71% left"
  end

  test "--summary prints the provider-only table" do
    {:ok, payload} = CLI.payload(nil, Keyword.put(opts(), :summary, true))
    output = CLI.render(payload, nil)

    refute Map.has_key?(payload["providers"]["claude"], "accounts")
    refute output =~ "example.com"
    assert length(String.split(output, "\n")) >= length(Aiur.Usage.providers()) + 1
    refute Enum.any?(String.split(output, "\n"), &String.starts_with?(&1, "  "))
  end

  test "a failing account registry leaves the provider table" do
    {:ok, payload} = CLI.payload(nil, Keyword.put(@opts, :account_rows_fun, fn -> raise "no registry" end))
    assert CLI.render(payload, nil) =~ "claude"
  end
end

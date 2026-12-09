defmodule AiurWeb.Build.UsageAccountsTest do
  use ExUnit.Case, async: true
  alias Aiur.BuildOrder.SourceFreshness
  alias Aiur.TestSupport.BuildHome.UsageInputs, as: I
  alias AiurWeb.Build.{Payload, Usage}

  defp row(inputs) do
    usage = Usage.block({:ok, nil}, inputs, I.now())
    fixture = File.read!(Path.expand("../../fixtures/build_home/live.json", __DIR__)) |> Jason.decode!()
    assert Payload.validate(Map.put(fixture, "usage", Payload.scrub(usage))) == :ok
    hd(usage.providers)
  end

  test "each account keeps its own percent, age and freshness, and an unread one stays unknown" do
    old = DateTime.add(I.now(), -7200)

    accounts = %{
      "default" => I.account(10, 29),
      "second" => %{I.account(30, 88) | observed_at: old},
      "unread" => %{reading: nil, observed_at: nil}
    }

    row = row(I.inputs(%{families: [:claude], accounts: accounts}))

    assert row.accounts == ["default", "second", "unread"]
    assert row.weekly.acc == [71, 12, nil]
    assert row.session.acc == [90, 70, nil]
    assert row.weekly.seen == [SourceFreshness.ms(I.now()), SourceFreshness.ms(old), nil]
    assert row.weekly.states == ["fresh", "stale", "unavailable"]
  end

  test "Codex lists accounts once per-account readings exist" do
    row = row(I.inputs(%{families: [:codex], codex_accounts: %{"a" => I.account(1, 2), "b" => I.account(3, 4)}}))

    assert row.accounts == ["a", "b"]
    assert row.weekly.acc == [98, 96]
  end

  test "a signed-out Codex login names the Codex login command" do
    signed_out = %{reading: nil, observed_at: I.now(), reason: :token_expired}
    row = row(I.inputs(%{families: [:codex], codex_accounts: %{"a" => I.account(1, 2), "b" => signed_out}}))

    assert row.weekly.notes == [nil, "not signed in; run `aiur login codex b`"]
  end
end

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

  # #8772: support comes from the readings, not the plan tier.
  test "no read login reporting a five-hour window drops the session row and keeps the weekly one" do
    row = row(I.inputs(%{families: [:claude], accounts: %{"a" => weekly_only(20), "b" => weekly_only(40), "c" => %{reading: nil, observed_at: nil}}}))

    assert row.session == nil
    assert row.weekly.acc == [80, 60, nil]
  end

  # Guards (pass on main too): the drop must not hide a five-hour row someone reports, or one nobody has read yet.
  test "one login reporting a five-hour window keeps the row, unknown for the others" do
    row = row(I.inputs(%{families: [:claude], accounts: %{"a" => weekly_only(20), "b" => I.account(30, 40)}}))

    assert row.session.acc == [nil, 70]
  end

  test "with no reading at all the five-hour row stays, unknown" do
    unread = %{reading: nil, observed_at: nil}
    row = row(I.inputs(%{families: [:claude], accounts: %{"a" => unread, "b" => unread}}))

    assert row.session.acc == [nil, nil]
    assert row.weekly.acc == [nil, nil]
  end

  defp weekly_only(used), do: update_in(I.account(0, used), [:reading, :windows], fn windows -> Enum.reject(windows, &(&1.window == "five_hour")) end)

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

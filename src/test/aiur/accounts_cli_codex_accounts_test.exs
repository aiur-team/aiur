defmodule Aiur.AccountsCLICodexAccountsTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.Accounts
  alias Aiur.Accounts.UsageReadings
  alias Aiur.AccountsCLI
  alias Aiur.CodingAgent.HeadroomDispatch

  setup do
    home = Aiur.TestSupport.tmp_root!("aiur-accounts-codex")
    File.mkdir_p!(Path.join(home, ".codex"))
    previous = System.get_env("HOME")
    previous_codex = System.get_env("CODEX_HOME")
    System.put_env("HOME", home)
    System.delete_env("CODEX_HOME")
    :ok = Accounts.register("codex", "gamebuilder")
    UsageReadings.reset()

    on_exit(fn ->
      UsageReadings.reset()
      if previous, do: System.put_env("HOME", previous), else: System.delete_env("HOME")
      if previous_codex, do: System.put_env("CODEX_HOME", previous_codex)
      Aiur.TestCleanup.rm_rf!(home)
    end)

    %{home: home}
  end

  defp entry(used, observed_at \\ DateTime.utc_now()),
    do: %{reading: %{windows: [%{window: "seven_day", used_percent: used}]}, observed_at: observed_at, freshness: :fresh, reason: nil}

  defp rows(snapshot) do
    output = capture_io(fn -> :ok = AccountsCLI.accounts(true, "codex", snapshot, fn "codex" -> flunk("the shared ledger describes neither account") end) end)
    output |> String.trim() |> Jason.decode!() |> Map.new(&{&1["name"], &1})
  end

  test "each Codex account row carries its own reading" do
    rows = rows(fn _keys -> %{"codex/default" => entry(20), "codex/gamebuilder" => entry(94)} end)

    assert %{"remaining_percent" => 80, "freshness" => "fresh"} = rows["default"]
    assert %{"remaining_percent" => 6, "freshness" => "fresh"} = rows["gamebuilder"]
  end

  test "the daemon snapshot names a failing Codex account and its login command" do
    UsageReadings.record("codex", "default", {:ok, entry(20).reading}, DateTime.utc_now())
    UsageReadings.record("codex", "gamebuilder", {:error, :no_credentials}, DateTime.utc_now())

    rows = rows(&UsageReadings.snapshot_for_accounts/1)

    assert %{"freshness" => "fresh", "remaining_percent" => 80} = rows["default"]
    assert %{"last_error" => "no_credentials", "fix" => "not signed in; run `aiur login codex gamebuilder`"} = rows["gamebuilder"]
  end

  test "two profiles of one Codex login keep the polled reading, not the ledger", %{home: home} do
    token = "x." <> Base.url_encode64(Jason.encode!(%{email: "same@example.com"}), padding: false) <> ".x"

    for dir <- [Path.join(home, ".codex"), Enum.find(Accounts.list("codex"), &(&1.name == "gamebuilder")).profile_dir] do
      File.mkdir_p!(dir)
      File.write!(Path.join(dir, "auth.json"), Jason.encode!(%{tokens: %{id_token: token, account_id: "acct"}}))
    end

    rows = rows(fn _keys -> %{"codex/default" => entry(20)} end)

    assert %{"remaining_percent" => 80, "freshness" => "fresh"} = rows["default"]
    assert %{"duplicate_of" => "default", "freshness" => "duplicate", "remaining_percent" => nil} = rows["gamebuilder"]
  end

  describe "dispatch and capacity readings" do
    defp candidates, do: Enum.map(["default", "gamebuilder"], &%{backend: "codex", account: &1, route: "codex"})

    defp readings(ledger, observed_at) do
      UsageReadings.record("codex", "default", {:ok, entry(20).reading}, observed_at)
      UsageReadings.record("codex", "gamebuilder", {:ok, entry(94).reading}, observed_at)
      HeadroomDispatch.readings(candidates(), state: %{"backends" => %{"codex" => ledger}}, probe_fun: fn _, _ -> :ok end)
    end

    defp limited_ledger(at),
      do: %{"limited" => true, "reset_at" => at |> DateTime.add(3_600) |> DateTime.to_iso8601(), "limited_observed_at" => DateTime.to_iso8601(at), "observed_at" => DateTime.to_iso8601(at)}

    test "a limit older than an account's own reading does not judge that account" do
      now = DateTime.utc_now()
      readings = readings(limited_ledger(DateTime.add(now, -60)), now)

      assert %{source: "meter", windows: %{"seven_day" => 20}} = readings[{"codex", "default"}]
      assert %{source: "meter", windows: %{"seven_day" => 94}} = readings[{"codex", "gamebuilder"}]
    end

    test "a limit newer than the reading still holds the backend" do
      now = DateTime.utc_now()
      readings = readings(limited_ledger(now), DateTime.add(now, -60))

      assert %{limited: true} = readings[{"codex", "default"}]
    end

    test "an unpolled account never borrows the shared ledger, even as the only candidate" do
      ledger = %{"weekly" => %{"used" => 90, "limit" => 100}, "observed_at" => DateTime.to_iso8601(DateTime.utc_now())}
      readings = HeadroomDispatch.readings([List.last(candidates())], state: %{"backends" => %{"codex" => ledger}}, probe_fun: fn _, _ -> :ok end)

      assert readings[{"codex", "gamebuilder"}] == nil
    end
  end
end

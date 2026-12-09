defmodule Aiur.ProviderMeterProbeCodexAccountsTest do
  # These cases share provider events and the account-reading cache.
  use ExUnit.Case, async: false

  alias Aiur.Accounts.UsageReadings
  alias Aiur.ProviderMeterProbe
  alias Aiur.ProviderMeterProbe.CodexAccounts
  alias Aiur.ProviderMeterProjection
  alias Aiur.ProviderMeters.Events
  alias Aiur.ProviderMeterSnapshot

  @reset 1_900_000_000

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
    projection = :"codex_account_probe_proj_#{System.unique_integer([:positive])}"
    start_supervised!({ProviderMeterProjection, [name: projection, subscribe?: false]})
    :ok = Events.subscribe_observed()
    %{projection: projection}
  end

  defp limits(session, weekly) do
    %{
      "primary" => %{"usedPercent" => session, "windowDurationMins" => 300, "resetsAt" => @reset},
      "secondary" => %{"usedPercent" => weekly, "windowDurationMins" => 10_080, "resetsAt" => @reset}
    }
  end

  defp observe(ctx, reader, extra \\ []) do
    test_pid = self()

    opts = [
      projection: ctx.projection,
      backend_configs: %{},
      codex_accounts: ["default", "gamebuilder"],
      codex_registered: ["default", "gamebuilder"],
      codex_usage_reader: reader,
      codex_ledger_fun: fn limits, _at -> send(test_pid, {:ledger, limits}) end,
      alert_fun: fn topic, message, _opts -> send(test_pid, {:alert, topic, message}) end
    ]

    ProviderMeterProbe.observe(:codex, Keyword.merge(opts, extra))
  end

  test "records one reading per Codex account and publishes the worst of them", ctx do
    reader = fn
      "default" -> {:ok, limits(10, 20)}
      "gamebuilder" -> {:ok, limits(30, 94)}
    end

    assert [%{provider: :codex, observed?: true}] = observe(ctx, reader)

    readings = UsageReadings.snapshot()
    assert %{reading: %{windows: default}, freshness: :fresh} = readings[{"codex", "default"}]
    assert %{reading: %{windows: other}} = readings[{"codex", "gamebuilder"}]
    assert Map.new(default, &{&1.window, &1.used_percent}) == %{"five_hour" => 10, "seven_day" => 20}
    assert Map.new(other, &{&1.window, &1.used_percent}) == %{"five_hour" => 30, "seven_day" => 94}

    assert_received {:provider_meter_changed, %ProviderMeterSnapshot{provider: :codex} = snapshot}
    assert snapshot.summary_label == "worst of 2 accounts · gamebuilder"
    assert snapshot.windows["seven_day"].used_percent == 94
    assert snapshot.windows["seven_day"].resets_at == DateTime.from_unix!(@reset)

    # The backend ledger stays available while any account has room.
    assert_received {:ledger, %{"secondary" => %{"usedPercent" => 20}}}
  end

  test "a failing account keeps its error while the other stays fresh", ctx do
    reader = fn
      "default" -> {:ok, limits(10, 20)}
      "gamebuilder" -> {:error, :no_credentials}
    end

    for _ <- 1..3, do: assert([%{observed?: true}] = observe(ctx, reader))

    assert %{reading: %{}, freshness: :fresh, reason: nil} = UsageReadings.snapshot()[{"codex", "default"}]
    assert %{reading: nil, reason: :no_credentials} = UsageReadings.snapshot()[{"codex", "gamebuilder"}]

    assert_received {:provider_meter_changed, %ProviderMeterSnapshot{summary_label: "default · 1/2 accounts observed"}}
    assert_received {:alert, "system.codex_account.gamebuilder.usage_probe_failing", message}
    assert message =~ "run `aiur login codex gamebuilder`"
  end

  test "a slow account reads as timed out", ctx do
    reader = fn
      "default" -> {:ok, limits(10, 20)}
      "gamebuilder" -> receive(do: (:never -> {:error, :never}))
    end

    assert [%{observed?: true}] = observe(ctx, reader, codex_read_timeout_ms: 50)
    assert %{reading: nil, reason: :timeout} = UsageReadings.snapshot()[{"codex", "gamebuilder"}]
  end

  test "a session reading does not replace the account summary", ctx do
    observe(ctx, fn _name -> {:ok, limits(10, 20)} end)
    assert_received {:provider_meter_changed, %ProviderMeterSnapshot{provider: :codex} = polled}
    send(ctx.projection, {:provider_meter_changed, polled})

    later = DateTime.add(polled.observed_at, 60)
    send(ctx.projection, {:provider_meter_changed, %{polled | source: :codex_app_server, summary_label: nil, observed_at: later, ingested_at: later}})

    assert ProviderMeterProjection.provider_view(ctx.projection, :codex).summary_label =~ "worst of 2 accounts"

    # Once the summary stops being polled, session readings take over again.
    much_later = DateTime.add(polled.observed_at, 86_400)
    send(ctx.projection, {:provider_meter_changed, %{polled | source: :codex_app_server, summary_label: nil, observed_at: much_later, ingested_at: much_later}})

    assert ProviderMeterProjection.provider_view(ctx.projection, :codex).summary_label == nil
  end

  test "with no configured accounts the ledger describes only `default`, which dispatch runs on", ctx do
    reader = fn
      "default" -> {:ok, limits(10, 100)}
      "gamebuilder" -> {:ok, limits(10, 20)}
    end

    observe(ctx, reader, codex_accounts: [])

    assert_received {:ledger, %{"secondary" => %{"usedPercent" => 100}}}
  end

  test "a crashing read fails only its own account", ctx do
    reader = fn
      "default" -> {:ok, limits(10, 20)}
      "gamebuilder" -> raise "boom"
    end

    assert [%{observed?: true}] = observe(ctx, reader)
    assert %{reading: %{}} = UsageReadings.snapshot()[{"codex", "default"}]
    assert %{reading: nil, reason: :probe_failed} = UsageReadings.snapshot()[{"codex", "gamebuilder"}]
  end

  test "each account is read under its own CODEX_HOME" do
    test_pid = self()
    home = Path.join(System.tmp_dir!(), "codex-accounts-home-#{System.unique_integer([:positive])}")
    previous = System.get_env("HOME")
    File.mkdir_p!(Path.join(home, ".aiur"))
    File.write!(Path.join(home, ".aiur/machine"), "accounts:\n  gamebuilder:\n    harness: codex\n    profile_dir: #{home}/gamebuilder\n")
    System.put_env("HOME", home)

    on_exit(fn ->
      if previous, do: System.put_env("HOME", previous), else: System.delete_env("HOME")
      Aiur.TestCleanup.rm_rf!(home)
    end)

    fetch = fn "codex", env: env ->
      send(test_pid, {:env, env})
      {:error, :port_closed}
    end

    assert [{"gamebuilder", {:error, :no_credentials}}] = CodexAccounts.read(["gamebuilder"], DateTime.utc_now(), codex_fetch_fun: fetch, codex_accounts: ["gamebuilder"])
    assert_received {:env, env}
    assert Enum.any?(env, fn {key, value} -> to_string(key) == "CODEX_HOME" and to_string(value) == "#{home}/gamebuilder" end)
  end

  test "only a lone default account is left to the session probe" do
    names = &CodexAccounts.names/1

    assert names.(codex_accounts: [], codex_registered: ["default"]) == []
    assert names.(codex_accounts: [], codex_registered: ["default", "gamebuilder"]) == ["default", "gamebuilder"]
    assert names.(codex_accounts: ["gamebuilder"], codex_registered: ["default", "gamebuilder"]) == ["gamebuilder"]
  end
end

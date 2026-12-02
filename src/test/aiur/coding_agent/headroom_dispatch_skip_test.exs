defmodule Aiur.CodingAgent.HeadroomDispatchSkipTest do
  @moduledoc "An account whose probe says signed out is skipped for dispatch (#8452)."

  use Aiur.TestSupport

  alias Aiur.Accounts.UsageReadings
  alias Aiur.CodingAgent
  alias Aiur.Issue

  @now ~U[2026-10-10 06:00:00Z]

  defp meters do
    fn
      "claude", names ->
        for {name, {seven, five}} <- %{"default" => {0, 0}, "everdred" => {36, 10}}, name in names, into: %{} do
          {name,
           %{
             reading: %{windows: [%{window: "seven_day", used_percent: seven}, %{window: "five_hour", used_percent: five}]},
             observed_at: @now,
             freshness: :fresh
           }}
        end

      _harness, _names ->
        %{}
    end
  end

  defp select(mode) do
    path = Path.join(Aiur.TestSupport.tmp_root!("headroom-skip-ledger"), "model-usage.json")
    File.mkdir_p!(Path.dirname(path))
    File.write!(path, Jason.encode!(%{"backends" => %{}}))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(Path.dirname(path)) end)

    CodingAgent.select_for_dispatch(%Issue{id: "id-1", identifier: "T-1", labels: ["complexity:3"]},
      account_selection: mode,
      routing_candidates: %{3 => ["claude:sonnet"]},
      priority_backends: ["claude"],
      backends: ["claude"],
      configured_backends: ["claude"],
      accounts: %{"claude" => ["default", "everdred"]},
      account_list_fun: fn _ -> [%{name: "default"}, %{name: "everdred"}] end,
      account_capability_fun: fn _ -> {:ok, %{supported: true, multi: :available}} end,
      usage_snapshot: meters(),
      state: %{"backends" => %{}},
      path: path,
      probe_fun: fn _backend, _options -> :ok end,
      avoid_peak_pricing: false,
      now: @now
    )
  end

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
  end

  test "headroom prefers the fuller default account while its probe is healthy" do
    assert {:ok, %Issue{selected_account: "default"}} = select("headroom")
  end

  test "headroom skips the fuller account once its probe says signed out" do
    UsageReadings.record("claude", "default", {:error, :token_expired}, @now)
    assert {:ok, %Issue{selected_account: "everdred"}} = select("headroom")
  end
end

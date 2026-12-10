defmodule Aiur.Capacity.ViewTest do
  @moduledoc "The `aiur.capacity` v1 view (#7893) is built by the functions dispatch calls and matches its schema."

  use Aiur.TestSupport

  alias Aiur.Accounts.UsageReadings
  alias Aiur.Capacity.View
  alias Aiur.CodingAgent.SmartDispatch

  @now ~U[2026-10-10 06:00:00Z]
  @backends ["codex", "claude", "openrouter"]
  @policy %{
    sources: %{
      "claude" => %{billing: "subscription", reserve: %{percent: 30, accounts: ["default"]}},
      "codex" => %{billing: "subscription"},
      "openrouter" => %{billing: "prepaid", last_resort: true, limits: %{daily_usd: 5}}
    }
  }

  setup do
    UsageReadings.reset()
    on_exit(&UsageReadings.reset/0)
    :ok
  end

  defp claude_meter(used) do
    fn
      "claude", names ->
        for "default" = name <- names, into: %{} do
          {name, %{reading: %{windows: [%{window: "seven_day", used_percent: used}]}, observed_at: DateTime.add(@now, -40), freshness: :fresh}}
        end

      _harness, _names ->
        %{}
    end
  end

  defp opts(overrides) do
    ledger_path = Path.join(Aiur.TestSupport.tmp_root!("capacity-view-ledger"), "model-usage.json")
    File.mkdir_p!(Path.dirname(ledger_path))
    File.write!(ledger_path, Jason.encode!(%{"backends" => %{}}))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(Path.dirname(ledger_path)) end)

    Keyword.merge(
      [
        routes: @backends,
        account_selection: "headroom",
        routing_candidates: %{},
        priority_backends: @backends,
        backends: @backends,
        configured_backends: @backends,
        accounts: %{"claude" => ["default"]},
        account_list_fun: fn
          "claude" -> [%{name: "default"}]
          _harness -> []
        end,
        account_capability_fun: fn
          "claude" -> {:ok, %{supported: true, multi: :available}}
          _harness -> {:error, :unsupported_account_backend}
        end,
        api_key_fetcher: fn _env -> "test-key" end,
        provider_view_fun: fn _provider -> nil end,
        usage_floor_percent_fun: fn _backend -> 5 end,
        usage_snapshot: claude_meter(10),
        state: %{"backends" => %{}},
        path: ledger_path,
        probe_fun: fn _backend, _options -> :ok end,
        avoid_peak_pricing: false,
        capacity_policy: @policy,
        capacity_holds: [],
        now: @now
      ],
      overrides
    )
  end

  defp valid!(view) do
    schema =
      Path.expand("../../../../packages/aiur-contracts/schemas/capacity.v1.schema.json", __DIR__)
      |> File.read!()
      |> Jason.decode!()
      |> Map.delete("$schema")
      |> ExJsonSchema.Schema.resolve()

    assert ExJsonSchema.Validator.validate(schema, view |> Jason.encode!() |> Jason.decode!()) == :ok
    view
  end

  defp source(view, backend), do: Enum.find(view.sources, &(&1.backend == backend))

  test "claude's headroom above its reserve is the energy level; holds lower the projection" do
    view = opts(capacity_holds: [%{route: "claude", account: "default", estimate_percent: 20}]) |> View.build() |> valid!()

    assert %{state: "available", level: 0.4, binding_source: "claude", freshness: "fresh", age_ms: 40_000} = view.energy
    assert %{state: "available", accounts: [account]} = source(view, "claude")
    assert %{reserved: true, remaining_percent: 90.0, projected_percent: 70.0, reserve_percent: 30, open_holds: 1} = account
    # Dispatch defers this last-resort source while Claude is allowed; its spend is still unknown.
    assert %{
             state: "last_resort",
             reason: "last_resort",
             detail: "deferred while another source is allowed",
             limits: [%{period: "daily", spent_usd: nil, freshness: "unknown"}]
           } = source(view, "openrouter")

    assert %{state: "last_resort", reason: "last_resort"} = opts(capacity_policy: put_in(@policy.sources["openrouter"][:limits], nil)) |> View.build() |> valid!() |> source("openrouter")
  end

  test "two routes on one backend list each account once" do
    view =
      opts(
        routes: ["claude:opus", "claude:sonnet"],
        accounts: %{"claude" => ["default", "work"]},
        account_list_fun: fn _harness -> [%{name: "default"}, %{name: "work"}] end
      )
      |> View.build()
      |> valid!()

    assert ["default", "work"] = Enum.map(source(view, "claude").accounts, & &1.account)
  end

  test "claude below its reserve shows reserved, as dispatch holds it" do
    view = opts(usage_snapshot: claude_meter(75)) |> View.build() |> valid!()
    assert %{state: "reserved", reason: "reserve"} = source(view, "claude")
    # codex is allowed but has no reading, so energy is unknown, not exhausted at 0.
    assert %{state: "unknown", level: nil} = view.energy
  end

  test "the text view shows each known figure's age" do
    text = opts([]) |> View.build() |> View.render()
    assert text =~ "Energy: available 60% via claude (fresh, 40s ago)"
    assert text =~ ~r/default .*holds, fresh, 40s ago/
  end

  test "with no known figure the level is null, not empty or full" do
    view = opts(usage_snapshot: fn _harness, _names -> %{} end) |> View.build() |> valid!()

    assert %{state: "unknown", level: nil, binding_source: nil, freshness: "unknown", observed_at: nil} = view.energy
    assert Enum.sort(view.energy.unknown_sources) == Enum.sort(@backends)
    assert View.render(view) =~ "Energy: unknown (unknown)"
  end

  test "projection figures reach the account row, null when the reading is stale" do
    reset = DateTime.add(@now, 9 * 3600)

    meter = fn observed ->
      fn
        "claude", ["default"] -> %{"default" => %{reading: %{windows: [%{window: "seven_day", used_percent: 59, resets_at: reset}]}, observed_at: observed, freshness: :fresh}}
        _harness, _names -> %{}
      end
    end

    ledger = %Aiur.Capacity.Ledger{burn: %{{"claude", "default"} => 1.05}}

    account = fn observed ->
      opts(usage_snapshot: meter.(observed), capacity_ledger: ledger) |> View.build() |> valid!() |> source("claude") |> Map.fetch!(:accounts) |> hd()
    end

    fresh = account.(DateTime.add(@now, -40))
    assert %{hours_to_reset: 9.0, resets_at: "2026-10-10T15:00:00Z", burn_percent_per_hour: 1.05} = fresh
    assert is_float(fresh.dry_in_hours)
    assert %{resets_at: nil, hours_to_reset: nil, dry_in_hours: nil} = account.(DateTime.add(@now, -86_400))

    # No learned burn: the policy default seeds it; with neither, burn figures are null.
    seeded =
      opts(usage_snapshot: meter.(DateTime.add(@now, -40)), capacity_ledger: %Aiur.Capacity.Ledger{}, capacity_policy: Map.put(@policy, :default_burn_percent_per_hour, 2.0))
      |> View.build()
      |> source("claude")

    assert %{burn_percent_per_hour: 2.0, hours_to_reset: 9.0} = hd(seeded.accounts)
    unseeded = opts(usage_snapshot: meter.(DateTime.add(@now, -40)), capacity_ledger: %Aiur.Capacity.Ledger{}) |> View.build() |> source("claude")
    assert %{burn_percent_per_hour: nil, projected_waste_percent: nil, hours_to_reset: 9.0} = hd(unseeded.accounts)
  end

  describe "selection" do
    defp smart_opts(overrides) do
      reset = DateTime.add(@now, 9 * 3600)

      meter = fn
        "claude", ["default"] -> %{"default" => %{reading: %{windows: [%{window: "seven_day", used_percent: 59, resets_at: reset}]}, observed_at: DateTime.add(@now, -40), freshness: :fresh}}
        _harness, _names -> %{}
      end

      opts(
        Keyword.merge(
          [account_selection: "smart", smart_cache: make_ref(), usage_snapshot: meter, capacity_ledger: %Aiur.Capacity.Ledger{burn: %{{"claude", "default"} => 1.05}}, smart: %{}],
          overrides
        )
      )
    end

    test "smart order carries each entry's class and figures; unknown figures are nil" do
      view = smart_opts([]) |> View.build() |> valid!()
      assert %{policy: "smart", computed_at: "2026-10-10T06:00:00Z", static_order: static, effective_order: [first | rest]} = view.selection
      assert static == ["codex", "claude/default", "openrouter"]

      assert %{class: "expiring", remaining_percent: 41.0, hours_to_reset: 9.0, burn_percent_per_hour: 1.05, age_seconds: 40, freshness: "fresh"} = first
      assert is_float(first.dry_in_hours)
      # codex has no reading: every figure is nil, not 0.
      codex = Enum.find(rest, &(&1.entry == "codex"))
      assert %{class: "unknown", remaining_percent: nil, hours_to_reset: nil, dry_in_hours: nil, projected_waste_percent: nil, freshness: "unknown"} = codex
    end

    test "the text line agrees with the JSON and renders unknown, never 0" do
      view = smart_opts([]) |> View.build()
      line = View.order_line(view.selection, DateTime.add(@now, 180))
      assert line =~ ~r/^order\(smart, 3m ago\): claude\S* expiring \[41% left, resets 9h, 1\.1%\/h, waste \d+%, dry in \d+(\.\d)?[hd]\]/
      assert line =~ "codex unknown [unknown]"
      refute line =~ "0%"
      assert View.render(view) =~ "claude/default expiring [41% left, resets 9h, 1.1%/h, waste 32%, dry in 39h] > codex unknown [unknown]; static: codex, claude/default, openrouter"
    end

    test "text line per class" do
      entry = fn class, extra ->
        Map.merge(
          %{
            entry: "a",
            class: class,
            reason: nil,
            remaining_percent: nil,
            hours_to_reset: nil,
            burn_percent_per_hour: nil,
            projected_waste_percent: nil,
            dry_in_hours: nil,
            age_seconds: nil,
            freshness: "fresh"
          },
          extra
        )
      end

      order = [
        entry.("expiring", %{remaining_percent: 41.0, hours_to_reset: 9.0, burn_percent_per_hour: 2.1, projected_waste_percent: 22.0}),
        entry.("healthy", %{remaining_percent: 63.0, hours_to_reset: 96.0}),
        entry.("metered", %{}),
        entry.("at_risk", %{remaining_percent: 18.0, hours_to_reset: 120.0, burn_percent_per_hour: 4.0, dry_in_hours: 4.5}),
        entry.("unknown", %{freshness: "stale", age_seconds: 2820}),
        entry.("exhausted", %{remaining_percent: 0.0, freshness: "fresh"})
      ]

      line = View.order_line(%{policy: "smart", computed_at: "2026-10-10T06:00:00Z", static_order: ["b", "a"], effective_order: order}, @now)

      assert line ==
               "order(smart, 0s ago): a expiring [41% left, resets 9h, 2.1%/h, waste 22%] > a healthy [63% left, resets 4d, burn unknown] > a metered > " <>
                 "a at_risk [18% left, resets 5d, 4.0%/h, dry in 4.5h] > a unknown [stale 47m] > a exhausted [0% left, reset unknown, burn unknown]; static: b, a"
    end

    test "computed_at is when dispatch cached the smart class" do
      opts = smart_opts([])
      SmartDispatch.select([%{backend: "claude", account: "default", route: "claude"}], %{}, opts)
      later = View.build(Keyword.put(opts, :now, DateTime.add(@now, 120)))
      assert later.selection.computed_at == "2026-10-10T06:00:00Z"
    end

    test "reading the view never writes dispatch's class cache" do
      opts = smart_opts([])
      View.build(opts)
      later = View.build(Keyword.put(opts, :now, DateTime.add(@now, 120)))
      assert later.selection.computed_at == "2026-10-10T06:02:00Z"
    end

    test "balance and priority report no ranked order" do
      for policy <- ["balance", "priority"] do
        view = [account_selection: policy] |> opts() |> View.build() |> valid!()
        refute Map.has_key?(view, :selection)
        refute View.render(view) =~ "order("
      end
    end

    test "with no configured route the order ranks agent.kind, as dispatch does" do
      view = View.build(opts(routes: [], default_backend: "claude"))
      assert ["claude/default"] = Enum.map(view.selection.effective_order, & &1.entry)
    end

    test "headroom keeps backend order rather than ranking every account together" do
      view = View.build(opts(routes: ["claude", "codex"], priority: ["claude", "codex"], priority_backends: ["claude", "codex"]))
      assert ["claude/default", "codex"] = Enum.map(view.selection.effective_order, & &1.entry)
    end

    test "headroom reports the same surface with policy headroom" do
      assert %{policy: "headroom", effective_order: order} = opts([]) |> View.build() |> valid!() |> Map.fetch!(:selection)
      assert %{class: "known", remaining_percent: 90.0} = Enum.find(order, &(&1.entry == "claude/default"))
    end
  end
end

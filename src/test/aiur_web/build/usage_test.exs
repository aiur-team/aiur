defmodule AiurWeb.Build.UsageTest do
  use ExUnit.Case, async: true
  alias Aiur.BuildOrder.SourceFreshness
  alias Aiur.ProviderMeterSnapshot
  alias Aiur.TestSupport.BuildHome.UsageInputs, as: I
  alias AiurWeb.Build.{Payload, Read, Usage, UsageAPIs}

  defp block(inputs) do
    usage = Usage.block({:ok, nil}, inputs, I.now())
    fixture = File.read!(Path.expand("../../fixtures/build_home/live.json", __DIR__)) |> Jason.decode!()
    assert Payload.validate(Map.put(fixture, "usage", Payload.scrub(usage))) == :ok
    usage
  end

  defp provider(windows, overrides \\ %{}, family \\ :codex) do
    inputs = I.inputs(%{families: [family], meters: %{family => I.snapshot(family, windows, overrides)}})
    block(inputs).providers |> hd()
  end

  test "the APIs panel names observed provider rows and omits unconfigured sources" do
    now = I.now()

    observed =
      UsageAPIs.provider_usage_snapshot(
        now: now,
        fal_usage: {:ok, %{balance: 24.5, currency: "USD"}},
        netlify_usage: %{state: :ready, observed_at: now, fields: %{credits: %{estimated_remaining: 120}, account: %{plan_credits: 300}}}
      )

    assert [_, %{name: "fal.ai", logo: nil, lines: [%{usd: "$24.50"}]}, %{name: "Netlify", logo: "netlify", lines: [%{acc: [40]}]}] =
             block(I.inputs(%{provider_usage: observed})).apis

    absent = UsageAPIs.provider_usage_snapshot(now: now, fal_usage: {:error, :unconfigured}, netlify_usage: %{reason: :not_observed})
    assert [%{name: "GitHub"}] = block(I.inputs(%{provider_usage: absent})).apis
  end

  test "U1 U2 U3 U13 windows classify by duration and keep unknown distinct from zero" do
    row = provider(%{"x:short" => I.window(42, 300), "x:long" => I.window(61, 10_080)})
    assert row.session == %{acc: [58], win: "5h", reset_at: SourceFreshness.ms(DateTime.add(I.now(), 3600))}
    assert row.weekly.acc == [39]
    assert row.weekly.win == "7d"
    unknown = provider(%{"x:other" => I.window(nil, nil, %{coverage: :empty_supported})})
    assert unknown.session.acc == [nil]
    assert unknown.session.win == nil
    assert Jason.encode!(unknown.session) =~ "\"acc\":[null]"
    assert provider(%{"primary" => I.window(0)}).session.acc == [100]
  end

  test "provider model lines map used values to remaining full, half, empty and unknown" do
    assert provider(%{"primary" => I.window(0)}).session.acc == [100]
    assert provider(%{"primary" => I.window(50)}).session.acc == [50]
    assert provider(%{"primary" => I.window(100)}).session.acc == [0]
    assert provider(%{"primary" => I.window(nil, nil, %{coverage: :empty_supported})}).session.acc == [nil]
  end

  test "U4 unavailable identities retain distinct causes and no windows" do
    unknown = ProviderMeterSnapshot.unknown(:codex, :app_server)
    signed_out = I.snapshot(:codex, %{}, %{health: %{state: :unavailable, failure: :no_oauth_token}})
    error = I.snapshot(:codex, %{}, %{health: %{state: :stale, failure: :transport}})

    for {snapshot, note} <- [{nil, "Awaiting first observation"}, {unknown, "Awaiting first observation"}, {signed_out, "Not signed in"}, {error, "Transport error"}] do
      row = block(I.inputs(%{meters: %{codex: snapshot}})).providers |> hd()
      assert row.none
      assert row.note == note
      assert row.session == nil
      assert row.weekly == nil
    end
  end

  test "U5 U14 stale cards and ended windows retain values with timestamp" do
    row = provider(%{"primary" => I.window(42)}, %{health: %{state: :stale, failure: :transport}})
    assert row.stale
    assert row.session.acc == [58]
    assert row.observed_at == SourceFreshness.ms(I.now())
    ended = provider(%{"primary" => I.window(42, 300, %{resets_at: DateTime.add(I.now(), -60)})})
    assert ended.stale
  end

  test "U6 durable standing applies only to unknown identity" do
    durable = %{codex: %{percent: 100, observed_at: I.now()}}
    unknown = ProviderMeterSnapshot.unknown(:codex, :app_server)
    row = block(I.inputs(%{meters: %{codex: unknown}, durable: durable})).providers |> hd()
    assert row.none and row.stale
    assert row.note == "Last known 0% left (previous boot)"
    assert row.observed_at == SourceFreshness.ms(I.now())
    loading = block(I.inputs(%{durable: durable})).providers |> hd()
    assert loading.note == "Awaiting first observation"
    refute loading.stale
  end

  test "U7 credits require an observed baseline and format float balance" do
    credit = I.window(nil, nil, %{kind: :credit, credits: %{status: :available, amount: 10.4}, remaining: 10.4})
    row = provider(%{"balance" => credit}, %{}, :deepseek)
    assert row.credits == %{pct: nil, left: "$10.40", tip: [["Prepaid credits", "$10.40 left"]]}
    assert provider(%{"balance" => %{credit | used_percent: 2.0}}, %{}, :deepseek).credits.pct == 98
    assert provider(%{"balance" => credit}).credits == nil
    mixed = provider(%{"balance" => credit, "primary" => I.window(9)}, %{}, :deepseek)
    assert mixed.credits == nil
    assert mixed.session.acc == [91]
  end

  # A prepaid credit reading without its ceiling reads as plenty of money no
  # matter how little is left, and a usage floor cannot measure the remainder
  # against anything. OpenRouter reports both, so the strip states both.
  test "an OpenRouter prepaid credit window states the remaining balance against its limit" do
    credit = I.window(22.5, nil, %{kind: :credit, credits: %{status: :available, amount: 77.5}, remaining: 77.5, limit: 100})
    row = provider(%{"credits-remaining" => credit}, %{}, :openrouter)

    assert row.credits == %{pct: 78, left: "$77.50", tip: [["Prepaid credits", "$77.50 of $100.00 left · 78% left"]]}
  end

  test "U8 U9 accounts align sorted slots and preserve failed readings" do
    snapshot = I.snapshot(:claude, %{"primary" => I.window(40), "secondary" => I.window(50)})
    accounts = %{"work" => I.account(1, 96), "personal" => %{reading: nil, observed_at: I.now()}}
    inputs = I.inputs(%{families: [:claude], meters: %{claude: snapshot}, accounts: accounts})
    row = block(inputs).providers |> hd()
    assert row.accounts == ["personal", "work"]
    assert row.session.acc == [nil, 99]
    assert row.weekly.acc == [nil, 4]
    assert row.session.reset_at == SourceFreshness.ms(DateTime.add(I.now(), 3600))
    single = block(%{inputs | accounts: Map.take(accounts, ["work"])}).providers |> hd()
    assert single.accounts == nil
    assert single.session.acc == [60]
  end

  test "U10 U12 unknown logos use mono letter and design providers lead registry extras" do
    row = provider(%{"primary" => I.window(5)}, %{}, :muse)
    assert row.logo == nil
    assert row.mono == "M"
    assert row.hue == nil
    assert Usage.order_families([:codex, :claude, :deepseek, :kimi, :muse]) == [:claude, :codex, :kimi, :deepseek, :muse]
  end

  test "#7757 APIS lists every API the daemon holds a key for" do
    credit = I.window(nil, nil, %{kind: :credit, credits: %{status: :available, amount: 10.4}, remaining: 10.4})
    window = %{used: 10_000, limit: 100_000, used_percent: 10.0, remaining: 90_000, reset_at: DateTime.add(I.now(), 3600)}

    inputs =
      I.inputs(%{
        api_keys: [:openrouter, :openrouter_management, :deepseek, :openai, :moonshot, :anthropic, :gemini],
        github: {:ok, I.quota()},
        elevenlabs: %{state: :observed, window: window},
        meters: %{openrouter: I.snapshot(:openrouter, %{"credits-remaining" => credit}), deepseek: I.snapshot(:deepseek, %{"balance" => credit})}
      })

    apis = block(inputs).apis
    assert Enum.map(apis, & &1.name) == ["GitHub", "ElevenLabs", "OpenRouter", "DeepSeek", "OpenAI", "Moonshot", "Anthropic", "Gemini"]
    assert Enum.find(apis, &(&1.name == "DeepSeek")).credits.left == "$10.40"
    # #8252: a key with no readable quota is a named, unreadable row with its reason, never a placeholder "usage" line.
    for name <- ["OpenAI", "Moonshot", "Anthropic", "Gemini"] do
      row = Enum.find(apis, &(&1.name == name))
      assert row.unreadable and row.none
      assert row.lines == nil
      assert row.note =~ "no account quota API is configured"
    end

    # #8772: rows with a shipped logo name it; the rest keep their mono letter.
    assert Map.new(apis, &{&1.name, &1.logo}) |> Map.take(["OpenRouter", "OpenAI", "Moonshot"]) == %{"OpenRouter" => "openrouter", "OpenAI" => "openai", "Moonshot" => nil}

    [_, _, openrouter] = block(%{inputs | api_keys: [:openrouter]}).apis
    assert openrouter.logo == "openrouter"
    assert openrouter.unreadable
    assert openrouter.note == "Credits need OPENROUTER_MANAGEMENT_KEY"
    assert openrouter.credits == nil
  end

  test "#7757 a configured API whose probe fails keeps an unavailable row with its age" do
    observed = DateTime.add(I.now(), -600)
    failed = I.snapshot(:deepseek, %{}, %{observed_at: observed, health: %{state: :stale, failure: :transport}})
    [_github, row] = block(I.inputs(%{api_keys: [:deepseek], meters: %{deepseek: failed}})).apis

    assert row.name == "DeepSeek"
    assert row.none and row.stale
    assert row.credits == nil
    assert row.note == "Transport error"
    assert row.observed_at == SourceFreshness.ms(observed)
  end

  test "#7757 a provider neither configured nor observed renders no MODELS row" do
    inputs = I.inputs(%{families: [:codex, :muse], meters: %{codex: I.snapshot(:codex, %{"primary" => I.window(5)})}})
    assert Enum.map(block(inputs).providers, & &1.name) == ["Codex"]
    assert Enum.map(block(%{inputs | configured: [:codex, :muse]}).providers, & &1.name) == ["Codex", "Muse"]
    durable = %{muse: %{percent: 40, observed_at: I.now()}}
    assert Enum.map(block(%{inputs | durable: durable}).providers, & &1.name) == ["Codex", "Muse"]
  end

  test "G1 budgets use core requests and gql points with integer percent" do
    row = block(I.inputs(%{github: {:ok, I.quota()}})).apis |> hd()
    assert row.icon == "github"

    assert row.lines == [
             %{tag: "core", acc: [95], reset_at: SourceFreshness.ms(DateTime.add(I.now(), 3600)), win: "1h", tip: [["Requests left", "4,736 of 5,000 · 95% left"]], hold_until: nil},
             %{tag: "gql", acc: [100], reset_at: SourceFreshness.ms(DateTime.add(I.now(), 3600)), win: "1h", tip: [["Points left", "4,998 of 5,000 · 100% left"]], hold_until: nil}
           ]
  end

  test "G1 reads the primary windows when snapshots also include operator credentials" do
    quota = I.quota(4159, 4444)
    operator = %{resource: "core", limit: 5000, remaining: 4900, used_percent: 2.0, reset_at: DateTime.add(I.now(), 1800)}
    quota = Map.put(quota, :credential_windows, %{"operator-fingerprint" => %{"core" => operator}})

    [core | _graphql] = hd(block(I.inputs(%{github: {:ok, quota}})).apis).lines

    assert core.tip == [["Requests left", "4,159 of 5,000 · 83% left"]]
    assert core.acc == [83]
  end

  test "G2 G3 unknown and unavailable meters remain distinct" do
    for {github, note} <- [{I.inputs().github, "not observed yet"}, {{:error, :unavailable}, "GitHub budget meter unavailable"}] do
      row = block(I.inputs(%{github: github})).apis |> hd()
      assert hd(row.lines).acc == [nil]
      assert hd(row.lines).reset_at == nil
      assert hd(row.lines).tip == [["Requests left", note]]
    end
  end

  test "G4 G5 floor and resource backoff hold until the later active deadline" do
    quota = I.quota(400)
    later = DateTime.add(I.now(), 7200)
    quota = %{quota | backoffs: [%{resource: "core", until: later}, %{resource: "graphql", until: later}]}
    [core, gql] = hd(block(I.inputs(%{github: {:ok, quota}})).apis).lines
    assert core.hold_until == SourceFreshness.ms(later)
    assert gql.hold_until == SourceFreshness.ms(later)
    assert length(core.tip) == 1
    no_backoff = %{quota | backoffs: []}
    assert hd(hd(block(I.inputs(%{github: {:ok, no_backoff}})).apis).lines).hold_until == SourceFreshness.ms(DateTime.add(I.now(), 3600))
    assert hd(hd(block(I.inputs(%{github: {:ok, I.quota(600)}})).apis).lines).hold_until == nil
  end

  test "E1 E2 ElevenLabs configured states and no synthetic Search" do
    assert length(block(I.inputs()).apis) == 1

    for {state, note} <- [{:unknown, "not observed yet"}, {:failed, "the API key was rejected"}] do
      [_, row] = block(I.inputs(%{elevenlabs: %{state: state, failure: :authentication}})).apis
      assert row.name == "ElevenLabs"
      assert hd(row.lines).acc == [nil]
      assert [status, period, age, freshness] = hd(row.lines).tip
      assert status == ["Status", note]
      assert period == ["Period", "character quota"]
      assert age == ["Observed age", "unknown"]
      assert freshness == ["Freshness", "unknown"]
    end

    window = %{used_percent: 10.0, remaining: 90_000, reset_at: DateTime.add(I.now(), 3600)}
    rows = block(I.inputs(%{elevenlabs: %{state: :observed, window: window}})).apis
    assert [used, left, quota, period, _age, freshness] = hd(List.last(rows).lines).tip
    assert used == ["Characters used", "unknown"]
    assert left == ["Characters left", "90.0K"]
    assert quota == ["Quota", "unknown"]
    assert period == ["Period", "character quota"]
    assert freshness == ["Freshness", "fresh"]
    assert hd(List.last(rows).lines).acc == [90.0]
    refute Enum.any?(rows, &(&1.name == "Search"))
  end

  test "L1 locked calls short circuit all reads and subscriptions" do
    assert Usage.read(:locked, meter_source: __MODULE__) == Read.locked_usage()
    assert Usage.subscribe(:locked) == :ok
    assert Map.keys(Usage.read(:locked)) |> Enum.sort() == ~w(accessible_name authentication_path reason state)
    assert Usage.block({:ok, nil}, :error, I.now()).reason == "usage_source_failed"
  end

  test "L2 P1 real facts match frozen remaining PSETS4 values and pass payload validation" do
    usage = block(I.psets4())
    fixture = File.read!(Path.expand("../../fixtures/build_home/live.json", __DIR__)) |> Jason.decode!()
    assert Enum.map(usage.providers, & &1.name) == Enum.map(fixture["usage"]["providers"], & &1["name"])

    for {row, expected} <- Enum.zip(usage.providers, fixture["usage"]["providers"]) do
      for key <- [:name, :logo, :accounts], do: assert(Map.fetch!(row, key) == expected[Atom.to_string(key)])

      for key <- [:session, :weekly], row[key] != nil do
        assert row[key].acc == expected[Atom.to_string(key)]["acc"]
        assert row[key].win == expected[Atom.to_string(key)]["win"]
      end

      if row.credits do
        assert round(row.credits.pct) == expected["credits"]["pct"]
        assert row.credits.left == expected["credits"]["left"]
      end
    end

    assert Payload.validate(Map.put(fixture, "usage", Payload.scrub(usage))) == :ok
    assert Payload.validate(Map.put(fixture, "usage", Usage.read(:locked))) == :ok
    assert Payload.validate(Map.put(fixture, "usage", Payload.scrub(Usage.block({:ok, nil}, :error, nil)))) == :ok
    encoded = Jason.encode!(usage)
    refute encoded =~ "private-generation"
    refute encoded =~ "auth_mode"
  end
end

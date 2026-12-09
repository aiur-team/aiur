defmodule AiurWeb.UsageAccountsApiControllerTest do
  use ExUnit.Case, async: false
  import Plug.Conn
  import Plug.Test

  alias Aiur.Accounts
  alias Aiur.Accounts.UsageReadings
  alias AiurWeb.Router

  @path "/api/v1/usage/accounts"
  @session_options Plug.Session.init(store: :cookie, key: "_aiur_test_key", signing_salt: "aiur-test-session")
  @access_token "sk-ant-oat01-never-in-the-snapshot"
  @api_key "sk-ant-api03-never-in-the-snapshot"
  @deepseek_key "sk-deepseek-never-in-the-snapshot"

  setup do
    Aiur.TestSupport.start_owned_endpoint!()
    UsageReadings.reset()
    home = Aiur.TestSupport.tmp_root!("aiur-usage-accounts-api")
    File.mkdir_p!(Path.join(home, ".claude"))
    previous = System.get_env("HOME")
    System.put_env("HOME", home)

    # The default Claude profile holds both identity and credentials on disk;
    # the snapshot may read the identity labels and nothing else.
    File.write!(
      Path.join(home, ".claude.json"),
      Jason.encode!(%{"primaryApiKey" => @api_key, "oauthAccount" => %{"emailAddress" => "dev@example.com", "organizationName" => "Example", "subscriptionType" => "max"}})
    )

    File.write!(Path.join(home, ".claude/.credentials.json"), Jason.encode!(%{"claudeAiOauth" => %{"accessToken" => @access_token, "refreshToken" => @access_token}}))

    # An API-key account: the key stays in the env file, the registry holds its name.
    File.mkdir_p!(Path.join(home, ".aiur"))
    File.write!(Path.join(home, ".aiur/.env"), "DEEPSEEK_API_KEY__WORK=#{@deepseek_key}\n")
    :ok = Accounts.register("deepseek", "work")

    on_exit(fn ->
      UsageReadings.reset()
      if previous, do: System.put_env("HOME", previous), else: System.delete_env("HOME")
      Aiur.TestCleanup.rm_rf!(home)
    end)

    %{home: home}
  end

  test "each configured account carries its polled usage and how fresh it is" do
    :ok = Accounts.register("claude", "work", nil)
    UsageReadings.record("claude", "default", {:ok, %{windows: [%{window: "seven_day", used_percent: 36}, %{window: "five_hour", used_percent: 50}]}}, DateTime.utc_now())

    body = get_json(@path <> "?harness=claude")

    assert %{"contract" => "aiur.usage.accounts", "contract_version" => 1, "observed_at" => observed_at} = body
    assert {:ok, _, _} = DateTime.from_iso8601(observed_at)

    assert %{"weekly_percent" => 36, "five_hour_percent" => 50, "remaining_percent" => 50, "freshness" => "fresh", "email" => "dev@example.com", "org" => "Example", "seat_tier" => "max"} =
             account(body, "claude", "default")

    assert %{"age_ms" => age_ms, "observed_at" => reading_at} = account(body, "claude", "default")
    assert is_integer(age_ms) and is_binary(reading_at)

    # Not in agent.accounts, so never polled: say so, never report 0%.
    assert %{"freshness" => "not_configured", "weekly_percent" => nil, "five_hour_percent" => nil, "remaining_percent" => nil, "age_ms" => nil} =
             account(body, "claude", "work")
  end

  test "a second profile of one login is marked with the account it duplicates", %{home: home} do
    twin = Path.join(home, "twin")
    File.mkdir_p!(twin)
    File.cp!(Path.join(home, ".claude.json"), Path.join(twin, ".claude.json"))
    :ok = Accounts.register("claude", "twin", twin)

    assert %{"duplicate_of" => "default", "freshness" => "duplicate", "fix" => "same login as default; run `aiur logout claude twin`"} =
             account(get_json(@path <> "?harness=claude"), "claude", "twin")
  end

  test "an old reading is marked stale and keeps its age, and a failed poll names its reason" do
    :ok = Accounts.register("claude", "work", nil)
    old = DateTime.add(DateTime.utc_now(), -3_600)
    UsageReadings.record("claude", "default", {:ok, %{windows: [%{window: "seven_day", used_percent: 80}]}}, old)
    UsageReadings.record("claude", "work", {:error, :no_oauth_token}, DateTime.utc_now())

    body = get_json(@path <> "?harness=claude")

    # Dispatch scores a reading this old as unknown, so a client must not read it as current.
    assert %{"freshness" => "stale", "weekly_percent" => 80, "age_ms" => age_ms} = account(body, "claude", "default")
    assert age_ms >= 3_600_000
    assert %{"freshness" => "no_oauth_token", "weekly_percent" => nil, "fix" => "not signed in; run `aiur login claude work`"} = account(body, "claude", "work")
  end

  test "without a harness filter every registered backend account is listed" do
    body = get_json(@path)
    harnesses = body["accounts"] |> Enum.map(& &1["harness"]) |> Enum.uniq()

    assert "claude" in harnesses
    assert "codex" in harnesses
    assert Enum.all?(body["accounts"], &is_binary(&1["freshness"]))
    assert get_json(@path <> "?harness=claude")["accounts"] |> Enum.all?(&(&1["harness"] == "claude"))
  end

  test "the snapshot exposes identity labels only: no credentials, keys, or profile paths", %{home: home} do
    :ok = Accounts.register("claude", "work", nil)
    UsageReadings.record("claude", "default", {:ok, %{windows: [%{window: "seven_day", used_percent: 10}]}}, DateTime.utc_now())

    response = request(:get)
    assert response.status == 200
    refute response.resp_body =~ @access_token
    refute response.resp_body =~ @api_key
    refute response.resp_body =~ @deepseek_key
    refute response.resp_body =~ home
    refute private_key?(Jason.decode!(response.resp_body))
  end

  # A field reaches HTTP only once it is listed here: a new shim or row field
  # (a token, an account uuid) must fail this test, not ship silently.
  test "rows and identities carry exactly the allowlisted fields" do
    UsageReadings.record("claude", "default", {:ok, %{windows: [%{window: "seven_day", used_percent: 10}]}}, DateTime.utc_now())
    # Claude rows also say why the probe last failed (#5747); `nil` when it has not.
    metered = ~w(name harness email org seat_tier identity weekly_percent five_hour_percent weekly_resets_at five_hour_resets_at remaining_percent freshness observed_at age_ms last_error)

    claude = account(get_json(@path <> "?harness=claude"), "claude", "default")
    assert Enum.sort(Map.keys(claude)) == Enum.sort(metered)
    assert Enum.sort(Map.keys(claude["identity"])) == ~w(email organization seatTier)

    api_key = account(get_json(@path <> "?harness=deepseek"), "deepseek", "work")
    assert Enum.sort(Map.keys(api_key)) == Enum.sort(~w(name harness identity usage remaining_percent freshness observed_at age_ms))
    # A row with no numbers always says why.
    assert %{"freshness" => "usage_unavailable", "identity" => nil, "remaining_percent" => nil} = api_key
  end

  # External clients get the same rows an operator sees in `aiur accounts --json`.
  test "rows match aiur accounts --json for the same observations" do
    UsageReadings.record("claude", "default", {:ok, %{windows: [%{window: "seven_day", used_percent: 36}, %{window: "five_hour", used_percent: 50}]}}, DateTime.utc_now())

    # age_ms is measured at read time, so it differs between the two reads.
    drop_age = fn rows -> Enum.map(rows, &Map.delete(&1, "age_ms")) end
    assert drop_age.(get_json(@path <> "?harness=claude")["accounts"]) == drop_age.(cli_rows("claude"))

    # The CLI omits freshness for an API-key row; HTTP names it.
    cli = Enum.map(cli_rows("deepseek"), &Map.put_new(&1, "freshness", "usage_unavailable"))
    assert get_json(@path <> "?harness=deepseek")["accounts"] == cli
  end

  test "is not shadowed by the issue route and forbids caching" do
    response = request(:get)
    assert response.status == 200
    assert Jason.decode!(response.resp_body)["contract"] == "aiur.usage.accounts"
    assert get_resp_header(response, "cache-control") == ["no-store"]
  end

  test "non-GET methods return 405 with GET allowed" do
    for method <- [:post, :put, :patch, :delete] do
      response = request(method)
      assert response.status == 405
      assert get_resp_header(response, "allow") == ["GET"]
    end
  end

  # Usage and identity sit behind the same dashboard auth as /api/v1/state.
  test "dashboard credentials are required and wrong credentials fail" do
    for authorization <- [nil, Plug.BasicAuth.encode_basic_auth("operator", "wrong")] do
      response = request(:get, authorization)
      assert response.status == 401
    end
  end

  test "unconfigured auth fails closed with the same boundary as state" do
    for path <- [@path, "/api/v1/state"] do
      response = session_conn(:get, path) |> put_private(:aiur_dashboard_credentials, nil) |> Router.call(Router.init([]))
      # dashboard_auth is not `required?`, so unconfigured auth challenges.
      assert response.status == 401
      assert response.halted
    end
  end

  defp cli_rows(harness) do
    output = ExUnit.CaptureIO.capture_io(fn -> :ok = Aiur.AccountsCLI.accounts(true, harness, &UsageReadings.snapshot_for_accounts/1) end)
    output |> String.split("\n", trim: true) |> hd() |> Jason.decode!()
  end

  defp account(body, harness, name), do: Enum.find(body["accounts"], &(&1["harness"] == harness and &1["name"] == name))

  defp get_json(path) do
    response = request(:get, Plug.BasicAuth.encode_basic_auth("operator", "secret"), path)
    assert response.status == 200
    Jason.decode!(response.resp_body)
  end

  defp request(method, authorization \\ Plug.BasicAuth.encode_basic_auth("operator", "secret"), path \\ @path) do
    # Plug.Parsers runs in the endpoint, ahead of the router this calls.
    connection = session_conn(method, path) |> put_private(:aiur_dashboard_credentials, {"operator", "secret"}) |> fetch_query_params()

    connection = if authorization, do: put_req_header(connection, "authorization", authorization), else: connection
    Router.call(connection, Router.init([]))
  end

  defp session_conn(method, path) do
    method
    |> conn(path)
    |> Map.put(:secret_key_base, String.duplicate("s", 64))
    |> AiurWeb.Session.call(@session_options)
    |> fetch_session()
  end

  defp private_key?(value) when is_map(value),
    do: Enum.any?(value, fn {key, item} -> key in ~w(token access_token refresh_token api_key api_key_env primaryApiKey credentials profile_dir password) or private_key?(item) end)

  defp private_key?(value) when is_list(value), do: Enum.any?(value, &private_key?/1)
  defp private_key?(_value), do: false
end

defmodule AiurWeb.Api.UsageControllerTest do
  use ExUnit.Case, async: false
  import Plug.Conn
  import Plug.Test

  alias Aiur.TestSupport.EndpointStubs
  alias Aiur.TestSupport.GroupedScopes, as: GS
  alias Aiur.Usage.CLI
  alias AiurWeb.Router
  @session_options Plug.Session.init(store: :cookie, key: "_aiur_test_key", signing_salt: "aiur-test-session")

  setup do
    Aiur.TestSupport.start_owned_endpoint!()

    records = [
      GS.claude_record(1, ticket: GS.identity(5692), run_id: "run-a", tokens: %{input: 100}),
      GS.claude_record(2, ticket: GS.identity(77), run_id: "run-a", tokens: %{input: 9_999})
    ]

    EndpointStubs.put(
      ticket_usage_opts: [
        scan_fun: fn options -> {:ok, Enum.filter(records, &(&1.position > Keyword.fetch!(options, :after)))} end,
        cells_snapshot_fun: fn -> GS.source(records) end,
        repository_fun: fn -> {:ok, {"its-everdred", "aiur"}} end
      ]
    )

    :ok
  end

  test "returns the asked ticket's usage without being shadowed by the generic issue route" do
    response = request(:get, "/api/v1/5692/usage")

    assert response.status == 200
    assert get_resp_header(response, "cache-control") == ["no-store"]
    body = Jason.decode!(response.resp_body)
    assert body["contract"] == "aiur.ticket_usage"
    assert body["contract_version"] == 1
    assert body["schema_version"] == 1
    assert body["ticket"]["identifier"] == "5692"
    assert body["totals"]["tokens"] == %{"input" => 100}
  end

  test "provider routes use the same versioned envelope as the CLI" do
    netlify = %{
      provider: :netlify,
      state: :unavailable,
      reason: :no_valid_audit_anchor,
      observed_at: DateTime.utc_now(),
      age_ms: 0,
      freshness: :unavailable,
      fields: %{credits: %{estimated_remaining: nil}}
    }

    now = DateTime.utc_now() |> DateTime.truncate(:second)
    reset = DateTime.add(now, 86_400, :second)

    opts = [
      meter_views: %{},
      github_quota: %{state: :unknown, windows: %{}},
      broker_usage: %{},
      ticket_usage: %{},
      netlify_usage: netlify,
      now: now,
      elevenlabs_api_key: "test-key",
      elevenlabs_request_fun: fn _ -> {:ok, %{status: 200, body: %{"character_count" => 15, "character_limit" => 100, "next_character_count_reset_unix" => DateTime.to_unix(reset)}}} end,
      fal_api_key: "test-key",
      fal_request_fun: fn _ -> {:ok, %{status: 200, body: %{"credits" => %{"current_balance" => 25.0, "currency" => "USD"}}}} end
    ]

    previous = Application.get_env(:aiur, :usage_read_opts)
    Application.put_env(:aiur, :usage_read_opts, opts)

    on_exit(fn ->
      if is_nil(previous), do: Application.delete_env(:aiur, :usage_read_opts), else: Application.put_env(:aiur, :usage_read_opts, previous)
    end)

    response = request(:get, "/api/v1/usage/codex")
    assert response.status == 200
    assert Jason.decode!(response.resp_body) == elem(CLI.payload("codex", opts), 1)

    summary = request(:get, "/api/v1/usage")
    assert summary.status == 200
    summary_body = Jason.decode!(summary.resp_body)
    assert summary_body == elem(CLI.payload(nil, opts), 1)
    assert summary_body["providers"]["elevenlabs"]["fields"]["actual"] == 15
    assert summary_body["providers"]["elevenlabs"]["fields"]["period"] == "character quota"
    assert summary_body["providers"]["elevenlabs"]["fields"]["reset_at"] == DateTime.to_iso8601(reset)
    assert summary_body["providers"]["fal"]["fields"]["balance"] == 25.0
    netlify_response = request(:get, "/api/v1/usage/netlify")
    assert netlify_response.status == 200
    assert Jason.decode!(netlify_response.resp_body) == elem(CLI.payload("netlify", opts), 1)
  end

  test "provider API rejects unknown providers and protects both route forms" do
    assert request(:get, "/api/v1/usage/nope").status == 404
    assert request(:get, "/api/v1/usage", nil).status == 401
  end

  test "an unknown ticket answers the documented not-found shape" do
    response = request(:get, "/api/v1/4242/usage")

    assert response.status == 404
    assert Jason.decode!(response.resp_body) == %{"error" => %{"code" => "usage_not_found", "message" => "No usage recorded for issue"}}
  end

  test "a miss behind a retired ledger prefix answers a distinct not-found code" do
    retained = [GS.claude_record(5, ticket: GS.identity(77), tokens: %{input: 1})]

    EndpointStubs.put(
      ticket_usage_opts: [
        scan_fun: fn _options -> {:ok, retained} end,
        cells_snapshot_fun: fn -> GS.source(retained) end,
        repository_fun: fn -> {:ok, {"its-everdred", "aiur"}} end
      ]
    )

    response = request(:get, "/api/v1/5692/usage")
    assert response.status == 404
    assert Jason.decode!(response.resp_body)["error"]["code"] == "usage_unresolvable"
  end

  test "a non-numeric identifier is rejected as invalid" do
    response = request(:get, "/api/v1/MT-1/usage")

    assert response.status == 422
    assert Jason.decode!(response.resp_body)["error"]["code"] == "invalid_identifier"
  end

  test "an unreadable ledger answers 503 instead of an empty report" do
    EndpointStubs.put(
      ticket_usage_opts: [
        scan_fun: fn _options -> {:error, :corrupt} end,
        cells_snapshot_fun: fn -> GS.source([]) end,
        repository_fun: fn -> {:ok, {"its-everdred", "aiur"}} end
      ]
    )

    response = request(:get, "/api/v1/5692/usage")

    assert response.status == 503
    assert Jason.decode!(response.resp_body)["error"]["code"] == "usage_unavailable"
  end

  test "non-GET methods return 405 with GET allowed" do
    for method <- [:post, :put, :patch, :delete] do
      response = request(method, "/api/v1/5692/usage")
      assert response.status == 405
      assert get_resp_header(response, "allow") == ["GET"]
    end
  end

  # Usage carries cost, so it must sit behind the same Basic Auth as /api/v1/state.
  test "dashboard credentials are required and wrong credentials fail" do
    for authorization <- [nil, Plug.BasicAuth.encode_basic_auth("operator", "wrong")] do
      response = request(:get, "/api/v1/5692/usage", authorization)
      assert response.status == 401
      refute response.resp_body =~ "totals"
    end
  end

  test "unconfigured auth fails closed with the same boundary as state" do
    for path <- ["/api/v1/5692/usage", "/api/v1/state"] do
      response = session_conn(:get, path) |> put_private(:aiur_dashboard_credentials, nil) |> Router.call(Router.init([]))
      # The test endpoint enforces auth, so an unconfigured credential challenges.
      assert response.status == 401
      assert response.halted
    end
  end

  defp request(method, path, authorization \\ Plug.BasicAuth.encode_basic_auth("operator", "secret")) do
    connection = session_conn(method, path) |> put_private(:aiur_dashboard_credentials, {"operator", "secret"})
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
end

defmodule Aiur.GitHub.TransportTest do
  use Aiur.TestSupport

  import ExUnit.CaptureLog

  alias Aiur.GitHub.{CIRecovery, Transport}

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    prev_cached_token = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "config-token")

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo"
    )

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)

      case prev_cached_token do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    :ok
  end

  test "exposes GitHub base URLs" do
    assert Transport.base_url() == "https://api.github.com"
    assert Transport.graphql_url() == "https://api.github.com/graphql"
  end

  test "parses configured owner and repo" do
    assert Transport.parse_repo() == {:ok, {"owner", "repo"}}

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo/extra"
    )

    assert Transport.parse_repo() == {:error, {:invalid_github_repo, "owner/repo/extra"}}
  end

  test "resolves token from opts, then config" do
    assert Transport.require_token(token: "opts-token") == {:ok, "opts-token"}
    assert Transport.require_token([]) == {:ok, "config-token"}

    System.delete_env("GITHUB_TOKEN")
    :persistent_term.erase(@token_cache_key)

    assert Transport.require_token([]) == {:error, :missing_github_token}
  end

  # #4556: production wrappers such as `MainWatch.bounded_requests/1` add a
  # request_fun without a token; that must still send the configured token.
  test "production-shaped opts with a request_fun resolve the configured token" do
    :persistent_term.put(@token_cache_key, "runtime-pat")
    opts = [request_fun: &Transport.default_request_fun/1, caller: "main_watch_commits"]

    assert Transport.require_token(opts) == {:ok, "runtime-pat"}
  end

  test "builds default and versioned GitHub headers" do
    assert Transport.github_headers("token", %{}) == [
             {"Authorization", "Bearer token"},
             {"Accept", "application/vnd.github+json"},
             {"X-GitHub-Api-Version", "2022-11-28"}
           ]

    assert {"X-GitHub-Api-Version", "2026-03-10"} in Transport.github_headers("token", %{api_version: "2026-03-10"})
  end

  # Anonymous reads (public CODEOWNERS, for one) route through Transport so the
  # meter sees them. Emitting `Bearer ` with no token would turn a legitimate
  # anonymous call into a 401.
  test "omits the Authorization header when there is no token" do
    for token <- [nil, ""] do
      headers = Transport.github_headers(token, %{})

      refute Enum.any?(headers, fn {name, _value} -> name == "Authorization" end)
      assert {"Accept", "application/vnd.github+json"} in headers
      assert {"X-GitHub-Api-Version", "2022-11-28"} in headers
    end
  end

  test "handles GraphQL success, GraphQL errors, and HTTP errors" do
    request_fun = fn req ->
      assert req.method == :post
      assert req.url == Transport.graphql_url()
      assert req.token == "token"
      assert req.body == %{"query" => "query", "variables" => %{"id" => "1"}}

      {:ok, %{status: 200, body: %{"data" => %{"ok" => true}}}}
    end

    assert Transport.github_graphql(request_fun, "token", "query", %{"id" => "1"}) ==
             {:ok, %{"data" => %{"ok" => true}}}

    graph_error = fn _ -> {:ok, %{status: 200, body: %{"errors" => [%{"message" => "bad"}]}}} end

    assert {:error, {:github_graphql_errors, [%{"message" => "bad"}]}} =
             Transport.github_graphql(graph_error, "token", "query", %{})

    exhausted_graph_error = fn _ ->
      {:ok,
       %{
         status: 200,
         headers: [{"x-ratelimit-remaining", "0"}, {"retry-after", "7"}],
         body: %{"errors" => [%{"message" => "rate limit exceeded"}]}
       }}
    end

    assert {:error, {:github_graphql_errors, [%{"message" => "rate limit exceeded"}]}} =
             Transport.github_graphql(exhausted_graph_error, "token", "query", %{})

    http_error = fn _ -> {:ok, %{status: 401, body: %{"message" => "Bad credentials"}}} end

    assert {:error, {:github, :auth, %{status: 401, message: "Bad credentials"}}} =
             Transport.github_graphql(http_error, "token", "query", %{})
  end

  test "logs pressure from rate-limit headers on successful GraphQL reads" do
    request_fun = fn _ ->
      {:ok,
       %{
         status: 200,
         headers: [
           {"x-ratelimit-resource", "graphql"},
           {"x-ratelimit-remaining", "499"},
           {"x-ratelimit-limit", "5000"},
           {"x-ratelimit-reset", "1785416400"}
         ],
         body: %{"data" => %{"ok" => true}}
       }}
    end

    log = capture_log(fn -> assert {:ok, %{"data" => %{"ok" => true}}} = Transport.github_graphql(request_fun, "token", "query", %{}) end)

    assert log =~ "github_rate_budget_pressure resource=graphql remaining=499 limit=5000"
  end

  test "returns GraphQL response headers for bounded provider observation" do
    request_fun = fn _request ->
      {:ok,
       %{
         status: 200,
         headers: [{"x-ratelimit-remaining", "99"}],
         body: %{"data" => %{"repository" => %{}}}
       }}
    end

    assert {:ok, %{"data" => %{"repository" => %{}}}, %{headers: headers}} =
             Transport.github_graphql_response(request_fun, "token", "query", %{})

    assert Transport.header(headers, "x-ratelimit-remaining") == "99"
  end

  test "carries and classifies a GraphQL response ceiling" do
    response = %{
      status: 200,
      private: %{aiur_response_too_large: true},
      body: ""
    }

    request_fun = fn request ->
      assert request.max_response_bytes == 32_768
      {:ok, response}
    end

    assert {:error, :github_graphql_response_too_large, ^response} =
             Transport.github_graphql_response(request_fun, "token", "query", %{}, max_response_bytes: 32_768)

    assert {:error, :github_graphql_response_too_large} =
             Transport.github_graphql(request_fun, "token", "query", %{}, max_response_bytes: 32_768)
  end

  # A price known only after the call is a receipt. The shape of a document is
  # knowable before sending, so a fan-out that has gone pathological fails here
  # rather than being found in the ranking an hour later. The ceiling is set far
  # above real traffic on purpose — see `Aiur.GitHub.GraphQLCost` — so this test
  # configures a tight one rather than shipping a document big enough to trip
  # the default.
  test "refuses to send a document that asks for more points than the ceiling" do
    Application.put_env(:aiur, :github_graphql_cost_ceiling_points, 250)
    on_exit(fn -> Application.delete_env(:aiur, :github_graphql_cost_ceiling_points) end)

    request_fun = fn _request -> flunk("an over-budget document must never reach GitHub") end

    over_budget =
      "query AiurHuge { repository { " <>
        String.duplicate("a: pullRequests(first: 100) { nodes { commits(last: 5) { nodes { commit { id } } } } } ", 100) <>
        " } }"

    log =
      capture_log(fn ->
        assert {:error, {:graphql_cost_ceiling, details}} =
                 Transport.github_graphql(request_fun, "token", over_budget, %{}, caller: :test_caller)

        assert details.points > details.ceiling_points
      end)

    assert log =~ "Github GraphQL cost ceiling: operation=AiurHuge caller=test_caller"
  end

  test "sends a document inside the ceiling untouched" do
    request_fun = fn %{body: body} ->
      assert body["query"] =~ "issues(first: 50)"
      {:ok, %{status: 200, headers: [], body: %{"data" => %{"repository" => %{}}}}}
    end

    query = "query AiurSmall { repository { issues(first: 50) { nodes { id } } } }"

    assert {:ok, %{"data" => %{"repository" => %{}}}} = Transport.github_graphql(request_fun, "token", query, %{})
  end

  test "rejects malformed HTTP-200 GraphQL envelopes" do
    for response <- [
          %{status: 200, body: "unexpected scalar"},
          %{status: 200, body: []},
          %{status: 200, body: nil},
          %{status: 200},
          %{status: 200, body: %{"errors" => "unexpected scalar"}},
          %{status: 200, body: %{"data" => %{"repository" => %{}}, "errors" => "unexpected scalar"}},
          %{status: 200, body: %{"errors" => nil}},
          %{status: 200, body: %{"errors" => %{}}},
          %{status: 200, body: %{"errors" => ["unexpected scalar"]}},
          %{status: 200, body: %{"errors" => []}}
        ] do
      request_fun = fn _request -> {:ok, response} end

      assert {:error, :invalid_graphql_response, ^response} =
               Transport.github_graphql_response(request_fun, "token", "query", %{})

      assert {:error, :invalid_graphql_response} =
               Transport.github_graphql(request_fun, "token", "query", %{})
    end
  end

  test "rejects invalid status shapes and unexpected GraphQL transport results" do
    for {result, response} <- [
          {{:ok, %{status: "200", body: %{}}}, %{status: "200", body: %{}}},
          {{:ok, %{status: nil, body: %{}}}, %{status: nil, body: %{}}},
          {{:ok, %{status: 700, body: %{}}}, %{status: 700, body: %{}}},
          {{:ok, %{}}, %{}},
          {{:ok, "unexpected"}, nil},
          {:unexpected, nil}
        ] do
      request_fun = fn _request -> result end

      assert {:error, :invalid_graphql_response, ^response} =
               Transport.github_graphql_response(request_fun, "token", "query", %{})

      assert {:error, :invalid_graphql_response} =
               Transport.github_graphql(request_fun, "token", "query", %{})
    end
  end

  test "fetch_json_list refuses a next link" do
    request_fun = fn _ ->
      {:ok, %{status: 200, body: [%{"id" => 1}], headers: [{"Link", ~s(<https://api.github.com/x?page=2>; rel="next")}]}}
    end

    assert {:error, :pagination_unexpected} = Transport.fetch_json_list(request_fun, "token", "https://api.github.com/x")
  end

  test "fetches JSON lists and classifies failures" do
    ok = fn %{method: :get, url: "https://example.test", token: "token"} ->
      {:ok, %{status: 200, body: [%{"name" => "file"}]}}
    end

    assert Transport.fetch_json_list(ok, "token", "https://example.test") ==
             {:ok, [%{"name" => "file"}]}

    failed = fn _ -> {:error, :timeout} end

    assert Transport.fetch_json_list(failed, "token", "https://example.test") ==
             {:error, {:github, :timeout, %{reason: :timeout}}}
  end

  test "a stray Finch response entry becomes a named transport error, not a crash" do
    assert {:error, {:finch_stray_response, :status}} =
             Transport.off_process_request(%{}, fn ->
               :erlang.error({:case_clause, {:status, make_ref(), 200}})
             end)

    assert {:github, :transport, %{reason: {:finch_stray_response, :status}}} =
             Aiur.GitHub.Errors.classify_transport_reason({:finch_stray_response, :status})
  end

  test "kills the request worker when its caller exits" do
    test_pid = self()

    caller =
      spawn(fn ->
        Transport.off_process_request(%{}, fn ->
          send(test_pid, {:request_worker_started, self()})
          Process.sleep(:infinity)
        end)
      end)

    assert_receive {:request_worker_started, worker}, 2_000
    monitor_ref = Process.monitor(worker)
    Process.exit(caller, :kill)

    assert_receive {:DOWN, ^monitor_ref, :process, ^worker, _reason}, 2_000
  end

  test "reads headers case-insensitively and parses pagination and poll interval" do
    headers = [
      {"Link", ~s(<https://api.github.com/page/2>; rel="next")},
      {"X-Poll-Interval", "15"}
    ]

    assert Transport.header(headers, "link") =~ "/page/2"
    assert Transport.parse_next_page_url(headers) == "https://api.github.com/page/2"
    assert Transport.poll_interval(headers) == 15
    assert Transport.poll_interval([]) == 60
    assert Transport.header(%{"etag" => ["abc"]}, "ETag") == "abc"
    assert Transport.header(nil, "etag") == nil
  end

  test "conditionally puts query params" do
    assert Transport.maybe_put_query(%{}, "since", nil) == %{}
    assert Transport.maybe_put_query(%{}, "since", "now") == %{"since" => "now"}
  end

  describe "conditional reads" do
    @transport_test_options_key :github_transport_test_options

    setup do
      prev = Application.get_env(:aiur, @transport_test_options_key)
      Application.put_env(:aiur, @transport_test_options_key, plug: {Req.Test, __MODULE__})

      on_exit(fn ->
        case prev do
          nil -> Application.delete_env(:aiur, @transport_test_options_key)
          value -> Application.put_env(:aiur, @transport_test_options_key, value)
        end
      end)

      :ok
    end

    test "default_request_fun sends a cached etag as an If-None-Match request header" do
      test_pid = self()

      Req.Test.stub(__MODULE__, fn conn ->
        send(test_pid, {:if_none_match, Plug.Conn.get_req_header(conn, "if-none-match")})
        Req.Test.json(conn, [])
      end)

      assert {:ok, _response} =
               Transport.default_request_fun(%{
                 method: :get,
                 url: "https://api.github.com/repos/owner/repo/issues",
                 token: "token",
                 etag: "W/\"abc123\""
               })

      assert_receive {:if_none_match, ["W/\"abc123\""]}, 1000
    end

    # #6154: ConflictUpdate's update-branch is a PUT; without a :put clause it crashed the landing-watch poll.
    test "CIRecovery.update_branch sends a PUT through the real transport" do
      test_pid = self()

      Req.Test.stub(__MODULE__, fn conn ->
        {:ok, body, conn} = Plug.Conn.read_body(conn)
        send(test_pid, {:update_branch, conn.method, conn.request_path, Jason.decode!(body)})
        conn |> Plug.Conn.put_status(202) |> Req.Test.json(%{"message" => "Updating pull request branch."})
      end)

      assert {:ok, %{"message" => "Updating pull request branch."}} =
               CIRecovery.update_branch(5506, "head-sha", token: "token", caller: "landing_watch_conflict_update")

      assert_receive {:update_branch, "PUT", "/repos/owner/repo/pulls/5506/update-branch", %{"expected_head_sha" => "head-sha"}}, 1000
    end

    test "a crash inside default_request_fun does not carry the request credential" do
      log =
        capture_log(fn ->
          task = start_supervised!({Task, fn -> Transport.default_request_fun(%{method: :head, url: "https://api.github.com/repos/owner/repo", token: "secret-credential"}) end})
          ref = Process.monitor(task)

          assert_receive {:DOWN, ^ref, :process, ^task, {:function_clause, [{Transport, :do_request, [request], _location} | _]} = reason}, 1000
          assert request.url == "https://api.github.com/repos/owner/repo"
          Aiur.TestSupport.refute_leak(reason, "secret-credential")
        end)

      assert log =~ "do_request"
      refute log =~ "secret-credential"
    end

    test "default_request_fun omits If-None-Match when no etag is cached" do
      test_pid = self()

      Req.Test.stub(__MODULE__, fn conn ->
        send(test_pid, {:if_none_match, Plug.Conn.get_req_header(conn, "if-none-match")})
        Req.Test.json(conn, [])
      end)

      assert {:ok, _response} =
               Transport.default_request_fun(%{
                 method: :get,
                 url: "https://api.github.com/repos/owner/repo/issues",
                 token: "token"
               })

      assert_receive {:if_none_match, []}, 1000
    end
  end

  describe "fetch_json_list_conditional/4" do
    test "returns the body and the response etag on 200" do
      request_fun = fn request ->
        assert request.etag == "etag-old"
        {:ok, %{status: 200, headers: [{"etag", "etag-new"}], body: [%{"id" => 1}]}}
      end

      assert {:ok, [%{"id" => 1}], "etag-new"} =
               Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", "etag-old")
    end

    test "keeps the cached etag on 200 when the response omits one" do
      request_fun = fn _request -> {:ok, %{status: 200, headers: [], body: []}} end

      assert {:ok, [], "etag-old"} =
               Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", "etag-old")
    end

    test "returns :not_modified with the retained etag on 304" do
      request_fun = fn request ->
        assert request.etag == "etag-old"
        {:ok, %{status: 304, headers: [], body: ""}}
      end

      assert {:not_modified, "etag-old"} =
               Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", "etag-old")
    end

    test "omits the etag field entirely when no etag is cached" do
      request_fun = fn request ->
        refute Map.has_key?(request, :etag)
        {:ok, %{status: 200, headers: [], body: []}}
      end

      assert {:ok, [], nil} = Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", nil)
    end

    test "classifies a non-2xx status as an error" do
      request_fun = fn _request -> {:ok, %{status: 403, headers: [], body: %{"message" => "forbidden"}}} end

      assert {:error, _reason} =
               Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", "etag-old")
    end

    # #2330: this helper answers one page, so a response pointing at a next page
    # must be refused — a page-1 validator cannot answer a multi-page question,
    # and a caller handed this list would trust a partial answer.
    test "refuses a 200 that points at a next page" do
      request_fun = fn _request ->
        next = ~s(<https://api.github.com/x?per_page=100&page=2>; rel="next")
        {:ok, %{status: 200, headers: [{"etag", "etag-new"}, {"link", next}], body: [%{"id" => 1}]}}
      end

      assert {:error, :pagination_unexpected} =
               Transport.fetch_json_list_conditional(request_fun, "token", "https://api.github.com/x", "etag-old")
    end
  end
end

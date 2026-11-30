defmodule Aiur.LandingWatch.FlakeRecorderTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch.FlakeRecorder
  alias Aiur.LandingWatch.RunnerDegradation

  test "degraded runner fixture with multiple timeouts and partition kill is not a flake candidate" do
    fixture = """
    1) test first unrelated test (Example.OneTest)
       ** (ExUnit.TimeoutError) test timed out after 60000ms
    2) test second unrelated test (Example.TwoTest)
       ** (ExUnit.TimeoutError) test timed out after 60000ms
    Error: coverage partition 3 killed at 20m time bound
    """

    jobs = [
      %{"name" => "test", "id" => 1, "conclusion" => "failure"},
      %{"name" => "coverage (3/4)", "id" => 2, "conclusion" => "failure"}
    ]

    assert RunnerDegradation.degraded?(jobs,
             job_log_fun: fn
               %{"id" => 1}, _opts -> {:ok, fixture}
               %{"id" => 2}, _opts -> {:ok, fixture}
             end
           )
  end

  test "creates a labeled identity issue and emits the same evidence durably" do
    parent = self()
    journal = temp_path("flake-create")

    failure = %{
      module: "ExampleTest",
      name: "sometimes fails",
      job: "test",
      excerpt: "assertion failed at test/example_test.exs:12",
      cascade_modules: ["OtherTest"]
    }

    run = %{"id" => 804}

    request = fn
      %{method: :get, caller: caller} when caller in ["ticket_intake_open_issues", "ticket_intake_closed_issues"] ->
        {:ok, %{status: 200, body: []}}

      %{method: :get, url: url} ->
        parsed = URI.parse(url)
        query = URI.decode_query(parsed.query || "")

        if parsed.path == "/search/issues" and query["per_page"] == "100" and
             query["q"] =~ "repo:test-org/test-repo is:issue is:open in:title,body" and
             query["q"] =~ "ExampleTest" and query["q"] =~ "sometimes fails" and
             not Map.has_key?(query, "labels") do
          {:ok, %{status: 200, body: %{"items" => []}}}
        else
          flunk("expected bounded identity search, got #{url}")
        end

      %{method: :post, url: url, body: body} ->
        if String.contains?(url, "/issues/") do
          flunk("unexpected POST #{url}")
        else
          send(parent, {:created, body})
          {:ok, %{status: 201, body: %{"number" => 992}}}
        end
    end

    alert = fn topic, opts ->
      send(parent, {:alert, topic, opts})
      :ok
    end

    assert :ok =
             FlakeRecorder.record(failure, run, [17, 24],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               alert_emitter: alert
             )

    assert_received {:created, body}
    assert body["title"] == "Flaky test: ExampleTest :: sometimes fails"
    assert body["labels"] == ["bug", "needs-triage", "agent:parked", "flake"]
    assert body["body"] =~ "Run ID: 804"
    assert body["body"] =~ "Job: test"
    assert body["body"] =~ "Failing test: ExampleTest :: sometimes fails"
    assert body["body"] =~ "Likely cascade modules (not quarantined): OtherTest"
    assert body["body"] =~ "Error excerpt: assertion failed"

    assert body["body"] =~
             "PRs that passed this test in another merge group containing the PR: #17, #24"

    assert_received {:alert, "system.pr.landing.flake_recorded", alert_opts}
    assert Keyword.fetch!(alert_opts, :durable)
    assert body["body"] =~ "<!--"

    assert String.contains?(
             body["body"],
             "\n\n" <> Keyword.fetch!(alert_opts, :exchange_payload)["flake_evidence"] <> "\n\n"
           )

    # A quarantined run without the variable reports 0 tests; the fixer must know how to run it.
    assert body["body"] =~ "`AIUR_RUN_QUARANTINED=1`"
    File.rm(journal)
  end

  test "comments on an existing identity issue and keeps the evidence intact" do
    parent = self()
    journal = temp_path("flake-comment")
    identity = "ExampleTest :: retries"

    marker =
      "<!-- aiur-flake-key: #{Base.encode16(:crypto.hash(:sha256, identity), case: :lower)} -->"

    existing = %{
      "number" => 301,
      "body" => marker <> "\n\nold evidence",
      "labels" => [%{"name" => "bug"}, %{"name" => "agent:in-progress"}]
    }

    failure = %{
      module: "ExampleTest",
      name: "retries",
      job: "unit tests",
      excerpt: "runner exited early"
    }

    request = fn
      %{method: :get, url: url} ->
        parsed = URI.parse(url)
        query = URI.decode_query(parsed.query || "")

        if parsed.path == "/search/issues" and query["per_page"] == "100" and
             query["q"] =~ "repo:test-org/test-repo is:issue is:open" and
             query["q"] =~ "ExampleTest" and query["q"] =~ "retries" and
             not Map.has_key?(query, "labels") do
          {:ok, %{status: 200, body: %{"items" => [existing], "total_count" => 1}}}
        else
          flunk("expected bounded identity search, got #{url}")
        end

      %{
        method: :post,
        url: "https://api.github.com/repos/test-org/test-repo/issues/301/labels",
        body: %{"labels" => ["flake"]}
      } ->
        send(parent, {:flake_label_added, ["flake"]})
        {:ok, %{status: 200, body: [%{"name" => "flake"}]}}

      %{
        method: :post,
        url: "https://api.github.com/repos/test-org/test-repo/issues/301/comments",
        body: body
      } ->
        send(parent, {:comment, body["body"]})
        {:ok, %{status: 201, body: %{}}}

      %{method: :post, url: url} ->
        flunk("unexpected POST #{url}")
    end

    assert :ok =
             FlakeRecorder.record(failure, %{"id" => 805}, [17],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               alert_emitter: fn _, _ -> :ok end
             )

    assert_received {:comment, body}
    assert_received {:flake_label_added, ["flake"]}
    assert body =~ "Run ID: 805"
    assert body =~ "Job: unit tests"
    assert body =~ "Failing test: ExampleTest :: retries"
    assert body =~ "Error excerpt: runner exited early"
    assert body =~ "#17"
    File.rm(journal)
  end

  test "deduplicates a hand-filed open issue by identity in its title" do
    parent = self()
    journal = temp_path("flake-hand-filed")
    failure = %{module: "ExampleTest", name: "retries", job: "unit tests", excerpt: "failed"}

    request = fn
      %{method: :get, url: url} ->
        query = URI.decode_query(URI.parse(url).query || "")
        assert query["q"] =~ "is:open"

        {:ok,
         %{
           status: 200,
           body: %{
             "items" => [
               %{
                 "number" => 302,
                 "title" => "Flaky test: ExampleTest :: retries",
                 "body" => "hand filed"
               }
             ]
           }
         }}

      %{method: :post, url: url, body: body} ->
        cond do
          String.ends_with?(url, "/issues/302/labels") ->
            {:ok, %{status: 200, body: []}}

          String.ends_with?(url, "/issues/302/comments") ->
            send(parent, {:commented, body["body"]})
            {:ok, %{status: 201, body: %{}}}

          true ->
            flunk("unexpected POST #{url}")
        end
    end

    assert :ok =
             FlakeRecorder.record(failure, %{"id" => 806}, [],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               alert_emitter: fn _, _ -> :ok end
             )

    assert_received {:commented, evidence}
    assert evidence =~ "Run ID: 806"
    File.rm(journal)
  end

  # 2026-10-17: issues #4887..#4897 were filed but every flake_recorded publish came back
  # {:publication_failed, :filtered} because the new issue was untracked, so no quarantine PR opened.
  test "a newly filed issue still reaches the quarantine step through the real alert publisher" do
    parent = self()
    journal = temp_path("flake-real-alert")

    request = fn
      %{method: :get, caller: caller} when caller in ["ticket_intake_open_issues", "ticket_intake_closed_issues"] -> {:ok, %{status: 200, body: []}}
      %{method: :get} -> {:ok, %{status: 200, body: %{"items" => []}}}
      %{method: :post} -> {:ok, %{status: 201, body: %{"number" => 987_654_321}}}
    end

    failure = %{
      module: "Aiur.Claude.Repl.ReaperTest",
      name: "stop_session/1 reports cleanup unknown while the process group remains alive",
      job: "coverage (2/4)",
      excerpt: ""
    }

    assert :ok =
             FlakeRecorder.record(failure, %{"id" => 39_136_290_707}, [],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               issue_recorded_fun: fn ticket ->
                 send(parent, {:ticket, ticket})
                 :ok
               end
             )

    assert_received {:ticket, 987_654_321}
    File.rm(journal)
  end

  test "comments on the real-shaped hand-filed open flake when its test.skip exists on base" do
    parent = self()
    journal = temp_path("flake-browser-duplicate")

    failure = %{
      module: "BrowserSpec",
      name: "src/browser/tests/streamdeck-emulator-modes-paging.browser.spec.mjs :: an active dial drag commits its final value after a LiveView patch :: 187",
      job: "browser smoke 5/9",
      excerpt: ""
    }

    request = fn
      %{method: :get, url: "https://api.github.com/repos/test-org/test-repo/contents/src/browser/tests/streamdeck-emulator-modes-paging.browser.spec.mjs?ref=main"} ->
        send(parent, :base_spec_read)
        source = "// Quarantined: owner #7020\ntest.skip('an active dial drag commits its final value after a LiveView patch', async () => {})"
        {:ok, %{status: 200, body: %{"encoding" => "base64", "content" => Base.encode64(source)}}}

      %{method: :get, url: "https://api.github.com/repos/test-org/test-repo/issues/7020"} ->
        {:ok, %{status: 200, body: %{"state" => "open", "labels" => [%{"name" => "flake"}]}}}

      %{method: :get, url: url} ->
        query = URI.decode_query(URI.parse(url).query || "")
        assert query["q"] =~ "is:open"
        {:ok, %{status: 200, body: %{"items" => [%{"number" => 7020, "title" => "Flake: streamdeck dial drag (modes-paging spec:187)", "body" => "hand-filed issue"}]}}}

      %{method: :post, url: url, body: %{"labels" => ["flake"]}} ->
        if String.ends_with?(url, "/issues/7020/labels"), do: {:ok, %{status: 200, body: []}}, else: flunk("unexpected label update #{url}")

      %{method: :post, url: url, body: body} ->
        if String.ends_with?(url, "/issues/7020/comments") do
          send(parent, {:commented, body["body"]})
          {:ok, %{status: 201, body: %{}}}
        else
          flunk("duplicate must not create a new issue or mutate labels: #{url}")
        end
    end

    assert :ok = FlakeRecorder.record(failure, %{"id" => 40_735_796_217}, [], token: "test-gh-token", request_fun: request, journal_path: journal, alert_emitter: fn _, _ -> :ok end)
    assert_received :base_spec_read
    assert_received {:commented, comment}
    assert comment =~ "Run ID: 40735796217"
    assert comment =~ "No error excerpt was available"
    File.rm(journal)
  end

  test "does not create another ticket when a matching browser test is already skipped" do
    parent = self()
    journal = temp_path("flake-browser-skipped")
    failure = %{module: "BrowserSpec", name: "src/browser/tests/example.spec.mjs :: skips only this test :: 187", job: "browser", excerpt: "failed"}

    request = fn
      %{method: :get} -> {:ok, %{status: 200, body: %{"items" => []}}}
      request -> flunk("unexpected request #{inspect(request)}")
    end

    assert :ok =
             FlakeRecorder.record(failure, %{"id" => 40_735_796_217}, [],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               browser_spec_source_fun: fn _spec, _opts -> {:ok, "test.skip('skips only this test', async () => {})"} end,
               issue_recorded_fun: fn ticket ->
                 send(parent, {:issue_recorded, ticket})
                 :ok
               end,
               alert_emitter: fn _, _ -> flunk("existing skip must not publish a new flake") end
             )

    assert_received {:issue_recorded, :already_quarantined}
    File.rm(journal)
  end

  test "does not comment on a closed issue named by a browser quarantine marker" do
    parent = self()
    journal = temp_path("flake-browser-closed-owner")
    failure = %{module: "BrowserSpec", name: "src/browser/tests/example.spec.mjs :: skips only this test :: 187", job: "browser", excerpt: "failed"}

    request = fn
      %{method: :get, url: "https://api.github.com/repos/test-org/test-repo/contents/src/browser/tests/example.spec.mjs?ref=main"} ->
        source = "// Quarantined: owner #7020\ntest.skip('skips only this test', async () => {})"
        {:ok, %{status: 200, body: %{"encoding" => "base64", "content" => Base.encode64(source)}}}

      %{method: :get, url: "https://api.github.com/repos/test-org/test-repo/issues/7020"} ->
        {:ok, %{status: 200, body: %{"state" => "closed", "labels" => [%{"name" => "flake"}]}}}

      %{method: :get, url: url} ->
        query = URI.decode_query(URI.parse(url).query || "")
        assert query["q"] =~ "is:open"
        {:ok, %{status: 200, body: %{"items" => []}}}

      request ->
        flunk("closed owner ticket must not be changed or duplicated: #{inspect(request)}")
    end

    assert :ok =
             FlakeRecorder.record(failure, %{"id" => 40_735_796_217}, [],
               token: "test-gh-token",
               request_fun: request,
               journal_path: journal,
               issue_recorded_fun: fn ticket ->
                 send(parent, {:issue_recorded, ticket})
                 :ok
               end
             )

    assert_received {:issue_recorded, :already_quarantined}
    refute_received {:commented, _}
    File.rm(journal)
  end

  defp temp_path(prefix),
    do: Path.join(System.tmp_dir!(), "#{prefix}-#{System.unique_integer([:positive])}.json")
end

defmodule Aiur.GitHub.PullRequestsTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.PullRequests

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    prev_cached_token = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)

      case prev_cached_token do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo"
    )

    :ok
  end

  describe "fetch_pull_request_changed_paths/2" do
    test "returns filenames from files endpoint" do
      files = [
        %{"filename" => "lib/foo.ex", "status" => "modified"},
        %{"filename" => "test/foo_test.exs", "status" => "added"}
      ]

      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/pulls/42/files"
        {:ok, %{status: 200, body: files, headers: []}}
      end

      assert {:ok, ["lib/foo.ex", "test/foo_test.exs"]} =
               PullRequests.fetch_pull_request_changed_paths(42, request_fun: request_fun, freshness: :strict)
    end
  end

  test "returns all 150 changed paths across pages" do
    paths = for id <- 1..150, do: "lib/file_#{id}.ex"

    request_fun = fn %{url: url, caller: "pull_request_changed_paths"} ->
      if String.contains?(url, "page=2") do
        {:ok, %{status: 200, body: Enum.map(Enum.drop(paths, 100), &%{"filename" => &1})}}
      else
        {:ok, %{status: 200, body: Enum.map(Enum.take(paths, 100), &%{"filename" => &1}), headers: [{"link", ~s(<#{url}&page=2>; rel="next")}]}}
      end
    end

    assert {:ok, ^paths} = PullRequests.fetch_pull_request_changed_paths(42, request_fun: request_fun, freshness: :strict)
  end

  test "returns a later-page error without partial changed paths" do
    request_fun = fn %{url: url} ->
      if String.contains?(url, "page=2") do
        {:error, :timeout}
      else
        {:ok, %{status: 200, body: [%{"filename" => "lib/foo.ex"}], headers: [{"link", ~s(<#{url}&page=2>; rel="next")}]}}
      end
    end

    assert {:error, {:github, :timeout, %{reason: :timeout}}} = PullRequests.fetch_pull_request_changed_paths(42, request_fun: request_fun, freshness: :strict)
  end

  test "returns review comments from every page" do
    request_fun = fn %{url: url, caller: "pull_request_review_comments"} ->
      if String.contains?(url, "page=2") do
        {:ok, %{status: 200, body: [%{"id" => 2}]}}
      else
        {:ok, %{status: 200, body: [%{"id" => 1}], headers: [{"link", ~s(<#{url}&page=2>; rel="next")}]}}
      end
    end

    assert {:ok, [%{"id" => 1}, %{"id" => 2}]} = PullRequests.fetch_pull_request_review_comments(42, request_fun: request_fun)
  end

  describe "fetch_classified_pr_reviews/2" do
    test "strictly revalidates the formal review list and classifies its author" do
      repo_root = Aiur.TestSupport.tmp_root!("formal-reviews-codeowners")
      codeowners = Path.join(repo_root, ".github/CODEOWNERS")
      File.mkdir_p!(Path.dirname(codeowners))
      File.write!(codeowners, "* @owner\n")
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(repo_root) end)

      review = %{
        "id" => 92_794,
        "state" => "CHANGES_REQUESTED",
        "body" => "Please fix the failure path",
        "submitted_at" => "2026-09-28T12:00:00Z",
        "user" => %{"login" => "owner"}
      }

      outsider = %{review | "id" => 92_795, "user" => %{"login" => "guest"}}

      request_fun = fn req ->
        assert req.url =~ "/repos/owner/repo/pulls/92794/reviews?per_page=100"
        send(self(), {:review_request, Map.get(req, :etag)})

        case Map.get(req, :etag) do
          nil -> {:ok, %{status: 200, body: [review, outsider], headers: [{"etag", ~s("review-etag")}]}}
          ~s("review-etag") -> {:ok, %{status: 304, headers: [{"etag", ~s("review-etag")}]}}
        end
      end

      opts = [request_fun: request_fun, repo_root: repo_root]

      assert {:ok, [%{authoritative: true}, %{authoritative: false}]} =
               PullRequests.fetch_classified_pr_reviews(92_794, opts)

      assert_receive {:review_request, nil}, 1000

      assert {:ok, [%{authoritative: true}, %{authoritative: false}]} =
               PullRequests.fetch_classified_pr_reviews(92_794, opts)

      assert_receive {:review_request, ~s("review-etag")}, 1000
    end
  end

  describe "fetch_compare_files/3" do
    test "returns content-sensitive {filename, sha} fingerprints from the compare endpoint" do
      body = %{
        "status" => "ahead",
        "ahead_by" => 2,
        "behind_by" => 0,
        "files" => [
          %{"filename" => "lib/foo.ex", "status" => "modified", "sha" => "blob-sha-1"},
          %{"filename" => "test/foo_test.exs", "status" => "added", "sha" => "blob-sha-2"}
        ]
      }

      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/compare/base-sha...head-sha"
        {:ok, %{status: 200, body: body, headers: []}}
      end

      assert {:ok, [{"lib/foo.ex", "blob-sha-1"}, {"test/foo_test.exs", "blob-sha-2"}]} =
               PullRequests.fetch_compare_files("base-sha", "head-sha", request_fun: request_fun)
    end

    test "returns an empty fingerprint list when nothing changed" do
      request_fun = fn _ -> {:ok, %{status: 200, body: %{"files" => []}, headers: []}} end

      assert {:ok, []} = PullRequests.fetch_compare_files("base-sha", "head-sha", request_fun: request_fun)
    end

    test "drops entries that carry no filename or sha" do
      body = %{
        "files" => [
          %{"filename" => "lib/foo.ex", "status" => "modified", "sha" => "blob-sha-1"},
          %{"status" => "removed"},
          %{"filename" => "lib/bar.ex"}
        ]
      }

      request_fun = fn _ -> {:ok, %{status: 200, body: body, headers: []}} end

      assert {:ok, [{"lib/foo.ex", "blob-sha-1"}]} =
               PullRequests.fetch_compare_files("base-sha", "head-sha", request_fun: request_fun)
    end

    test "surfaces a GitHub API error" do
      request_fun = fn _ -> {:ok, %{status: 404, body: %{}}} end

      assert {:error, {:github, :http, %{status: 404}}} =
               PullRequests.fetch_compare_files("base-sha", "head-sha", request_fun: request_fun)
    end

    test "surfaces a transport error" do
      request_fun = fn _ -> {:error, :timeout} end

      assert {:error, {:github, :timeout, %{reason: :timeout}}} =
               PullRequests.fetch_compare_files("base-sha", "head-sha", request_fun: request_fun)
    end
  end

  describe "fetch_pull_request_head_ref/2" do
    test "returns head ref from PR response" do
      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/pulls/10"
        {:ok, %{status: 200, body: %{"head" => %{"ref" => "aiur/10"}}}}
      end

      assert {:ok, "aiur/10"} =
               PullRequests.fetch_pull_request_head_ref(10, request_fun: request_fun)
    end

    test "returns :head_ref_missing when head ref absent from body" do
      request_fun = fn _ -> {:ok, %{status: 200, body: %{"head" => %{}}}} end
      assert {:error, :head_ref_missing} = PullRequests.fetch_pull_request_head_ref(1, request_fun: request_fun)
    end
  end

  describe "fetch_pull_request_was_draft/2" do
    # #2707: classifies a PR a poll first sees ready. Only a `ready_for_review`
    # event proves it was a draft; a PR opened ready has none.
    test "answers true when the issue events hold a ready_for_review event" do
      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/issues/10/events?per_page=100"
        {:ok, %{status: 200, body: [%{"event" => "labeled"}, %{"event" => "ready_for_review"}]}}
      end

      assert {:ok, true} = PullRequests.fetch_pull_request_was_draft(10, request_fun: request_fun)
    end

    test "answers false for a short history with no ready_for_review event" do
      request_fun = fn _request -> {:ok, %{status: 200, body: [%{"event" => "labeled"}]}} end
      assert {:ok, false} = PullRequests.fetch_pull_request_was_draft(10, request_fun: request_fun)
    end

    test "answers true for a full page it cannot see past" do
      events = List.duplicate(%{"event" => "labeled"}, 100)
      request_fun = fn _request -> {:ok, %{status: 200, body: events}} end
      assert {:ok, true} = PullRequests.fetch_pull_request_was_draft(10, request_fun: request_fun)
    end

    test "returns an error for a failed read" do
      request_fun = fn _request -> {:ok, %{status: 502, body: %{}}} end
      assert {:error, _reason} = PullRequests.fetch_pull_request_was_draft(10, request_fun: request_fun)
    end
  end

  describe "fetch_pull_request_head_ref_conditional/2" do
    # #2352 row 5: the `/pulls/{n}` read had no validator at all. This variant
    # gives the read an ETag path so an unchanged PR is a 304 instead of a
    # full-price re-read.
    test "returns the head ref and the response ETag on a 200" do
      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/pulls/10"
        {:ok, %{status: 200, body: %{"head" => %{"ref" => "aiur/10"}}, headers: [{"etag", ~s("v1")}]}}
      end

      assert {:ok, "aiur/10", ~s("v1")} =
               PullRequests.fetch_pull_request_head_ref_conditional(10, request_fun: request_fun)
    end

    test "sends If-None-Match and returns :not_modified on a 304" do
      parent = self()

      request_fun = fn request ->
        send(parent, {:requested, request})
        {:ok, %{status: 304, headers: [{"etag", ~s("v2")}]}}
      end

      assert {:not_modified, ~s("v2")} =
               PullRequests.fetch_pull_request_head_ref_conditional(10,
                 request_fun: request_fun,
                 etag: ~s("v1")
               )

      assert_receive {:requested, request}, 1000
      assert request.etag == ~s("v1")
    end
  end

  describe "fetch_open_pull_request_conditional/2" do
    test "returns the open PR and the response ETag on a 200" do
      request_fun = fn %{method: :get, url: url} ->
        assert url =~ "/pulls/77"

        {:ok,
         %{
           status: 200,
           body: %{"number" => 77, "state" => "open", "head" => %{"ref" => "feature/login"}},
           headers: [{"etag", ~s("v1")}]
         }}
      end

      assert {:ok, %{"number" => 77, "head" => %{"ref" => "feature/login"}}, ~s("v1")} =
               PullRequests.fetch_open_pull_request_conditional(77, request_fun: request_fun)
    end

    test "sends If-None-Match and returns :not_modified on a 304" do
      parent = self()

      request_fun = fn request ->
        send(parent, {:requested, request})
        {:ok, %{status: 304, headers: [{"etag", ~s("v2")}]}}
      end

      assert {:not_modified, ~s("v2")} =
               PullRequests.fetch_open_pull_request_conditional(77,
                 request_fun: request_fun,
                 etag: ~s("v1")
               )

      assert_receive {:requested, request}, 1000
      assert request.etag == ~s("v1")
    end

    test "answers {:ok, nil, nil} on a 404, matching the non-PR fallthrough" do
      request_fun = fn _ -> {:ok, %{status: 404}} end
      assert {:ok, nil, nil} = PullRequests.fetch_open_pull_request_conditional(55, request_fun: request_fun)
    end

    test "answers {:ok, nil, etag} for a closed/merged PR, carrying the validator" do
      request_fun = fn _ ->
        {:ok, %{status: 200, body: %{"number" => 9, "state" => "closed", "head" => %{"ref" => "x"}}, headers: [{"etag", ~s("v1")}]}}
      end

      assert {:ok, nil, ~s("v1")} = PullRequests.fetch_open_pull_request_conditional(9, request_fun: request_fun)
    end
  end

  describe "ensure_base_branch/3" do
    test "leaves a correctly targeted pull request unchanged" do
      request_fun = fn _request -> flunk("a matching base must not call GitHub") end

      pr = %{
        "number" => 42,
        "draft" => true,
        "base" => %{"ref" => "main"}
      }

      assert {:ok, :unchanged} =
               PullRequests.ensure_base_branch(pr, "main", request_fun: request_fun)
    end

    test "repairs only the base of a pre-existing draft pull request" do
      request_fun = fn %{method: :patch, url: url, body: body} ->
        assert String.ends_with?(url, "/repos/owner/repo/pulls/1144")
        assert body == %{"base" => "main"}

        {:ok,
         %{
           status: 200,
           body: %{
             "number" => 1144,
             "draft" => true,
             "base" => %{"ref" => "main"},
             "head" => %{"sha" => "confirmed-head"}
           }
         }}
      end

      pr = %{
        "number" => 1144,
        "draft" => true,
        "base" => %{"ref" => "v2"}
      }

      assert {:ok, {:repaired, "confirmed-head"}} =
               PullRequests.ensure_base_branch(pr, "main",
                 request_fun: request_fun,
                 before_base_repair_fun: fn -> :ok end
               )
    end

    test "does not mutate GitHub when the pre-repair journal fails" do
      request_fun = fn _request -> flunk("PATCH must not run without a durable journal") end

      pr = %{
        "number" => 1144,
        "draft" => true,
        "base" => %{"ref" => "v2"}
      }

      assert {:error,
              {:pull_request_base_repair_failed,
               %{
                 repair_journaled: false,
                 reason: {:base_repair_journal_failed, :disk_full}
               }}} =
               PullRequests.ensure_base_branch(pr, "main",
                 request_fun: request_fun,
                 before_base_repair_fun: fn -> {:error, :disk_full} end
               )
    end

    test "returns observed and expected bases when repair fails" do
      request_fun = fn %{method: :patch, body: %{"base" => "main"}} ->
        {:ok, %{status: 422, body: %{"message" => "base is invalid"}}}
      end

      pr = %{
        "number" => 1145,
        "draft" => true,
        "base" => %{"ref" => "v2"}
      }

      assert {:error,
              {:pull_request_base_repair_failed,
               %{
                 pr_number: 1145,
                 current_base: "v2",
                 expected_base: "main",
                 reason: {:github, :http, %{status: 422}}
               }}} =
               PullRequests.ensure_base_branch(pr, "main",
                 request_fun: request_fun,
                 before_base_repair_fun: fn -> :ok end
               )
    end
  end

  test "updates a pull request body through the metered daemon transport" do
    body = "Closes #5794\n"

    request_fun = fn request ->
      assert request.method == :patch
      assert request.url =~ "/repos/owner/repo/pulls/42"
      assert request.caller == "agent_handoff_body"
      assert request.token == "test-gh-token"
      assert request.body == %{"body" => body}
      {:ok, %{status: 200, body: %{"number" => 42, "body" => body}}}
    end

    assert {:ok, %{"number" => 42, "body" => ^body}} = PullRequests.update_body(42, body, request_fun: request_fun)
  end

  describe "pull_request_has_label?/2" do
    test "returns true when PR carries the label" do
      pr = %{"labels" => [%{"name" => "agent:watch"}]}
      assert PullRequests.pull_request_has_label?(pr, "agent:watch")
    end

    test "returns false when label absent" do
      pr = %{"labels" => [%{"name" => "other"}]}
      refute PullRequests.pull_request_has_label?(pr, "agent:watch")
    end

    test "returns false when no labels key" do
      refute PullRequests.pull_request_has_label?(%{}, "agent:watch")
    end
  end

  describe "open_pull_request_or_nil/1" do
    test "returns the PR for open state" do
      pr = %{"state" => "open", "number" => 5}
      assert PullRequests.open_pull_request_or_nil(pr) == pr
    end

    test "returns nil for closed/merged PR" do
      assert PullRequests.open_pull_request_or_nil(%{"state" => "closed"}) == nil
      assert PullRequests.open_pull_request_or_nil(%{"state" => "merged"}) == nil
    end
  end

  describe "fetch_open_pull_requests/1" do
    # #2346 review: the unfiltered open-PR scan (the PR-health checks) had no
    # coverage at all. Its own docstring says pagination is what stops an
    # unmergeable or ageing PR past page 1 from hiding, so that stated
    # requirement plus the failure branches are asserted here.
    test "lists every open PR and follows Link rel=next across pages" do
      page1 = %{"number" => 1, "state" => "open"}
      page2 = %{"number" => 250, "state" => "open"}

      request_fun = fn req ->
        if String.contains?(req.url, "page=2") do
          {:ok, %{status: 200, headers: [], body: [page2]}}
        else
          next = ~s(<https://api.github.com/repos/owner/repo/pulls?state=open&per_page=100&page=2>; rel="next")
          {:ok, %{status: 200, headers: [{"link", next}], body: [page1]}}
        end
      end

      assert {:ok, prs} = PullRequests.fetch_open_pull_requests(request_fun: request_fun)
      assert Enum.map(prs, & &1["number"]) == [1, 250]
    end

    test "returns an empty list when there are no open PRs" do
      request_fun = fn _req -> {:ok, %{status: 200, headers: [], body: []}} end

      assert {:ok, []} = PullRequests.fetch_open_pull_requests(request_fun: request_fun)
    end

    test "surfaces a GitHub API error on a non-200 response" do
      request_fun = fn _req -> {:ok, %{status: 500, headers: [], body: %{}}} end

      assert {:error, {:github, :http, %{status: 500}}} =
               PullRequests.fetch_open_pull_requests(request_fun: request_fun)
    end

    test "surfaces a transport error" do
      request_fun = fn _req -> {:error, :timeout} end

      assert {:error, {:github, :timeout, %{reason: :timeout}}} =
               PullRequests.fetch_open_pull_requests(request_fun: request_fun)
    end
  end
end

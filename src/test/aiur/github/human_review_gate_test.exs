defmodule Aiur.GitHub.HumanReviewGateTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.{Client, HumanReviewEvidence, HumanReviewGate, ResourceStore}

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}
  @tested_head String.duplicate("a", 40)
  @current_head String.duplicate("b", 40)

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

    # The gate now deposits what it reads. The store is global and long-lived, so
    # one case's deposit would otherwise be visible to the next.
    ResourceStore.reset()
    on_exit(fn -> ResourceStore.reset() end)

    :ok
  end

  describe "verify_human_review_ready/2" do
    test "publication status returns current merge and review decisions from daemon-authenticated GraphQL" do
      request_fun = fn request ->
        assert request.method == :post
        assert request.caller == "publication_agent_pr_status"
        assert request.body["query"] =~ "headRefOid mergeable reviewDecision"
        assert request.body["variables"] == %{"owner" => "owner", "name" => "repo", "number" => 42}

        {:ok,
         %{
           status: 200,
           body: %{
             "data" => %{
               "repository" => %{
                 "pullRequest" => %{
                   "headRefOid" => @tested_head,
                   "mergeable" => "CONFLICTING",
                   "reviewDecision" => "CHANGES_REQUESTED"
                 }
               }
             }
           }
         }}
      end

      assert {:ok, %{head_sha: @tested_head, mergeable: "CONFLICTING", review_decision: "CHANGES_REQUESTED"}} =
               HumanReviewGate.publication_status(42, token: "daemon-token", request_fun: request_fun)
    end

    test "returns :ok when the canonical aiur/<issue> PR has zero unaddressed thread comments" do
      request_fun = fn req ->
        cond do
          req.method == :get and req.url =~ "/compare/" ->
            {:ok, %{status: 200, body: %{"status" => "ahead"}}}

          req.method == :get and req.url =~ "/pulls?" ->
            {:ok,
             %{
               status: 200,
               body: [%{"number" => 42, "body" => local_tests_body(@tested_head), "head" => %{"ref" => "aiur/42", "sha" => @tested_head, "repo" => %{"full_name" => "owner/repo"}}}]
             }}

          req.method == :post and req.body["query"] =~ "AiurViewerLogin" ->
            {:ok, %{status: 200, body: %{"data" => %{"viewer" => %{"login" => "aiur-bot"}}}}}

          req.method == :post and req.body["query"] =~ "AiurUnaddressedReviewThreads" ->
            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "repository" => %{
                     "pullRequest" => %{
                       "reviewThreads" => %{
                         "pageInfo" => %{"hasNextPage" => false, "endCursor" => nil},
                         "nodes" => []
                       }
                     }
                   }
                 }
               }
             }}
        end
      end

      assert :ok =
               HumanReviewGate.verify_human_review_ready("99",
                 request_fun: request_fun,
                 bot_account: "aiur-bot"
               )
    end

    test "leaves invalid Local tests formatting to CI when the tested head matches" do
      malformed_body = String.replace(local_tests_body(@tested_head), "Policy: partial", "Policy: invalid")
      pr = Map.put(pr(@tested_head, @tested_head), "body", malformed_body)

      assert {:error, "Local tests Policy must be all, partial or none"} = Aiur.LocalTestEvidence.parse(malformed_body)
      assert :ok = HumanReviewEvidence.verify(pr)
    end

    test "returns unverified_review_threads error when open PR has unaddressed comments" do
      assert {:error, {:unverified_review_threads, detail}} =
               HumanReviewGate.verify_human_review_ready("42",
                 request_fun: blocking_thread_request_fun([]),
                 bot_account: "aiur-bot"
               )

      assert detail.pr_number == 77
      assert detail.count == 1
      assert "PRRT_blocking" in detail.review_thread_ids
    end

    test "rejects human-review handoff when Local tests Tested head trails the PR head" do
      request_fun = fn req ->
        cond do
          req.method == :get and req.url =~ "/pulls?" ->
            {:ok, %{status: 200, body: [pr(@tested_head, @current_head)]}}

          req.method == :get and req.url =~ "/compare/#{@tested_head}...#{@current_head}" ->
            {:ok, %{status: 200, body: %{"status" => "ahead", "total_commits" => 1, "commits" => [%{"parents" => [%{"sha" => "parent"}]}]}}}

          true ->
            blocking_thread_request_fun([]).(req)
        end
      end

      assert {:error, {:stale_pr_body_evidence, detail}} =
               HumanReviewGate.verify_human_review_ready("42", request_fun: request_fun, bot_account: "aiur-bot")

      assert detail.pr_number == 77
      assert detail.head_sha == @current_head
      assert detail.tested_head == @tested_head
      assert detail.body_update_line == "Tested head: #{@current_head}"
      assert detail.reason == "Local tests Tested head does not match PR head"
    end

    test "requires fresh test evidence after a merge that leaves the PR contribution identical" do
      request_fun = fn req ->
        cond do
          req.method == :get and req.url =~ "/pulls?" ->
            {:ok, %{status: 200, body: [pr(@tested_head, @current_head)]}}

          req.method == :get and req.url =~ "/pulls/77" ->
            {:ok, %{status: 200, body: pr(@tested_head, @current_head)}}

          req.method == :get and req.url =~ "/compare/#{@tested_head}...#{@current_head}" ->
            {:ok, %{status: 200, body: %{"status" => "ahead", "total_commits" => 1, "commits" => [%{"parents" => [%{}, %{}]}]}}}

          req.method == :get and req.url =~ "/compare/main...#{@tested_head}" ->
            {:ok, %{status: 200, body: comparison("old-base")}}

          req.method == :get and req.url =~ "/compare/main...#{@current_head}" ->
            {:ok, %{status: 200, body: comparison("new-base")}}

          req.method == :get and req.url =~ "/compare/old-base...new-base" ->
            {:ok, %{status: 200, body: %{"status" => "ahead", "files" => []}}}

          req.method == :post and req.body["query"] =~ "AiurUnaddressedReviewThreads" ->
            {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"reviewThreads" => %{"pageInfo" => %{"hasNextPage" => false, "endCursor" => nil}, "nodes" => []}}}}}}}

          true ->
            blocking_thread_request_fun([]).(req)
        end
      end

      assert {:error, {:stale_pr_body_evidence, %{tested_head: @tested_head, head_sha: @current_head}}} =
               HumanReviewGate.verify_human_review_ready("42", request_fun: request_fun, bot_account: "aiur-bot")
    end

    # #1756: reverting an approved PR to rework deadlocks the ticket — the
    # rework turn has nothing to fix, and its liveness push dismisses the
    # approval that would have released it.
    test "returns :ok when the pull request is approved despite an unaddressed thread" do
      reviews = [
        review("its-everdred", "CHANGES_REQUESTED", "2026-08-08T21:15:00Z"),
        review("its-everdred", "APPROVED", "2026-08-10T10:47:00Z")
      ]

      assert :ok =
               HumanReviewGate.verify_human_review_ready("42",
                 request_fun: blocking_thread_request_fun(reviews),
                 bot_account: "aiur-bot"
               )
    end

    test "still blocks when another reviewer's standing verdict requests changes" do
      reviews = [
        review("its-everdred", "APPROVED", "2026-08-10T10:47:00Z"),
        review("other-owner", "CHANGES_REQUESTED", "2026-08-10T11:00:00Z")
      ]

      assert {:error, {:unverified_review_threads, _detail}} =
               HumanReviewGate.verify_human_review_ready("42",
                 request_fun: blocking_thread_request_fun(reviews),
                 bot_account: "aiur-bot"
               )
    end

    test "fails closed to the block when the reviews read fails" do
      request_fun = fn req ->
        if req.method == :get and req.url =~ "/pulls/77/reviews" do
          {:error, :timeout}
        else
          blocking_thread_request_fun([]).(req)
        end
      end

      assert {:error, {:unverified_review_threads, _detail}} =
               HumanReviewGate.verify_human_review_ready("42",
                 request_fun: request_fun,
                 bot_account: "aiur-bot"
               )
    end

    # R10. This gate is a merge decision, so it declares the strict tolerance and
    # must reach GitHub on every check no matter what the store is holding.
    describe_strict = "the approval read is strict"

    test "#{describe_strict}: it reaches GitHub even with a fresh approval already stored" do
      key = ResourceStore.key_for_repo(:pull_request_reviews, "owner/repo", 77)
      approved = [review("its-everdred", "APPROVED", "2026-08-10T10:47:00Z")]
      # A body deposited a millisecond ago. A cache-satisfied read would answer
      # from this and let the gate pass without asking anybody.
      ResourceStore.put_resource(key, approved, source: :webhook)

      {:ok, counter} = Agent.start_link(fn -> 0 end)

      request_fun = fn req ->
        if req.method == :get and req.url =~ "/pulls/77/reviews" do
          Agent.update(counter, &(&1 + 1))
        end

        blocking_thread_request_fun([review("other-owner", "CHANGES_REQUESTED", "2026-08-10T11:00:00Z")]).(req)
      end

      # Upstream says changes are requested, and upstream wins over the stored
      # approval — which is the whole point of a strict read.
      assert {:error, {:unverified_review_threads, _detail}} =
               HumanReviewGate.verify_human_review_ready("42", request_fun: request_fun, bot_account: "aiur-bot")

      assert Agent.get(counter, & &1) == 1
    end

    test "#{describe_strict}: it sends If-None-Match and a 304 answers from the held body" do
      key = ResourceStore.key_for_repo(:pull_request_reviews, "owner/repo", 77)
      approved = [review("its-everdred", "APPROVED", "2026-08-10T10:47:00Z")]
      ResourceStore.put_resource(key, approved, source: :poll, etag: ~s("reviews-v1"))

      {:ok, sent} = Agent.start_link(fn -> [] end)

      request_fun = fn req ->
        if req.method == :get and req.url =~ "/pulls/77/reviews" do
          Agent.update(sent, &(&1 ++ [Map.get(req, :etag)]))
          {:ok, %{status: 304, headers: [{"etag", ~s("reviews-v1")}], body: nil}}
        else
          blocking_thread_request_fun([]).(req)
        end
      end

      # The request happened and carried the stored validator, so it was a fresh
      # answer from GitHub rather than a cached one — and it cost no rate limit.
      assert :ok = HumanReviewGate.verify_human_review_ready("42", request_fun: request_fun, bot_account: "aiur-bot")
      assert Agent.get(sent, & &1) == [~s("reviews-v1")]
    end

    test "#{describe_strict}: it deposits the answer so a tolerant reader rides on the spend" do
      key = ResourceStore.key_for_repo(:pull_request_reviews, "owner/repo", 77)
      approved = [review("its-everdred", "APPROVED", "2026-08-10T10:47:00Z")]

      assert :ok =
               HumanReviewGate.verify_human_review_ready("42",
                 request_fun: blocking_thread_request_fun(approved),
                 bot_account: "aiur-bot"
               )

      assert ResourceStore.data(key) == approved
    end

    test "unavailable ancestry never becomes permission to hand off" do
      fallback = handoff_request_fun([review("its-everdred", "APPROVED", "2026-10-08T00:00:00Z")])

      cases = [
        {{:ok, %{status: 200, body: %{}}}, {:error, :review_base_ancestry_unavailable}},
        {{:ok, %{status: 200, body: %{"status" => "unknown"}}}, {:error, :review_base_ancestry_unavailable}},
        {{:error, :timeout}, {:error, {:github, :timeout, %{reason: :timeout}}}},
        {{:ok, %{status: 403}}, {:error, {:github, :http, %{status: 403}}}}
      ]

      for {result, expected} <- cases do
        request_fun = fn req ->
          if req.method == :get and req.url =~ "/compare/" do
            result
          else
            if req.method in [:post, :delete] and req.url != "https://api.github.com/graphql", do: flunk("unavailable ancestry must not mutate labels")
            fallback.(req)
          end
        end

        assert Client.update_issue_state("42", "human-review", request_fun: request_fun, bot_account: "aiur-bot") == expected
      end

      missing_head = fn req ->
        if req.method == :get and req.url =~ "/pulls?" do
          {:ok, %{status: 200, body: [%{"number" => 77, "head" => %{"ref" => "aiur/42"}}]}}
        else
          if req.method in [:post, :delete] and req.url != "https://api.github.com/graphql", do: flunk("missing head must not mutate labels")
          fallback.(req)
        end
      end

      assert {:error, {:stale_pr_body_evidence, %{reason: "PR head or body is missing"}}} =
               Client.update_issue_state("42", "human-review", request_fun: missing_head, bot_account: "aiur-bot")
    end

    test "returns :ok when no open PR exists (FI-GH-033)" do
      request_fun = fn req ->
        cond do
          req.method == :get and req.url =~ "/pulls?" ->
            {:ok, %{status: 200, body: []}}
        end
      end

      assert :ok =
               HumanReviewGate.verify_human_review_ready("99",
                 request_fun: request_fun,
                 bot_account: "aiur-bot"
               )
    end
  end

  defp handoff_request_fun(reviews) do
    fallback = blocking_thread_request_fun(reviews)

    fn req ->
      case handoff_response(req) do
        :fallback -> fallback.(req)
        response -> response
      end
    end
  end

  defp handoff_response(%{method: :get, url: url}) do
    cond do
      url =~ "/issues/42" ->
        {:ok, %{status: 200, body: %{"state" => "open", "labels" => [%{"name" => "agent:in-progress"}]}}}

      url =~ "/compare/" ->
        {:ok, %{status: 200, body: %{"status" => "ahead"}}}

      true ->
        :fallback
    end
  end

  defp handoff_response(%{method: method, url: url})
       when method in [:post, :delete] and url != "https://api.github.com/graphql",
       do: {:ok, %{status: 200}}

  defp handoff_response(%{method: :post, body: body}), do: handoff_graphql_response(body)
  defp handoff_response(_request), do: :fallback

  defp handoff_graphql_response(body) do
    if body["query"] =~ "AiurHumanReviewHandoffMergeability" do
      {:ok,
       %{
         status: 200,
         body: %{
           "data" => %{
             "repository" => %{
               "pullRequest" => %{"headRefOid" => @tested_head, "mergeable" => "MERGEABLE"}
             }
           }
         }
       }}
    else
      :fallback
    end
  end

  # PR 77 with one unresolved thread from a code owner, plus whatever review
  # submissions the caller wants standing on it.
  defp blocking_thread_request_fun(reviews) do
    fn req ->
      cond do
        req.method == :get and req.url =~ "/pulls/77/reviews" ->
          {:ok, %{status: 200, body: reviews}}

        req.method == :get and req.url =~ "/pulls?" ->
          {:ok,
           %{
             status: 200,
             body: [%{"number" => 77, "body" => local_tests_body(@tested_head), "head" => %{"ref" => "aiur/42", "sha" => @tested_head, "repo" => %{"full_name" => "owner/repo"}}}]
           }}

        req.method == :post and req.body["query"] =~ "AiurViewerLogin" ->
          {:ok, %{status: 200, body: %{"data" => %{"viewer" => %{"login" => "aiur-bot"}}}}}

        req.method == :post and req.body["query"] =~ "AiurUnaddressedReviewThreads" ->
          {:ok,
           %{
             status: 200,
             body: %{
               "data" => %{
                 "repository" => %{
                   "pullRequest" => %{
                     "reviewThreads" => %{
                       "pageInfo" => %{"hasNextPage" => false, "endCursor" => nil},
                       "nodes" => [
                         %{
                           "id" => "PRRT_blocking",
                           "isResolved" => false,
                           "path" => "src/lib/aiur/github/client.ex",
                           "line" => 5,
                           "comments" => %{
                             "nodes" => [
                               %{
                                 "id" => "PRRC_1",
                                 "databaseId" => 1,
                                 "body" => "please fix this",
                                 "createdAt" => "2026-06-25T04:13:21Z",
                                 "updatedAt" => "2026-06-25T04:13:21Z",
                                 "url" => "https://github.test/discussion_r1",
                                 "author" => %{"login" => "its-everdred"}
                               }
                             ]
                           }
                         }
                       ]
                     }
                   }
                 }
               }
             }
           }}
      end
    end
  end

  defp local_tests_body(head) do
    "## Local tests\n\nPolicy: partial\nTested head: #{head}\nBase: main @ #{String.duplicate("c", 40)}\nSelection: focused gate coverage\n- `mix test` -> passed\n"
  end

  defp pr(tested_head, head) do
    %{
      "number" => 77,
      "body" => local_tests_body(tested_head),
      "head" => %{"ref" => "aiur/42", "sha" => head, "repo" => %{"full_name" => "owner/repo"}}
    }
  end

  defp comparison(base_sha, files \\ []),
    do: %{"status" => "ahead", "merge_base_commit" => %{"sha" => base_sha}, "files" => Enum.map(files, fn {filename, sha, patch} -> %{"filename" => filename, "sha" => sha, "patch" => patch} end)}

  defp review(login, state, submitted_at) do
    %{"id" => :erlang.phash2({login, state, submitted_at}), "user" => %{"login" => login}, "state" => state, "submitted_at" => submitted_at, "body" => ""}
  end
end

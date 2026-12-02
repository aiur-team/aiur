defmodule Aiur.GitHub.ReviewThreads.ReplyTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.Errors
  alias Aiur.GitHub.ReviewThreads.Reply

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

  describe "reply_to_review_thread/3" do
    test "refuses to reply to a thread on another pull request before mutating" do
      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        if body["query"] =~ "query AiurReviewThread" do
          review_thread_node_response("PRRT_other", [], %{"pullRequest" => %{"number" => 43}})
        else
          flunk("review-thread mutation ran outside the authorized pull request")
        end
      end

      assert {:error, :review_thread_outside_agent_pr} =
               Reply.reply_to_review_thread("PRRT_other", "Fixed.",
                 request_fun: request_fun,
                 expected_pr_number: 42
               )
    end

    test "verified first-try reply returns {:ok, _}" do
      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "addPullRequestReviewThreadReply" => %{
                     "comment" => review_thread_comment(2, "aiur-bot", "Done.")
                   }
                 }
               }
             }}

          body["query"] =~ "query AiurReviewThread" ->
            review_thread_node_response("PRRT_ok", [
              review_thread_comment(1, "owner", "please fix"),
              review_thread_comment(2, "aiur-bot", "Done.")
            ])
        end
      end

      assert {:ok, result} =
               Reply.reply_to_review_thread("PRRT_ok", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0
               )

      assert result.verified
      assert result.review_thread_id == "PRRT_ok"
    end

    test "retries verification without posting duplicate replies (FI-GH-030)" do
      {:ok, counts} = Agent.start_link(fn -> %{mutation: 0, query: 0} end)

      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(counts, fn s -> Map.update!(s, :mutation, fn n -> n + 1 end) end)

            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "addPullRequestReviewThreadReply" => %{
                     "comment" => review_thread_comment(2, "aiur-bot", "Done.")
                   }
                 }
               }
             }}

          body["query"] =~ "query AiurReviewThread" ->
            query_count = Agent.get_and_update(counts, fn s -> {s.query + 1, %{s | query: s.query + 1}} end)

            comments =
              if query_count == 1 do
                [review_thread_comment(1, "owner", "please fix")]
              else
                [
                  review_thread_comment(1, "owner", "please fix"),
                  review_thread_comment(2, "aiur-bot", "Done.")
                ]
              end

            review_thread_node_response("PRRT_retry", comments)
        end
      end

      assert {:ok, %{attempt: 2}} =
               Reply.reply_to_review_thread("PRRT_retry", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 attempts: 3,
                 retry_delay_ms: 0
               )

      # Mutation posted exactly once; only verification retried
      assert Agent.get(counts, & &1) == %{mutation: 1, query: 2}
    end

    test "retryable transport error on the mutation retries up to attempts" do
      {:ok, call_count} = Agent.start_link(fn -> 0 end)

      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(call_count, &(&1 + 1))
            {:error, %Req.TransportError{reason: :timeout}}

          body["query"] =~ "query AiurReviewThread" ->
            review_thread_node_response("PRRT_transport", [])
        end
      end

      assert {:error, _} =
               Reply.reply_to_review_thread("PRRT_transport", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 attempts: 2,
                 retry_delay_ms: 0
               )

      assert Agent.get(call_count, & &1) == 2
    end

    test "final verify failure returns review_thread_reply_not_verified error" do
      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "addPullRequestReviewThreadReply" => %{
                     "comment" => review_thread_comment(2, "aiur-bot", "Done.")
                   }
                 }
               }
             }}

          body["query"] =~ "query AiurReviewThread" ->
            # Always return a different latest comment so verification never passes
            review_thread_node_response("PRRT_fail", [
              review_thread_comment(1, "owner", "please fix"),
              review_thread_comment(3, "owner", "still latest — not the bot's reply")
            ])
        end
      end

      assert {:error, {:review_thread_reply_not_verified, _}} =
               Reply.reply_to_review_thread("PRRT_fail", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 attempts: 1,
                 retry_delay_ms: 0
               )
    end

    test "deadline after GitHub applied the reply does not post twice" do
      {:ok, posts} = Agent.start_link(fn -> 0 end)
      now = DateTime.utc_now() |> DateTime.add(5, :second) |> DateTime.to_iso8601()

      request_fun = fn %{method: :post, body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(posts, &(&1 + 1))
            {:error, {:aiur, :unknown, :fetch_deadline_exceeded}}

          body["query"] =~ "query AiurReviewThread" ->
            review_thread_node_response("PRRT_applied", [
              review_thread_comment(1, "owner", "please fix"),
              %{review_thread_comment(2, "aiur-bot", "Done.") | "createdAt" => now}
            ])
        end
      end

      assert {:ok, %{reconciled: true}} =
               Reply.reply_to_review_thread("PRRT_applied", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0
               )

      assert Agent.get(posts, & &1) == 1
    end

    test "second-precision createdAt at the attempt start is found, not reposted" do
      {:ok, posts} = Agent.start_link(fn -> 0 end)
      created = DateTime.utc_now() |> DateTime.truncate(:second) |> DateTime.to_iso8601()

      request_fun = fn %{method: :post, body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(posts, &(&1 + 1))
            {:error, {:aiur, :unknown, :fetch_deadline_exceeded}}

          body["query"] =~ "query AiurReviewThread" ->
            review_thread_node_response("PRRT_sec", [
              %{review_thread_comment(2, "aiur-bot", "Done.") | "createdAt" => created}
            ])
        end
      end

      assert {:ok, %{reconciled: true}} =
               Reply.reply_to_review_thread("PRRT_sec", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0
               )

      assert Agent.get(posts, & &1) == 1
    end

    test "reply applied by attempt 1 is found when attempt 2 also times out" do
      {:ok, posts} = Agent.start_link(fn -> 0 end)
      {:ok, reads} = Agent.start_link(fn -> 0 end)
      # Inside the reply window (started 60 s ago) but outside a fresh clock's
      # 5 s skew: only a start time carried across retries finds it.
      created = DateTime.utc_now() |> DateTime.add(-30) |> DateTime.truncate(:second) |> DateTime.to_iso8601()

      request_fun = fn %{method: :post, body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(posts, &(&1 + 1))
            {:error, {:aiur, :unknown, :fetch_deadline_exceeded}}

          body["query"] =~ "query AiurReviewThread" ->
            # The first read lags; the reply shows up only on the second read.
            comments =
              if Agent.get_and_update(reads, &{&1, &1 + 1}) == 0,
                do: [],
                else: [%{review_thread_comment(2, "aiur-bot", "Done.") | "createdAt" => created}]

            review_thread_node_response("PRRT_two", comments)
        end
      end

      assert {:ok, %{reconciled: true}} =
               Reply.reply_to_review_thread("PRRT_two", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0,
                 reply_started_at: DateTime.add(DateTime.utc_now(), -60)
               )

      assert Agent.get(posts, & &1) == 2
    end

    test "deadline with no applied reply retries once" do
      {:ok, posts} = Agent.start_link(fn -> 0 end)

      request_fun = fn %{method: :post, body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            if Agent.get_and_update(posts, &{&1, &1 + 1}) == 0 do
              {:error, {:aiur, :unknown, :fetch_deadline_exceeded}}
            else
              {:ok,
               %{
                 status: 200,
                 body: %{
                   "data" => %{
                     "addPullRequestReviewThreadReply" => %{
                       "comment" => review_thread_comment(2, "aiur-bot", "Done.")
                     }
                   }
                 }
               }}
            end

          body["query"] =~ "query AiurReviewThread" ->
            # An identical older reply must not count as the applied attempt.
            review_thread_node_response("PRRT_none", [
              %{review_thread_comment(1, "aiur-bot", "Done.") | "createdAt" => "2000-01-01T00:00:00Z"}
            ])
        end
      end

      assert {:ok, %{verified: true}} =
               Reply.reply_to_review_thread("PRRT_none", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0
               )

      assert Agent.get(posts, & &1) == 2
    end

    test "reconcile read failure returns unknown without a second post" do
      {:ok, posts} = Agent.start_link(fn -> 0 end)

      request_fun = fn %{method: :post, body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            Agent.update(posts, &(&1 + 1))
            {:error, {:aiur, :unknown, :fetch_deadline_exceeded}}

          body["query"] =~ "query AiurReviewThread" ->
            {:error, %Req.TransportError{reason: :timeout}}
        end
      end

      assert {:error, reason} =
               Reply.reply_to_review_thread("PRRT_readfail", "Done.",
                 request_fun: request_fun,
                 daemon_account: "aiur-bot",
                 retry_delay_ms: 0
               )

      assert Errors.outcome({:error, reason}) == :unknown
      assert Agent.get(posts, & &1) == 1
    end

    test "sleep_fun is injectable and called with linear backoff" do
      parent = self()

      request_fun = fn %{method: :post, url: "https://api.github.com/graphql", body: body} ->
        cond do
          body["query"] =~ "addPullRequestReviewThreadReply" ->
            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "addPullRequestReviewThreadReply" => %{
                     "comment" => review_thread_comment(2, "aiur-bot", "Done.")
                   }
                 }
               }
             }}

          body["query"] =~ "query AiurReviewThread" ->
            {:ok,
             %{
               status: 200,
               body: %{
                 "data" => %{
                   "node" => %{
                     "id" => "PRRT_sleep",
                     "isResolved" => false,
                     "path" => "src/lib/foo.ex",
                     "line" => 1,
                     "comments" => %{
                       "nodes" => [
                         review_thread_comment(3, "owner", "still there")
                       ]
                     }
                   }
                 }
               }
             }}
        end
      end

      sleep_fun = fn ms -> send(parent, {:sleep, ms}) end

      Reply.reply_to_review_thread("PRRT_sleep", "Done.",
        request_fun: request_fun,
        daemon_account: "aiur-bot",
        attempts: 2,
        retry_delay_ms: 50,
        sleep_fun: sleep_fun
      )

      assert_received {:sleep, 50}
    end
  end

  defp review_thread_comment(id, login, body) do
    %{
      "id" => "PRRC_#{id}",
      "databaseId" => id,
      "body" => body,
      "createdAt" => "2026-06-25T04:13:21Z",
      "updatedAt" => "2026-06-25T04:13:21Z",
      "url" => "https://github.test/discussion_r#{id}",
      "author" => %{"login" => login}
    }
  end

  defp review_thread_node_response(thread_id, comments, attrs \\ %{}) do
    {:ok,
     %{
       status: 200,
       body: %{
         "data" => %{
           "node" =>
             Map.merge(
               %{
                 "id" => thread_id,
                 "isResolved" => false,
                 "path" => "src/lib/aiur/github/client.ex",
                 "line" => 12,
                 "comments" => %{"nodes" => comments}
               },
               attrs
             )
         }
       }
     }}
  end

  # #2429: a local budget hold on a review-thread verification read is transient
  # and must retry after its reset, exactly as the transport classes do. Before
  # #2429 the classifier folded a hold into `:transport`, which matched; the new
  # `:local_hold` classification must match too so a held verification read is
  # not treated as a terminal failure.
  test "a local hold is retryable for review-thread verification" do
    assert Reply.retryable_review_thread_verification_error?({:github, :local_hold, %{}})
    assert Reply.retryable_review_thread_verification_error?({:github, :transport, %{}})
    refute Reply.retryable_review_thread_verification_error?({:github, :auth, %{}})
  end
end

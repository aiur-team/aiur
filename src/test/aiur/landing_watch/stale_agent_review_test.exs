defmodule Aiur.LandingWatch.StaleAgentReviewTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch

  @reviewed String.duplicate("a", 40)
  @pushed String.duplicate("b", 40)
  @another_push String.duplicate("c", 40)
  @repo "aiur-team/aiur"

  setup do
    path = Path.join(System.tmp_dir!(), "stale-agent-review-#{System.unique_integer([:positive, :monotonic])}")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)

    [
      opts: [
        journal_path: Path.join(path, "journal.json"),
        base_branch: "main",
        agent_review: %{always_human_paths: [".github/**"]},
        policy_settings: fn -> {:ok, %{merge_policy: %{}}} end,
        ticket_state_fun: fn "17", _ -> {:ok, "human-review"} end,
        review_paths_fun: fn 17, _ -> {:ok, ["lib/a.ex"]} end,
        review_comments_fun: fn 17, _ ->
          {:ok,
           [
             %{
               "commit_id" => @reviewed,
               "state" => "CHANGES_REQUESTED",
               "user" => %{"login" => "reviewer"}
             },
             %{
               "commit_id" => @reviewed,
               "state" => "COMMENTED",
               "body" => "Agent review at #{@reviewed}",
               "user" => %{"login" => "worker"}
             }
           ], nil}
        end,
        transition_fun: fn issue, state, _ -> send(self(), {:transition, issue, state}) && :ok end,
        comment_fun: fn issue, body -> send(self(), {:comment, issue, body}) && :ok end
      ]
    ]
  end

  test "the landing watcher requests a delta review once per pushed head", %{opts: opts} do
    old = observation(@pushed)
    newer = %{observation(@another_push) | number: 18}
    assert :ok = process(old, Keyword.put(opts, :all_observations, [newer, old]))
    refute_received {:transition, _, _}
    refute_received {:comment, _, _}

    assert :ok = LandingWatch.process(old, Keyword.put(opts, :review_pr_fun, fn 17, _ -> {:ok, newer.rest} end))
    refute_received {:transition, _, _}
    refute_received {:comment, _, _}

    for head <- [@pushed, @another_push] do
      observation = observation(head)

      observation =
        if head == @another_push do
          observation = %{observation | review_decision: "CHANGES_REQUESTED"}
          put_in(observation.rest["body"], "## Agent review\n\nReviewed head: #{head}\n")
        else
          observation
        end

      assert :ok = process(observation, opts)
      assert_received {:transition, "17", "rework"}
      assert_received {:comment, "17", body}
      assert body =~ "delta review"
      assert body =~ @reviewed
      assert body =~ head

      assert :ok = process(observation, opts)
      refute_received {:transition, _, _}
      refute_received {:comment, _, _}
    end
  end

  test "an unconfirmed comment write does not send a second delta request", %{opts: opts} do
    error = {:error, {:github, :timeout, %{reason: :timeout}}}

    opts =
      Keyword.put(opts, :comment_fun, fn issue, body ->
        send(self(), {:comment, issue, body})
        error
      end)

    observation = observation(@pushed)
    assert ^error = process(observation, opts)
    assert_received {:transition, "17", "rework"}
    assert_received {:comment, "17", _}
    assert :ok = process(observation, opts)
    refute_received {:transition, _, _}
    refute_received {:comment, _, _}
  end

  defp process(observation, opts) do
    current = Map.merge(observation.rest, %{"draft" => false, "auto_merge" => nil})
    LandingWatch.process(observation, Keyword.put(opts, :review_pr_fun, fn 17, _ -> {:ok, current} end))
  end

  defp observation(head) do
    %{
      number: 17,
      head: head,
      state: "OPEN",
      base: "main",
      draft?: false,
      merge_queue_entry: nil,
      auto_merge_request: nil,
      review_decision: "REVIEW_REQUIRED",
      raw: %{},
      rest: %{
        "user" => %{"login" => "worker"},
        "body" => "## Agent review\n\nReviewed head: #{@reviewed}\n",
        "head" => %{"sha" => head, "ref" => "aiur/17-example", "repo" => %{"full_name" => @repo}},
        "base" => %{"ref" => "main", "repo" => %{"full_name" => @repo}}
      }
    }
  end
end

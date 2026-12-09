defmodule Aiur.LandingWatch.MainRedRearmTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.MainRedRearm

  @repo "owner/repo"
  @reviewed String.duplicate("a", 40)
  @merged String.duplicate("c", 40)
  @green %{"id" => 60, "name" => "ci gate", "status" => "completed", "conclusion" => "success", "check_suite" => %{"id" => 101}}

  test "after main recovers, a PR still covered by its agent review is re-armed; before it, nothing happens" do
    {opts, observation} = fixture(@reviewed)

    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:auto_merge, _, _}

    open_window(opts)
    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:auto_merge, "PR_node", @reviewed}
  end

  test "a head that moved only by a merge of main is re-armed without a review request" do
    {opts, observation} = fixture(@merged, :identical)
    open_window(opts)

    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:auto_merge, "PR_node", @merged}
    refute_received {:comment, _, _}
  end

  test "a head with new non-merge commits gets a review request and no re-arm" do
    {opts, observation} = fixture(@merged, {:changed, %{reason: :contribution_changed, hunks: []}})
    open_window(opts)

    LandingWatch.process(observation, opts)
    assert_received {:comment, "17", body}
    assert body =~ "Run a fresh agent review"
    refute_received {:auto_merge, _, _}
  end

  test "re-arms are paced to four per fifteen minutes" do
    {opts, observation} = fixture(@reviewed)
    open_window(opts)
    now = System.system_time(:millisecond)
    opts = Keyword.put(opts, :now_ms, now)

    for _ <- 1..5, do: LandingWatch.process(observation, opts)
    for _ <- 1..4, do: assert_received({:auto_merge, "PR_node", @reviewed})
    refute_received {:auto_merge, _, _}

    LandingWatch.process(observation, Keyword.put(opts, :now_ms, now + 16 * 60_000))
    assert_received {:auto_merge, "PR_node", @reviewed}
  end

  defp open_window(opts) do
    now = System.system_time(:millisecond)
    assert :ok = MainRedRearm.open_window({now - 3_600_000, now}, opts)
  end

  defp fixture(head, verdict \\ :identical) do
    parent = self()
    body = "## Agent review\n\nReviewed head: #{@reviewed}\n"
    review = %{"state" => "COMMENTED", "user" => %{"login" => "worker"}, "commit_id" => head, "body" => "Agent review at #{head}\nNo findings."}
    raw = %{"reviewDecision" => "REVIEW_REQUIRED", "headRefOid" => head, "isDraft" => false}

    observation = %{
      number: 17,
      node_id: "PR_node",
      head: head,
      base: "main",
      base_oid: "main-1",
      head_parents: [@reviewed, "main-1"],
      draft?: false,
      state: "OPEN",
      review_decision: "REVIEW_REQUIRED",
      mergeable: "MERGEABLE",
      merge_state_status: "CLEAN",
      merge_queue_entry: nil,
      auto_merge_request: nil,
      rest: %{
        "head" => %{"ref" => "aiur/17-work", "sha" => head, "repo" => %{"full_name" => @repo}},
        "base" => %{"repo" => %{"full_name" => @repo}},
        "body" => if(head == @reviewed, do: body, else: body <> "Tested head: #{head}\n"),
        "user" => %{"login" => "worker"}
      },
      raw: raw
    }

    path = Path.join(System.tmp_dir!(), "main-red-rearm-#{System.unique_integer([:positive])}.json")
    on_exit(fn -> File.rm(path) end)

    opts = [
      journal_path: path,
      journal_prune_fun: fn _, _ -> :ok end,
      worker_live_fun: fn "17" -> false end,
      agent_review: %{always_human_paths: [".github/**"]},
      review_paths_fun: fn 17, _ -> {:ok, ["src/feature.ex"]} end,
      review_comments_fun: fn 17, _ -> {:ok, [review], nil} end,
      approval_carry_classifier: fn @reviewed, ^head, 17, _ -> verdict end,
      disable_auto_merge_fun: fn 17, _ -> {:ok, []} end,
      ticket_state_fun: fn "17", _ -> {:ok, %{state: "human-review", paused?: false}} end,
      auto_merge_fun: fn id, h, _ -> send(parent, {:auto_merge, id, h}) && :ok end,
      comment_fun: fn id, body -> send(parent, {:comment, id, body}) && :ok end,
      transition_fun: fn _, _, _ -> :ok end,
      ci_status_fun: fn _, _ -> {:ok, %{check_runs: [@green], commit_status: %{"state" => "success", "statuses" => []}}} end,
      required_checks_fun: fn _ -> {:ok, [%{name: "ci gate", app_id: nil}]} end,
      attribution_fun: fn _ -> {:ok, :clean} end
    ]

    {opts, observation}
  end
end

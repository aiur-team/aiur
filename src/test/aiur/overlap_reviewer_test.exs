defmodule Aiur.OverlapReviewerTest do
  use Aiur.TestSupport

  alias Aiur.{DecisionPubSub, Issue, OverlapReviewer}
  alias Aiur.OverlapReviewer.Corpus

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "dispatch builds across games and folds within the same game" do
    tester = self()
    now = DateTime.utc_now()
    title = "Declare playable slice scenarios"
    description = "Implement GameModule.scenarios/0"
    existing = %Issue{identifier: "930", title: title, description: description, labels: ["game:restorebound", "area:gameplay"]}
    review_issue = %{existing | identifier: "931", title: "Improve dungeon coverage", description: ""}
    corpus = Corpus.build("owner/repo", [existing, review_issue], [], [], now, DateTime.to_unix(now, :millisecond))

    server =
      start_supervised!(
        {OverlapReviewer,
         interval_ms: 60_000,
         subscribe?: false,
         feature_reports_path: nil,
         capture: fn -> {:ok, corpus} end,
         memberships: fn -> :unavailable end,
         wake: fn finding -> send(tester, {:wake, finding}) end,
         comment: fn ticket, body ->
           send(tester, {:comment, ticket, body})
           :ok
         end}
      )

    :sys.get_state(server)

    assert :ok = OverlapReviewer.before_dispatch(%{existing | identifier: "929", labels: ["game:goblin-cellar", "area:gameplay"]})
    assert_receive {:comment, 929, build}, 1_000
    assert build =~ "Before dispatch for #929: Build."
    refute_received {:wake, %{ticket: 929}}

    assert :ok = OverlapReviewer.before_dispatch(%{existing | identifier: "931"})
    assert_receive {:comment, 931, fold}, 1_000
    assert fold =~ "Before dispatch for #931: Fold into ticket #930."
    assert fold =~ "Continue the ticket if the target covers different work."

    pr = %{"number" => 932, "title" => title, "body" => description}
    send(server, {:event, %{topic: "ticket.931.pr.ready_for_review", pr: pr}})
    assert_receive {:comment, 931, review}, 1_000
    assert review =~ "At review for #931: Fold into ticket #930."
  end

  test "dispatch, review, feature scans and Command links publish distinct overlap reports" do
    tester = self()
    now = DateTime.utc_now()

    corpus =
      Corpus.build(
        "owner/repo",
        [
          %{identifier: "41", title: "Persist command delivery receipts", description: "Use src/lib/receipt.ex and Receipt.persist/1"},
          %{identifier: "42", title: "Replace dashboard header font", description: ""}
        ],
        [
          %{
            "number" => 72,
            "state" => "open",
            "title" => "Persist command delivery receipts",
            "body" => "Refs #43\nUse src/lib/receipt.ex and Receipt.persist/1"
          }
        ],
        [],
        now,
        DateTime.to_unix(now, :millisecond)
      )

    dir = Aiur.TestSupport.tmp_root!("aiur-overlap-reports")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    opts = [
      interval_ms: 60_000,
      subscribe?: false,
      feature_reports_path: Path.join(dir, "feature-reports.json"),
      capture: fn -> {:ok, corpus} end,
      memberships: fn -> {:ok, %{41 => ["commands"], 43 => ["delivery"]}} end,
      wake: fn finding ->
        send(tester, {:wake, finding})
        :ok
      end,
      comment: fn ticket, body ->
        if ticket == 41 and is_nil(Process.get(:retry_probe)) do
          Process.put(:retry_probe, true)
          send(tester, :comment_failed)
          {:error, :fixture_outage}
        else
          send(tester, {:comment, ticket, body})
          :ok
        end
      end
    ]

    server = start_supervised!({OverlapReviewer, opts})
    assert_receive {:wake, %{kind: "feature_overlap", message: feature}}, 1_000
    assert feature =~ "Across features commands, delivery"
    assert feature =~ "ticket #41 overlaps open PR #72"

    assert :ok = OverlapReviewer.before_dispatch(%Issue{identifier: "41", title: "Persist command delivery receipts", description: "Use src/lib/receipt.ex and Receipt.persist/1"})
    assert_receive {:wake, %{kind: "work_overlap", action: "Extend existing open PR #72", finding_key: "work-dispatch"}}, 1_000
    assert_receive :comment_failed, 1_000
    send(server, :tick)
    assert_receive {:comment, 41, dispatch_body}, 1_000
    assert dispatch_body =~ "Before dispatch for #41"
    assert dispatch_body =~ "Files: `src/lib/receipt.ex`"

    pr = %{"number" => 79, "title" => "Persist command delivery receipts", "body" => "Use src/lib/receipt.ex", "head" => %{"sha" => String.duplicate("a", 40)}}
    send(server, {:event, %{topic: "ticket.42.pr.ready_for_review", pr: pr}})
    assert_receive {:wake, %{kind: "work_overlap", action: "Extend existing open PR #72", finding_key: "work-review"}}, 1_000
    assert_receive {:comment, 42, review_body}, 1_000
    assert review_body =~ "At review for #42"

    assert :ok = DecisionPubSub.broadcast_creator_overlap("41", %{command_path: "/commands/ticket%3A40%3Aprior", status: :answered})
    assert_receive {:wake, %{kind: "creator_question_overlap", message: command}}, 1_000
    assert command =~ "/commands/ticket%3A40%3Aprior"

    stop_supervised!(OverlapReviewer)
    restarted = start_supervised!({OverlapReviewer, opts})
    :sys.get_state(restarted)
    refute_received {:wake, %{kind: "feature_overlap"}}
  end
end

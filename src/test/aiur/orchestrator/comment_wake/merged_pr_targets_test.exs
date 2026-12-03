defmodule Aiur.Orchestrator.CommentWake.MergedPrTargetsTest do
  # Log capture is global; preserve the original module's serial execution.
  use ExUnit.Case, async: false
  import ExUnit.CaptureLog

  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.Orchestrator.{CommentWake, EventTopics, MergeStateWriter, State, TrackerTasks}
  alias Aiur.Orchestrator.MergedTicketReconciler.StrandedWork

  defp base_state do
    %State{
      running: %{},
      completed: MapSet.new(),
      claimed: MapSet.new(),
      retry_attempts: %{},
      queue_store: nil,
      last_polled_issues: %{},
      todo_over_capacity_alert_active: false,
      agent_totals: nil,
      agent_rate_limits: nil,
      codex_totals: nil,
      codex_rate_limits: nil,
      poll_interval_ms: 60_000,
      max_concurrent_agents: nil,
      session_max_concurrent_agents: nil,
      effective_concurrent_agents: nil,
      load_envelope_state: %{last_decrease_ms: nil, cpu_snapshot: nil},
      next_poll_due_at_ms: nil,
      poll_check_in_progress: nil,
      tick_timer_ref: nil,
      tick_token: nil,
      initial_dispatch_cycle: false,
      github_connectivity: %{},
      github_poll_delays: %{}
    }
  end

  describe "mark_pr_merged_issue_done/2" do
    test "a merged PR whose ticket has other open PRs routes it to rework, never done, with no terminal teardown" do
      # The live webhook path (EventTopics {:pr_merged, id}) calls this without a
      # precomputed target_state, so the merge must not terminalize a ticket that
      # still has another open PR carrying CHANGES_REQUESTED: it lands in rework,
      # the running entry survives (no session clear / terminate / blockee resume),
      # and the remaining PR's findings stay dispatchable.
      issue = %Issue{
        id: "issue-remaining-open",
        identifier: "2307",
        state: "in-progress",
        tracker_identity: tracker_identity("2307")
      }

      state = %{
        base_state()
        | running: %{
            issue.id => %{pid: nil, ref: nil, identifier: issue.identifier, issue: issue}
          },
          claimed: MapSet.new([issue.id])
      }

      parent = self()

      result =
        CommentWake.mark_pr_merged_issue_done(state, issue.identifier,
          pr_body: "Closes #2307",
          merged_by_login: "its-everdred",
          update_issue_state_fun: fn identifier, state_name ->
            send(parent, {:transition, identifier, state_name})
            :ok
          end,
          observe_membership_fun: fn _identity, _lc ->
            send(parent, :membership_recorded)
            :ok
          end,
          resume_blockees_fun: fn current_state, _identifier ->
            send(parent, :blockees_resumed)
            current_state
          end,
          merger_allowed_fun: fn _login -> true end,
          open_pull_requests_fun: fn _identifier ->
            {:ok,
             [
               %{
                 "number" => 2318,
                 "head" => %{"ref" => "aiur/2307-agents-run-stale-budget"},
                 "review_decision" => "CHANGES_REQUESTED"
               }
             ]}
          end,
          # #2450: a CHANGES_REQUESTED verdict alone is not a rework signal —
          # the remaining PR must also carry genuinely unresolved review threads
          # for the ticket to land in rework.
          unresolved_threads_fetcher: fn _pr -> {:ok, [%{"id" => "thread-1"}]} end
        )

      assert_receive {:transition, "2307", "rework"}, 1000
      refute_receive {:transition, "2307", "done"}, 100
      refute_receive :membership_recorded, 100
      refute_receive :blockees_resumed, 100
      assert Map.has_key?(result.running, issue.id)
      assert MapSet.member?(result.claimed, issue.id)
    end

    test "a refs-only merge logs store unavailability without an attention alert and clears merge-queued" do
      issue = %Issue{
        id: "issue-refs-only",
        identifier: "176",
        state: "human-review",
        labels: ["agent:human-review", "agent:merge-queued"],
        tracker_identity: tracker_identity("176")
      }

      state = %{
        base_state()
        | running: %{
            issue.id => %{pid: nil, ref: nil, identifier: issue.identifier, issue: issue}
          },
          claimed: MapSet.new([issue.id])
      }

      parent = self()

      log =
        capture_log(fn ->
          result =
            CommentWake.mark_pr_merged_issue_done(state, issue.identifier,
              pr_body: "Refs #176 (six operator gates remain)",
              pr_number: 901,
              pr_url: "https://github.com/owner/repo/pull/901",
              repository: "owner/repo",
              repo_fun: fn -> "owner/repo" end,
              merged_by_login: "its-everdred",
              fetch_issue_states_fun: fn ["176"] -> {:ok, [issue]} end,
              mark_ticket_reconciled_fun: fn "owner/repo#901", "176" ->
                send(parent, :reconciliation_marker_attempted)
                {:error, {:store_unavailable, :test}}
              end,
              remove_merge_queued_label_fun: fn identifier, label ->
                send(parent, {:label_removed, identifier, label})
                :ok
              end,
              update_issue_state_fun: fn identifier, target ->
                send(parent, {:transition, identifier, target})
                :ok
              end,
              create_comment_fun: fn identifier, body ->
                send(parent, {:triage_comment, identifier, body})
                :ok
              end,
              emit_alert_fun: fn name, _opts -> send(parent, {:alert, name}) end,
              merger_allowed_fun: fn _login -> true end,
              open_pull_requests_fun: fn _identifier -> {:ok, []} end
            )

          assert result == state
        end)

      assert log =~ "step=reconciliation_marker"
      assert log =~ "store_unavailable"
      refute log =~ "merge_terminal_write_failed"
      assert_received :reconciliation_marker_attempted
      assert_received {:label_removed, "176", "agent:merge-queued"}
      refute_received {:alert, "ticket.176.agent.attention.merge_reference_bookkeeping_failed"}
      assert_receive {:triage_comment, "176", body}, 1000
      assert body =~ "PR 901 referencing this ticket merged"
      refute_received {:alert, "ticket.176.agent.attention.merge_terminal_write_failed"}
      assert_received {:transition, "176", "todo"}
      refute_receive :membership_recorded, 100
      refute_receive :session_cleared, 100
      refute_receive :blockees_resumed, 100
      assert Map.has_key?(state.running, issue.id)
      assert MapSet.member?(state.claimed, issue.id)
    end

    test "a cross-branch reference leaves a surviving PR and its queue marker alone" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Refs #176",
        head_ref: "aiur/177-other-ticket",
        pr_number: 902,
        repository: "owner/repo",
        merged_by_login: "its-everdred",
        open_pull_requests_fun: fn "176" ->
          send(parent, :checked_for_surviving_pr)
          {:ok, [%{"number" => 901, "review_decision" => "APPROVED"}]}
        end,
        reviews_fetcher: fn _ -> {:ok, []} end,
        update_issue_state_fun: fn _, _ -> flunk("a reference from another branch must not reroute the active PR") end,
        fetch_issue_states_fun: fn _ -> flunk("the related PR must not clear queue labels") end,
        mark_ticket_reconciled_fun: fn _, _ -> :ok end,
        create_comment_fun: fn "176", _ -> :ok end,
        merger_allowed_fun: fn _ -> true end
      )

      assert_received :checked_for_surviving_pr
    end

    test "concurrent reference and final merge events use their own transition results" do
      parent = self()
      issue = %Issue{id: "176", identifier: "176", state: "human-review"}
      state = %{base_state() | snapshot_key: self()}

      common = [
        head_ref: "aiur/176-one-ticket",
        repository: "owner/repo",
        completed_issue: issue,
        merged_by_login: "its-everdred",
        merger_allowed_fun: fn _ -> true end,
        fetch_issue_states_fun: fn _ -> {:ok, [issue]} end,
        mark_ticket_reconciled_fun: fn _, _ -> :ok end,
        create_comment_fun: fn _, _ -> :ok end,
        open_pull_requests_fun: fn _ -> {:ok, []} end,
        post_deploy_checklist_status_fun: fn -> :ok end,
        post_deploy_checks_fun: fn -> [] end,
        resume_blockees_fun: fn current, _ -> current end,
        update_issue_state_fun: fn "176", target ->
          send(parent, {:merge_write, target, self()})

          if target == "todo" do
            receive do
              :continue_reference -> :ok
            after
              3_000 -> {:error, :test_timeout}
            end
          else
            :ok
          end
        end
      ]

      state = CommentWake.mark_pr_merged_issue_done(state, "176", Keyword.merge(common, pr_body: "Refs #176", pr_number: 903))
      assert_receive {:merge_write, "todo", first}, 1000
      state = CommentWake.mark_pr_merged_issue_done(state, "176", Keyword.merge(common, pr_body: "Closes #176", pr_number: 904))
      refute_received {:merge_write, "done", _}

      send(first, :continue_reference)
      assert {ref, _} = Enum.find(state.tracker_tasks, fn {_ref, job} -> job.key == {:merged_comment, "176"} end)
      assert_receive {^ref, result}, 1000
      assert {:handled, state} = TrackerTasks.result(state, ref, result)

      assert_receive {:merge_write, "done", _}, 1000
      assert {ref, _} = Enum.find(state.tracker_tasks, fn {_ref, job} -> job.key == {:merged_comment, "176"} end)
      assert_receive {^ref, result}, 1000
      assert {:handled, next} = TrackerTasks.result(state, ref, result)
      assert next.last_polled_issues["176"].state == "done"
    end

    test "a refs-only merge keeps merge-queued if removing it would leave no agent state label" do
      parent = self()
      issue = %Issue{id: "176", identifier: "176", labels: ["agent:merge-queued"]}

      assert :ok =
               MergeStateWriter.clear_nonterminal_merge_queued("176",
                 label_prefix: "agent",
                 fetch_issue_states_fun: fn ["176"] -> {:ok, [issue]} end,
                 remove_merge_queued_label_fun: fn identifier, label ->
                   send(parent, {:label_removed, identifier, label})
                   :ok
                 end
               )

      refute_received {:label_removed, "176", "agent:merge-queued"}
    end

    # #2609 fail-safe direction: no body is no closing evidence. The poll-cycle
    # reconciler reads the merge record's own body and closes a genuinely
    # closing ticket on the next pass, so leaving it open costs a poll; closing
    # it wrongly costs the operator their checklist.
    test "a merged PR with an empty body leaves its ticket open" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: nil,
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "human-review"}, 1000
      refute_receive {:transition, "176", "done"}, 100
    end

    test "only the final own-branch PR with Closes #176 completes the ticket" do
      parent = self()

      opts = [
        head_ref: "aiur/176-accepted-work",
        merged_by_login: "its-everdred",
        emit_alert_fun: fn _, _ -> :ok end,
        update_issue_state_fun: fn identifier, target ->
          send(parent, {:transition, identifier, target})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      ]

      CommentWake.mark_pr_merged_issue_done(base_state(), "176", Keyword.put(opts, :pr_body, "Round 2 review feedback. Acceptance checks are pending."))
      refute_received {:transition, _, _}

      CommentWake.mark_pr_merged_issue_done(base_state(), "176", Keyword.put(opts, :pr_body, "Closes #176"))
      assert_received {:transition, "176", "done"}
    end

    test "an empty-body own-branch merge completes the ticket when GitHub supplies the closing body" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "",
        head_ref: "aiur/176-accepted-work",
        pr_number: 250,
        repository: "owner/repo",
        fetch_merge_closing_evidence_fun: fn "owner/repo", 250, _opts ->
          send(parent, :looked_up_closing_evidence)
          {:ok, "Closes #176", []}
        end,
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        clear_session_handle_fun: fn _identifier -> :ok end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive :looked_up_closing_evidence, 1000
      assert_receive {:transition, "176", "done"}, 1000
    end

    test "a webhook merge with unavailable closing evidence leaves its ticket open and raises one attention" do
      parent = self()

      event = %{
        topic: "ticket.176.pr.merged",
        repository: "owner/repo",
        pr: %{"number" => 250, "head" => %{"ref" => "aiur/176-accepted-work"}, "merged_by" => %{"login" => "its-everdred"}}
      }

      opts =
        event
        |> EventTopics.pr_merged_opts()
        |> Keyword.merge(
          fetch_merge_closing_evidence_fun: fn "owner/repo", 250, _opts ->
            send(parent, :closing_evidence_unavailable)
            {:error, :timeout}
          end,
          update_issue_state_fun: fn _, target -> flunk("unexpected transition to #{target}") end,
          open_pull_requests_fun: fn _ -> flunk("unexpected open PR lookup") end,
          merger_allowed_fun: fn _ -> true end,
          emit_alert_fun: fn topic, opts -> send(parent, {topic, opts}) end
        )

      state = base_state()
      assert StrandedWork.mark_merged(state, "176", opts) == state
      assert_received :closing_evidence_unavailable
      assert_received {"ticket.176.agent.attention.merge_closing_evidence_missing", alert}
      assert alert[:needs_attention]
      assert alert[:message] =~ "PR #250"
      refute_received {"ticket.176.agent.attention.merge_closing_evidence_missing", _}
    end

    test "a Refs marker on its ticket branch requeues the ticket" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Refs #176\n(merge does not close the ticket)",
        head_ref: "aiur/176-accepted-work",
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_received {:transition, "176", "todo"}
      refute_receive {:transition, "176", "done"}, 1000
    end

    # A body naming the ticket mid-prose is not a closing keyword either — the
    # parser is deliberately no wider than GitHub's own rule.
    test "a merged PR that mentions the ticket without a keyword leaves it open" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Delivers the non-live half of #176; see the checklist there.",
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "human-review"}, 1000
      refute_receive {:transition, "176", "done"}, 100
    end

    test "a same-repository qualified closing keyword still closes the ticket" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Closes aiur-team/aiur#176",
        repo_fun: fn -> "aiur-team/aiur" end,
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        clear_session_handle_fun: fn _identifier -> :ok end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "done"}, 1000
    end

    test "a closing keyword naming another repository's issue does not close this ticket" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Closes other-org/other-repo#176",
        repo_fun: fn -> "aiur-team/aiur" end,
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "human-review"}, 1000
      refute_receive {:transition, "176", "done"}, 100
    end

    # A closing keyword for a *different* ticket is not a closing keyword for
    # this one: the branch names the ticket, the body has to name it too.
    test "a closing keyword for a different ticket does not close this one" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Closes #999",
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "human-review"}, 1000
      refute_receive {:transition, "176", "done"}, 100
    end

    # A failing repository lookup must not fail the merge route: bare `#N` —
    # what every Aiur PR description carries — still closes normally.
    test "a raising repository lookup still lets a bare closing keyword close the ticket" do
      parent = self()

      CommentWake.mark_pr_merged_issue_done(base_state(), "176",
        pr_body: "Closes #176",
        repo_fun: fn -> raise "origin unavailable" end,
        merged_by_login: "its-everdred",
        update_issue_state_fun: fn identifier, state_name ->
          send(parent, {:transition, identifier, state_name})
          :ok
        end,
        clear_session_handle_fun: fn _identifier -> :ok end,
        merger_allowed_fun: fn _login -> true end,
        open_pull_requests_fun: fn _identifier -> {:ok, []} end
      )

      assert_receive {:transition, "176", "done"}, 1000
    end
  end

  defp tracker_identity(identifier) do
    %TrackerIdentity{
      version: 1,
      status: :joinable,
      kind: :github,
      owner: "owner",
      repository: "repository",
      provider_id: "I-#{identifier}",
      identifier: identifier,
      reason: nil
    }
  end
end

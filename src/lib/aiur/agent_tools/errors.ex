defmodule Aiur.AgentTools.Errors do
  @moduledoc """
  Error payload catalog for dynamic tool failures.
  """

  alias Aiur.AgentTools.{AgentEventErrors, AgentLifecycleErrors, HistoryExportErrors}
  alias Aiur.AgentTools.Response

  @spec payload(term()) :: map()
  def payload({:history_export, reason}), do: HistoryExportErrors.payload(reason)

  def payload({:no_change, reason}),
    do: %{"error" => %{"reason" => "no_change_#{reason_code(reason)}", "message" => no_change_message(reason)}}

  def payload({:publication, :base_commit_changed}),
    do: %{
      "error" => %{
        "reason" => "publication_base_commit_changed",
        "message" =>
          "The authorized base branch moved. Fetch the same authorized base ref, rebase your ticket branch onto its current head, rerun the required local checks and `aiur pre-pr`, then retry with the new full base SHA."
      }
    }

  def payload({:publication, :pull_request_base_changed}),
    do: %{
      "error" => %{
        "reason" => "publication_pull_request_base_changed",
        "message" => "The PR base moved after your checks. Refresh the base SHA, rebase your ticket branch if needed, rerun local checks and `aiur pre-pr`, refresh the PR body, and retry the handoff."
      }
    }

  def payload({:publication, :review_url_placeholder_missing}),
    do: %{"error" => %{"reason" => "publication_review_url_placeholder_missing", "message" => "Add `Review: pending` under `## Agent review` in the complete PR body, then retry the review handoff."}}

  def payload({:publication, reason}),
    do: %{"error" => %{"reason" => "publication_#{inspect(reason)}", "message" => "Daemon publication failed; the branch was not handed off as a ready pull request."}}

  def payload(:invalid_epic_arguments),
    do: %{
      "error" => %{
        "message" => "Invalid epic arguments; choose an epic or clear, without actor or source fields."
      }
    }

  def payload({:unknown_epic, epic, known}),
    do: %{
      "error" => %{
        "message" => "Unknown general epic #{inspect(epic)}",
        "epic" => epic,
        "known" => known
      }
    }

  def payload(:epic_overrides_unavailable),
    do: %{"error" => %{"message" => "Epic overrides unavailable; no assignments were changed."}}

  def payload(:epic_overrides_outcome_unknown),
    do: %{
      "error" => %{
        "message" => "Epic write outcome is unknown. Retry the identical set to observe changed or unchanged."
      }
    }

  def payload(:epic_config_unavailable),
    do: %{"error" => %{"message" => "Epic config unavailable; no default catalog is assumed."}}

  def payload(:feature_writer_unavailable),
    do:
      feature_error(
        "feature_writer_unavailable",
        "Feature writer unavailable; use the daemon-bound agent tool."
      )

  def payload(:feature_tool_needs_github_issue),
    do:
      feature_error(
        "feature_tool_needs_github_issue",
        "Feature tools require a bound numeric GitHub issue identifier."
      )

  def payload(:invalid_feature_arguments),
    do:
      feature_error(
        "invalid_feature_arguments",
        "Invalid feature arguments; actor and source cannot be supplied."
      )

  def payload({:invalid_feature_arguments, message}),
    do: feature_error("invalid_feature_arguments", message)

  def payload({:agent_cannot_use_feature_op, op}),
    do: feature_error("agent_cannot_use_feature_op", "Feature #{op} is operator-only.")

  def payload({:backfill_cannot_use_feature_op, op}),
    do: feature_error("backfill_cannot_use_feature_op", "Backfill cannot use feature #{op}.")

  def payload(:missing_query) do
    %{
      "error" => %{
        "message" => "`linear_graphql` requires a non-empty `query` string."
      }
    }
  end

  def payload(:linear_graphql_unavailable),
    do: %{"error" => %{"message" => "Linear GraphQL is unavailable in this runtime."}}

  def payload(:invalid_arguments) do
    %{
      "error" => %{
        "message" => "`linear_graphql` expects either a GraphQL query string or an object with `query` and optional `variables`."
      }
    }
  end

  def payload(:invalid_review_thread_reply_arguments) do
    %{
      "error" => %{
        "message" => "`aiur_reply_review_thread` expects an object with non-empty `review_thread_id` and `body` strings."
      }
    }
  end

  def payload(:invalid_review_thread_resolution_arguments) do
    %{
      "error" => %{
        "message" => "`aiur_resolve_review_thread` expects an object with non-empty `review_thread_id` and `terminal_reply_body` strings."
      }
    }
  end

  def payload(:missing_review_thread_id),
    do: %{"error" => %{"message" => "`review_thread_id` is required."}}

  def payload(:missing_review_thread_terminal_reply_body),
    do: %{"error" => %{"message" => "`terminal_reply_body` is required."}}

  def payload(:review_thread_tool_unavailable),
    do: %{"error" => %{"message" => "GitHub review thread tools are unavailable in this runtime."}}

  def payload(:missing_review_thread_body),
    do: %{"error" => %{"message" => "`aiur_reply_review_thread.body` is required."}}

  def payload({:review_thread_reply_not_verified, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread reply was not verified.",
        "reason" => "review_thread_reply_not_verified",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:review_thread_resolution_not_permitted, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread resolution was not permitted by the configured token.",
        "reason" => "review_thread_resolution_not_permitted",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:review_thread_not_resolved, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread resolution did not report a resolved thread.",
        "reason" => "review_thread_not_resolved",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:review_thread_resolution_precondition_failed, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread resolution precondition failed.",
        "reason" => "review_thread_resolution_precondition_failed",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:review_thread_resolution_not_authorized, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread resolution is outside the CODEOWNERS trust boundary.",
        "reason" => "review_thread_resolution_not_authorized",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:review_thread_resolution_ownership_unavailable, detail}) do
    %{
      "error" => %{
        "message" => "GitHub review thread resolution paused because CODEOWNER authority could not be determined.",
        "reason" => "review_thread_resolution_ownership_unavailable",
        "detail" => Response.jsonable(detail)
      }
    }
  end

  def payload({:github_graphql_errors, errors}) do
    %{
      "error" => %{
        "message" => "GitHub GraphQL request failed.",
        "reason" => "github_graphql_errors",
        "errors" => Response.jsonable(errors)
      }
    }
  end

  def payload(:invalid_alert_arguments) do
    %{
      "error" => %{
        "message" => "`emit_alert` expects an object with non-empty `name`, `message`, and `reason` strings plus a boolean `needs_attention`."
      }
    }
  end

  def payload(:missing_alert_name),
    do: %{"error" => %{"message" => "`emit_alert.name` is required."}}

  def payload(:missing_alert_message),
    do: %{"error" => %{"message" => "`emit_alert.message` is required."}}

  def payload(:missing_alert_reason),
    do: %{"error" => %{"message" => "`emit_alert.reason` is required."}}

  def payload(:missing_alert_needs_attention),
    do: %{"error" => %{"message" => "`emit_alert.needs_attention` must be true or false."}}

  def payload(:system_scope_reserved) do
    %{
      "error" => %{
        "message" => "`emit_alert` may not emit system-owned alerts under `task.*`, `agent.*`, or `chat.*`."
      }
    }
  end

  def payload(:alert_emitter_unavailable) do
    %{
      "error" => %{
        "message" => "`emit_alert` is unavailable in the current runtime context."
      }
    }
  end

  def payload(:event_publisher_unavailable) do
    %{
      "error" => %{
        "message" => "`emit_event` is unavailable in the current runtime context."
      }
    }
  end

  def payload({:decision_rejected, {:decision_invalid, {:option_media_missing, option_ids}}} = reason) do
    %{
      "error" => %{
        "message" =>
          "Command not raised: this project requires media (an image path or URL) on every option. " <>
            "Add `media` to these options and raise it again: #{Enum.join(option_ids, ", ")}.",
        "reason" => inspect(reason)
      }
    }
  end

  def payload({:decision_rejected, reason}) do
    error = %{
      "message" => "Decision request was rejected by the durable DecisionStore.",
      "reason" => inspect(reason)
    }

    %{"error" => decision_rejection_hint(error, reason)}
  end

  def payload({:decision_lifecycle_rejected, reason}) do
    %{
      "error" => %{
        "message" => "Decision lifecycle event was rejected by the durable DecisionStore.",
        "reason" => inspect(reason)
      }
    }
  end

  def payload(:no_issue_identifier), do: AgentLifecycleErrors.payload(:no_issue_identifier)

  def payload(reason)
      when reason in [
             :invalid_event_arguments,
             :missing_event_name,
             :missing_event_message,
             :invalid_report_progress,
             :event_name_not_in_allowlist,
             :missing_topic_pattern,
             :invalid_topic_pattern,
             :agent_subscription_scope_forbidden,
             :subscriber_unavailable,
             :unsubscriber_unavailable
           ],
      do: AgentEventErrors.payload(reason)

  def payload(:missing_issue_number),
    do: %{"error" => %{"message" => "`issue_number` is required."}}

  def payload(:invalid_issue_number),
    do: %{"error" => %{"message" => "`issue_number` must be a positive integer."}}

  def payload(:blocker_declarer_unavailable),
    do: AgentLifecycleErrors.payload(:blocker_declarer_unavailable)

  def payload({:stale_review_base, detail}),
    do: AgentLifecycleErrors.payload({:stale_review_base, detail})

  def payload(:ticket_state_setter_unavailable),
    do: AgentLifecycleErrors.payload(:ticket_state_setter_unavailable)

  def payload({:draft_pr_cannot_enter_state, state, number}),
    do: AgentLifecycleErrors.payload({:draft_pr_cannot_enter_state, state, number})

  def payload(:missing_ticket_state), do: AgentLifecycleErrors.payload(:missing_ticket_state)
  def payload(:invalid_ticket_state), do: AgentLifecycleErrors.payload(:invalid_ticket_state)

  def payload({:unsettable_ticket_state, state}),
    do: AgentLifecycleErrors.payload({:unsettable_ticket_state, state})

  def payload(:unblocker_unavailable), do: AgentLifecycleErrors.payload(:unblocker_unavailable)

  def payload(:cycle_detected),
    do: %{
      "error" => %{
        "message" => "Declaring this blocker would create a dependency cycle. Resolve the chain before declaring."
      }
    }

  def payload(:blocker_not_found),
    do: %{
      "error" => %{"message" => "Blocker issue does not exist or is not visible to Aiur's token."}
    }

  def payload(:rate_limited),
    do: %{"error" => %{"message" => "Cycle pre-check exhausted API budget; retry later."}}

  def payload(:permission_denied),
    do: %{
      "error" => %{"message" => "Aiur's GitHub token lacks Issues:write scope for this repo."}
    }

  def payload(:coordination_indeterminate),
    do: %{
      "error" => %{
        "message" => "Coordination admission timed out and may already have been accepted. Do not retry until authoritative state is checked.",
        "reason" => "coordination_indeterminate"
      }
    }

  def payload(:coordination_overloaded),
    do:
      coordination_payload(
        "Coordination work is at capacity; wait for pending work to drain before retrying.",
        :coordination_overloaded
      )

  def payload(:coordination_unavailable),
    do:
      coordination_payload(
        "Coordination work is temporarily unavailable; retry after the coordinator recovers.",
        :coordination_unavailable
      )

  def payload(:coordination_timeout),
    do:
      coordination_payload(
        "Coordination work exceeded its configured operation timeout.",
        :coordination_timeout
      )

  def payload({:coordination_task_exit, detail}),
    do:
      coordination_payload(
        "Coordination work exited before returning a terminal result.",
        :coordination_task_exit,
        detail
      )

  def payload({:coordination_operation_exception, detail}),
    do:
      coordination_payload(
        "Coordination work raised before returning a terminal result.",
        :coordination_operation_exception,
        detail
      )

  def payload({:coordination_operation_failure, kind, detail}),
    do:
      coordination_payload(
        "Coordination work failed before returning a terminal result.",
        :coordination_operation_failure,
        %{kind: kind, detail: detail}
      )

  def payload(:custom_event_quota_exceeded) do
    %{
      "error" => %{
        "message" => "`emit_event` over the per-turn custom.* quota. Wait for the next turn or use a non-`custom.*` name."
      }
    }
  end

  def payload(:progress_cap_exceeded) do
    %{
      "error" => %{
        "message" => "`emit_event` over the per-turn `progress` cap (2 per turn). Wait for the next phase boundary to emit again."
      }
    }
  end

  def payload(:status_note_cap_exceeded),
    do: %{"error" => %{"message" => "`emit_event` over the per-turn `progress.status` cap (6 per turn). Update the note at the next checkpoint."}}

  def payload(:invalid_variables) do
    %{
      "error" => %{
        "message" => "`linear_graphql.variables` must be a JSON object when provided."
      }
    }
  end

  def payload(:missing_linear_api_token) do
    %{
      "error" => %{
        "message" => "Aiur is missing Linear auth. Set `linear.api_key` in `.aiur/config` or export `LINEAR_API_KEY`."
      }
    }
  end

  def payload({:linear_api_status, status}) do
    %{
      "error" => %{
        "message" => "Linear GraphQL request failed with HTTP #{status}.",
        "status" => status
      }
    }
  end

  def payload({:linear_api_request, reason}) do
    %{
      "error" => %{
        "message" => "Linear GraphQL request failed before receiving a successful response.",
        "reason" => inspect(reason)
      }
    }
  end

  def payload({reason, message})
      when reason in [
             :no_op_rework,
             :stale_pr_body_evidence,
             :agent_review_evidence_missing,
             :missing_passing_pre_pr,
             :pr_evidence_unavailable,
             :rework_findings_unaddressed,
             :pull_request_conflicting,
             :override_handoff_unconfirmed,
             :status_note_invalid,
             :ci_wait_work_unpublished,
             :executor_message_pending,
             :handoff_fence_unavailable
           ] and is_binary(message) do
    %{"error" => %{"message" => message, "reason" => Atom.to_string(reason)}}
  end

  def payload(reason) do
    %{
      "error" => %{
        "message" => "Aiur tool execution failed.",
        "reason" => inspect(reason)
      }
    }
  end

  defp decision_rejection_hint(error, {:decision_invalid, {:media, :too_many}}) do
    hint =
      "Each prompt or option supports up to 128 audio-only items or 8 items otherwise. " <>
        "Split clips across options, or link one review page as a single `embed` item on a host allowed by `decisions.embed_hosts`."

    Map.put(error, "hint", hint)
  end

  defp decision_rejection_hint(error, _reason), do: error

  defp coordination_payload(message, reason, detail \\ nil) do
    error = %{"message" => message, "reason" => Atom.to_string(reason)}

    %{
      "error" => if(is_nil(detail), do: error, else: Map.put(error, "detail", Response.jsonable(detail)))
    }
  end

  defp feature_error(code, message), do: %{"error" => %{"code" => code, "message" => message}}

  defp reason_code({:missing, key}), do: "missing_#{key}"
  defp reason_code(reason), do: to_string(reason)

  defp no_change_message({:missing, key}), do: "`aiur_finish_no_change.#{key}` is required; no handoff was made."
  defp no_change_message(:invalid_commit), do: "Commit must be a full 40-character SHA; no handoff was made."
  defp no_change_message(:invalid_arguments), do: "`aiur_finish_no_change` expects commit, command, and output evidence."
  defp no_change_message(:unavailable), do: "No-change handoff is unavailable in this runtime."
  defp no_change_message(reason), do: "No-change handoff failed: #{inspect(reason)}"
end

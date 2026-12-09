defmodule Aiur.Tracker.StateTransitions do
  @moduledoc "Legal lifecycle transitions grouped by the writer that owns them."

  @working ~w(todo in-progress rework)
  @waiting ~w(ci-wait human-review merging)
  @terminal ~w(done cancelled budget-exhausted)
  @open @working ++ @waiting ++ ["error"]
  @all [:none | @open ++ @terminal]
  @worker_sources @working ++ ~w(ci-wait human-review error)

  # Recovery writers can repair more source states than the normal dispatch path.
  # The caller still supplies the evidence or hold checks required for recovery.
  @rows [
    {:agent_tool, @worker_sources, ~w(in-progress ci-wait human-review rework error)},
    {:turn_loop, @worker_sources, ~w(ci-wait human-review rework error)},
    # Only the verified no-change handoff may use this writer to complete a worker ticket.
    {:verified_no_change, @worker_sources, ["done"]},
    {:turn_loop, @open, ["todo"]},
    {:auto_resume, @working ++ ["error"], ["todo"]},
    {:build_queue, [:none], ["todo"]},
    {:build_queue, ["todo"], [:none]},
    {:closed_issue_repair, @all, @terminal},
    {:cli_todo, [:none, "error"], ["todo"]},
    {:cli_todo, ["todo"], [:none]},
    {:ci_lifecycle, @open, ~w(in-progress ci-wait human-review rework merging done error)},
    {:ci_lifecycle, ["done"], ["done"]},
    {:ci_lifecycle, [:none], ~w(ci-wait done)},
    {:command_wake, @worker_sources, ["rework"]},
    {:comment_wake, @open, ~w(todo rework human-review ci-wait done)},
    {:comment_wake, [:none, "done"], ["done"]},
    {:dispatcher, @working, ~w(in-progress error needs-triage)},
    {:duration_cap_release, @working, ~w(rework ci-wait human-review)},
    {:executor_rework, [:none | @open], ["rework"]},
    {:head_verdict_router, ~w(ci-wait human-review error), ["rework"]},
    {:head_verdict_router, ["rework"], ["ci-wait"]},
    {:held_conversation_release, [:none], ["todo"]},
    {:human_review, ["human-review"], ~w(todo in-progress rework ci-wait)},
    {:issue_creation, [:none], ["todo"]},
    {:issue_sync, @all, ~w(done cancelled)},
    {:issue_sync, [:none], @open},
    {:issue_sync, @open, @open},
    {:issue_sync, @terminal, @terminal},
    {:landing_watch, @waiting ++ ["error"], ["rework"]},
    {:landing_watch, ~w(ci-wait merging), ["human-review"]},
    {:lifecycle_fence, @open, @worker_sources},
    {:merged_ticket_reconciler, @all, ["done"]},
    {:merged_ticket_reconciler, @open, ~w(todo rework ci-wait human-review)},
    {:optimistic_guard, [:none | @open], ~w(todo rework in-progress)},
    {:override_recovery, [:none | @worker_sources], ["todo"]},
    {:parking, [:none | @open], ["todo"]},
    {:pause_resume, ~w(error todo), ["todo"]},
    {:retry_engine, @worker_sources, ~w(error in-progress rework ci-wait human-review)},
    {:retry_engine, ["done"], ["done"]},
    {:rework_requeue, ["rework"], ~w(ci-wait human-review)},
    {:spend_cap, @open, ["budget-exhausted"]},
    {:spend_cap, ["budget-exhausted"], ~w(todo in-progress rework budget-exhausted)},
    {:startup_claim_reconciler, ["in-progress"], ~w(todo rework ci-wait human-review)},
    {:stranded_work, @all, ["in-progress"]},
    {:ticket_consolidation, @all, ["cancelled"]},
    {:ticket_reopen, @all, ~w(todo rework)},
    {:usage_api_cancel, @open ++ ["cancelled"], ["cancelled"]}
  ]

  @transitions for {writer, sources, targets} <- @rows, source <- sources, target <- targets, into: MapSet.new(), do: {source, target, writer}

  @spec allowed?(term(), term(), term()) :: boolean()
  def allowed?(from, to, writer), do: MapSet.member?(@transitions, {from, to, writer})

  @doc false
  @spec transitions() :: [{term(), term(), atom()}]
  def transitions, do: MapSet.to_list(@transitions)
end

# Cohesion: this module composes first-turn and continuation prompts from shared guidance helpers.
defmodule Aiur.AgentRunner.TurnPrompt do
  @moduledoc false

  alias Aiur.AgentRunner.{AsyncMessagePrompt, OptimisticPrompt, OverlapPrompt, ReworkFindings, StoppedSessionPrompt}
  alias Aiur.AgentSkills.{Delivered, Preload}
  alias Aiur.{ExternalContent, Issue, PromptBuilder, TicketDetail.Workpad}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Tracker.ConversationReceipts

  defp turn_of(nil), do: ""
  defp turn_of(max_turns), do: " of #{max_turns}"

  @doc false
  @spec build_turn_prompt(Issue.t(), keyword(), pos_integer(), pos_integer() | nil) :: String.t()
  def build_turn_prompt(issue, opts, 1, _max_turns) do
    workspace = Keyword.get(opts, :workspace)
    # Keep :workspace in the builder options: the cold prompt resolves the
    # ticket's skill preload from the workspace's installed skills. A resolved
    # preload handed in as :skill_preload is reused so a session resolves its
    # skills once.
    prompt_opts = opts

    prompt =
      case first_turn_mode(issue, prompt_opts) do
        :resumed ->
          preload = skill_preload(issue, prompt_opts)
          pointer = skills_pointer(preload)
          pointer <> Delivered.newly_mapped_block(workspace, preload) <> resumed_turn_prompt() <> OptimisticPrompt.render(issue.optimistic_start)

        :continuation ->
          preload = skill_preload(issue, prompt_opts)
          Delivered.reset(workspace, preload)
          PromptBuilder.skills_block(preload) <> continuation_turn_prompt(issue, prompt_opts, continuation_reason(issue))

        :cold ->
          Delivered.reset(workspace, skill_preload(issue, prompt_opts))
          PromptBuilder.build_prompt(issue, prompt_opts)
      end

    private_conversation_guidance(issue) <>
      Aiur.Commands.render_pending_overrides(opts) <>
      prompt <>
      expedite_work(issue) <>
      workflow_stages(issue, prompt_opts) <>
      PromptBuilder.answered_decisions_prompt(Keyword.get(prompt_opts, :answered_decisions, [])) <>
      conflict_guidance(workspace) <>
      stopped_session_guidance(issue, prompt_opts, workspace) <>
      AsyncMessagePrompt.build(issue.identifier, opts) <>
      existing_workpad(issue, prompt_opts) <>
      approved_work(issue, prompt_opts) <>
      OverlapPrompt.render(issue)
  end

  def build_turn_prompt(issue, opts, turn_number, max_turns) do
    prompt = """
    Continuation guidance:

    - The previous turn completed normally, but the issue is still in an active state.
    - This is continuation turn ##{turn_number}#{turn_of(max_turns)} for the current agent run.#{noop_run_bullet(opts)}
    - Resume from the current workspace and workpad state instead of restarting from scratch.
    - The original task instructions and prior turn context are already present in this thread, so do not restate them before acting.
    #{planning_to_work_transition_bullet("If you just completed")}
    #{menu_suppression_bullet()}
    - If manual `scripts/aiurdev --test` / `--test3` is blocked inside this agent workspace, stop that verification path and report it; do not retry from `/tmp`, a copied harness, or another clone.
    - Focus on the remaining ticket work and do not end the turn while the issue stays active unless you are truly blocked.
    #{PromptBuilder.integration_branch_restatement()}
    #{PromptBuilder.merge_policy_restatement()}
    #{PromptBuilder.rename_test_audit_restatement()}
    """

    private_conversation_guidance(issue) <>
      Aiur.Commands.render_pending_overrides(opts) <>
      newly_mapped_skills(issue, opts) <>
      prompt <>
      OptimisticPrompt.render(issue.optimistic_start) <>
      AsyncMessagePrompt.build(issue.identifier, opts) <>
      approved_work(issue, opts) <>
      OverlapPrompt.render(issue)
  end

  # The dispatcher names the renderer, whose sources sit above agent turns. It also carries the
  # dispatch-time blockers, which refreshed issues lack. Both survive a daemon handoff.
  defp approved_work(issue, opts) do
    case Keyword.get(opts, :approved_work_prompt) do
      {renderer, blockers} -> renderer.render(%{issue | blocked_by: blockers}, opts)
      nil -> ""
    end
  end

  defp newly_mapped_skills(issue, opts) do
    case Keyword.get(opts, :workspace) do
      workspace when is_binary(workspace) -> Delivered.newly_mapped_block(workspace, skill_preload(issue, opts))
      _no_workspace -> ""
    end
  end

  defp private_conversation_guidance(issue) do
    if ConversationReceipts.private?(issue) do
      """
      This issue backs a private host conversation. Use this conversation for replies and progress.
      Keep host messages, logs, and their contents out of GitHub issues, comments, PRs, commits, and other public destinations.
      This overrides ticket-workflow directions to post a public workpad or publish the conversation's contents.

      """
    else
      ""
    end
  end

  defp expedite_work(%Issue{expedite_work: work}) when is_binary(work), do: "\nFast lane workflow. #{work}\n"
  defp expedite_work(_issue), do: ""

  # The dispatcher names the workflow engine module; the ticket's instance names the stage to work on (#8294).
  defp workflow_stages(%Issue{id: id}, opts) when is_binary(id) do
    case Keyword.get(opts, :workflow_stages) do
      engine when is_atom(engine) and not is_nil(engine) -> engine.stage_prompt(id)
      _ -> ""
    end
  end

  defp workflow_stages(_issue, _opts), do: ""

  # A continuation first turn belongs to a new session that still needs the
  # skills its ticket maps to. A resumed session's thread once held them, but
  # compaction may have dropped the text, so it gets only a pointer (#7868).
  defp skills_pointer(nil), do: ""
  defp skills_pointer(%Preload{} = preload), do: Preload.pointer_block(preload)

  defp skill_preload(issue, opts) do
    case Keyword.get(opts, :skill_preload) do
      %Preload{} = preload ->
        preload

      _unset ->
        case Keyword.get(opts, :workspace) do
          workspace when is_binary(workspace) -> Preload.resolve(issue, workspace)
          _no_workspace -> nil
        end
    end
  end

  defp conflict_guidance(workspace) when is_binary(workspace) do
    workspace
    |> Path.join("logs/before-run-merge-conflict.md")
    |> File.read()
    |> case do
      {:ok, note} -> render_conflict_guidance(note)
      {:error, _missing_or_unreadable_note} -> ""
    end
  end

  defp conflict_guidance(_workspace), do: ""

  defp stopped_session_guidance(issue, opts, workspace) do
    if (Keyword.get(opts, :prior_work, false) or rework_state?(issue.state)) and not Keyword.get(opts, :resumed, false) do
      StoppedSessionPrompt.render(workspace, issue.identifier, issue.state)
    else
      ""
    end
  end

  defp render_conflict_guidance(note) do
    case String.split(note, "## Conflicting files\n", parts: 2) do
      [_heading, file_section] ->
        files =
          file_section
          |> String.split("\n")
          |> Enum.map(&String.trim/1)
          |> Enum.filter(&String.starts_with?(&1, "- "))
          |> Enum.map(&String.trim_leading(&1, "- "))

        if files == [] do
          ""
        else
          """

          Base merge conflict from preflight:
          Merge `origin/$AIUR_BASE_BRANCH` and resolve these files before continuing:
          #{Enum.map_join(files, "\n", &"- `#{String.replace(&1, "`", "\\`")}`")}
          """
        end

      [_missing_or_legacy_heading] ->
        ""
    end
  end

  # #2806: on a no-op run the old prompt pushed the agent HARDER to find work
  # that did not exist, and two consecutive prompts were byte-identical but for
  # `#N`. Name the run of unproductive turns and the bound that will end it, so
  # the agent's correct answer ("nothing left to do") is an accepted outcome
  # rather than something the next identical prompt argues with.
  #
  # This bullet is Aiur talking about its own bound, not new input, so
  # `Aiur.AgentRunner.TurnProgress.prompt_digest/1` strips it (it matches on the
  # "- Aiur observed that the last N turn" opening). Keep that opening intact if
  # this wording changes, or the no-op counter can never reach its cap.
  defp noop_run_bullet(opts) do
    case Keyword.get(opts, :turn_progress) do
      %{consecutive_noops: noops} when is_integer(noops) and noops > 0 ->
        "\n    - Aiur observed that the last #{noops} turn(s) changed nothing it can see: no commit, no push, " <>
          "no working-tree change, and no ticket label change. If there is genuinely no remaining agent work, " <>
          "say so plainly and end the turn — do NOT invent work, re-read files you already read, or push a " <>
          "no-op commit to prove liveness. If your pull request is a draft that a stop rule or a gate outside " <>
          "this ticket keeps from being ready, hand it off now with " <>
          ~s|`aiur_set_ticket_state({ "state": "human-review", "outside_blocker": "<cause>" })`. | <>
          "Aiur stops this loop by itself after a few more such turns and raises an alert naming the ticket."

      _no_noop_run ->
        ""
    end
  end

  @doc """
  Which first-turn prompt a dispatch gets.

  `:resumed` wins over prior work — the codex thread was reattached, so the
  agent already has every prior turn and only needs a nudge. `:continuation`
  covers a *cold* thread that nonetheless has prior work to continue from:
  either the ticket is in `rework`, or the orchestrator recycled a ticket it had
  already run (`prior_work: true`). Everything else is a genuine cold start.
  """
  @spec first_turn_mode(Issue.t(), keyword()) :: :resumed | :continuation | :cold
  def first_turn_mode(issue, opts) do
    cond do
      Keyword.get(opts, :resumed, false) -> :resumed
      rework_state?(issue.state) -> :continuation
      Keyword.get(opts, :prior_work, false) == true -> :continuation
      true -> :cold
    end
  end

  defp continuation_reason(issue) do
    if rework_state?(issue.state), do: :rework, else: :prior_work
  end

  defp existing_workpad(issue, opts) do
    # #5701: only daemon publication needs the daemon to hand the workpad over.
    if GitHubConfig.daemon_publication?() and first_turn_mode(issue, opts) == :continuation and
         not ConversationReceipts.private?(issue) do
      reader = Keyword.get(opts, :workpad_reader, &Workpad.latest/1)

      case Issue.tracker_identity(issue) do
        nil ->
          ""

        identity ->
          render_workpad(reader.(identity))
      end
    else
      ""
    end
  end

  defp render_workpad(body) do
    case body do
      body when is_binary(body) and body != "" ->
        """

        ## Existing Agent Workpad

        The daemon read this current workpad from the ticket. Continue it and update the same comment with `aiur_publish` action `comment`.

        #{ExternalContent.wrap(body, :comment_body, nil)}
        """

      _unavailable ->
        ""
    end
  end

  # First-turn prompt for a session resumed after an aiur restart. The codex
  # thread was reattached, so the full original task + every prior turn is
  # already intact in the conversation — replaying the cold-start prompt would
  # make the agent re-discover work it has already done (the exact waste #378
  # removes). This is semantically the same nudge as an in-process continuation
  # turn, just across a restart boundary.
  defp resumed_turn_prompt do
    """
    Continuation guidance (session resumed after an aiur restart):

    - Aiur restarted and reattached this agent to its prior session, so the full original task instructions and every prior turn are already present in this thread.
    - Do not restart from scratch and do not re-read the issue, labels, or workpad to rebuild context you already have — continue from where you left off.
    - Reconcile against the current workspace and workpad state (a few things may have changed while aiur was down), then resume the remaining ticket work.
    #{planning_to_work_transition_bullet("If the prior turn completed")}
    #{menu_suppression_bullet()}
    - If manual `scripts/aiurdev --test` / `--test3` is blocked inside this agent workspace, stop that verification path and report it; do not retry from `/tmp`, a copied harness, or another clone.
    - Do not end the turn while the issue stays active unless you are truly blocked.
    #{PromptBuilder.integration_branch_restatement()}
    #{PromptBuilder.merge_policy_restatement()}
    #{PromptBuilder.rename_test_audit_restatement()}
    """
  end

  # First-turn prompt for a ticket dispatched cold in `rework`. The prior run
  # already brainstormed, planned, and implemented this ticket; it is back only
  # to address review feedback. When the codex thread is resumable the caller
  # takes the `:resumed` branch above (full prior context intact); this branch
  # is the cold-rework case. Keep the normal prompt's ticket identity and
  # operating contract, but put explicit continuation guidance first so the
  # agent does not repeat brainstorm/plan work.
  defp continuation_turn_prompt(issue, opts, reason) do
    continuation = """
    Continuation guidance (#{continuation_headline(reason)}):

    - #{continuation_why(reason)}#{abandoned_thread_note(opts)} Do NOT re-run ce-brainstorm or ce-plan and do not restart the ticket from scratch.
    - If you complete `ce-plan` while the ticket is still active, proceed directly to `ce-work` — the planning-to-work transition is authorized on active tickets without an operator message, and interactive CE phase menus do not end an autonomous ticket turn unless a real operator decision is required.
    - #{continuation_orientation(reason)}
    - Reconcile against the current workspace and workpad state before acting; a few things may have changed since the prior run.
    - You may revise the prior plan only if the new evidence makes that approach wrong — and if you do, record why in the `## Agent Workpad` before changing course.
    - If manual `scripts/aiurdev --test` / `--test3` is blocked inside this agent workspace, stop that verification path and report it; do not retry from `/tmp`, a copied harness, or another clone.
    - Do not end the turn while the issue stays active unless you are truly blocked.
    """

    continuation <>
      review_findings_section(issue, opts, reason) <>
      "\nTicket operating contract and context follow. Use them for identity, lifecycle, and repository rules; the continuation guidance above supersedes their generic cold-start phase order.\n\n" <>
      PromptBuilder.build_prompt(issue, opts)
  end

  # #4654: the findings the handback gate checks, so the worker answers the same ids. Unreadable reviews add nothing.
  defp review_findings_section(issue, opts, :rework) do
    case ReworkFindings.fetch(issue.identifier, opts) do
      {:ok, %{findings: findings}} -> ReworkFindings.prompt_section(findings)
      {:error, _reason} -> ""
    end
  end

  defp review_findings_section(_issue, _opts, :prior_work), do: ""

  # #4561: the resumed thread kept losing its transport at turn start, so Aiur dropped it.
  defp abandoned_thread_note(opts) do
    if Keyword.get(opts, :abandoned_thread, false),
      do: " The previous agent thread was abandoned after it repeatedly lost its transport at resume; this is a fresh session without that thread's history.",
      else: ""
  end

  defp continuation_headline(:rework), do: "this issue is in rework"
  defp continuation_headline(:prior_work), do: "this agent run continues prior work on this ticket"

  defp continuation_why(:rework),
    do: "This ticket was already brainstormed, planned, and implemented in a prior run; it is back in `rework` only to address review feedback."

  defp continuation_why(:prior_work),
    do: "A prior agent run on this ticket already did work (it reached its turn limit or was replaced), and this run continues it — the branch, workspace, and workpad already exist."

  defp continuation_orientation(:rework),
    do:
      "Read the existing `## Agent Workpad`, the latest Executor rework comment on the ticket, and the failing required checks on the PR's current head, then make the requested changes. " <>
        "Treat the ticket comment and failing checks as rework instructions even when the PR is approved and has no open review threads. " <>
        "If every finding is already addressed, there is nothing to rework: say so in the workpad, reply on the threads that are already satisfied, and end the turn. " <>
        "Do NOT push a commit to prove liveness — a merge of the base with no substantive change is not progress, and on a branch ruleset that dismisses stale approvals the push destroys the very approval that would have released the ticket (#1756)."

  defp continuation_orientation(:prior_work),
    do:
      "Read the existing `## Agent Workpad`, the branch's commits, and any open PR to establish what is already done, then continue from that handoff — start at the phase the workpad says is next, not at brainstorm."

  @spec rework_state?(term()) :: boolean()
  defp rework_state?(state) when is_binary(state) do
    normalized = String.downcase(state)
    normalized == "rework" or normalized == "agent:rework"
  end

  defp rework_state?(_state), do: false

  # The planning-to-work authorization shared verbatim by the in-process
  # continuation (N>1) and resumed-session prompts. Cold start carries the same
  # rule through `shared-agent-instructions.md`; these two surfaces do not
  # include that file, so the rule is inlined here. `trigger` names the boundary
  # from the agent's point of view: a just-completed turn for N>1 continuations,
  # the prior turn for resumed sessions.
  defp planning_to_work_transition_bullet(trigger) do
    "- #{trigger} `ce-plan`, proceed directly to `ce-work` — the planning-to-work transition is authorized on active tickets without an operator message. Pause only if planning surfaced an unresolved operator decision, a dependency blocker, or a scope question that genuinely requires human input before implementation can begin."
  end

  # Interactive phase-skill menus must not park an autonomous ticket at a
  # handoff; select the recommended next phase unless a real operator decision
  # is required. Paired with the authorization bullet above on both inline
  # prompts so restart/continuation behavior cannot regress.
  defp menu_suppression_bullet do
    "- Interactive CE phase menus do not end an autonomous ticket turn — select the recommended next phase unless a real operator decision is required."
  end
end

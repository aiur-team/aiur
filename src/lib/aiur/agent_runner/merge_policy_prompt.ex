defmodule Aiur.AgentRunner.MergePolicyPrompt do
  @moduledoc false

  alias Aiur.GitHub.Config, as: GitHubConfig

  @spec build(map()) :: String.t()
  def build(policy) do
    """
    ## Local tests policy

    `merge_policy.local_tests` is currently `#{policy.local_tests}`. This current policy supersedes older local-test instructions.
    #{instructions(policy.local_tests)}
    The AGENTS.md revert check for new tests applies in every mode, including `none`.
    Record evidence under `## Local tests` in every PR body: `Policy`, `Tested head` (the full 40-character pushed commit SHA),
    `Base` (ref and SHA), `Selection` (why these tests cover the change), and command bullets: ``- `command` -> result``.
    Record actual results, including failures or blockers. Update the evidence after every push; never claim unrun tests passed.
    Order at handoff: push, create the PR, refresh `Tested head: <sha>` and `Base: <ref> @ <sha>` as plain SHAs (in Aiur, rerun `aiur pre-pr`), then hand off.
    Handoff checks the current-head pre-PR receipt and any observed `Tested head`. The `pr body` CI check reports other body lint failures.
    For Aiur PRs, replace the body's pre-pr result block after each push with the complete passing output for that head, including `PASS lint-guards`.
    #{ci_note(policy.ci)}

    """
  end

  @spec review_instructions(String.t() | nil) :: String.t()
  def review_instructions(ticket), do: gate_instructions(ticket) <> agent_review_instructions(Aiur.ReviewPolicy.current_agent_review())

  @doc false
  @spec agent_review_instructions(map() | nil) :: String.t()
  def agent_review_instructions(nil), do: ""

  def agent_review_instructions(%{fix_up_to_priority: n, always_human_paths: paths}) do
    """
    ## Agent review

    `merge_policy.review_policy.reviewer` is `agent`: you are this PR's reviewer, and Aiur arms auto-merge when you hand off.
    Skip this section if the PR changes a path matching #{Enum.map_join(paths, ", ", &"`#{&1}`")}; a human reviews those PRs.
    On the final pushed head, before every `ci-wait` or `human-review` handoff (rework included):
    1. Run the `ce-code-review` skill, report-only, on your diff against current `origin/$AIUR_BASE_BRANCH`.
    2. Fix real findings in the top #{n} priority levels, counted from the most severe level the review reports.
       List lower-priority findings and nits without fixing them; prefer simple code over churn. Decline a finding you judge not real, with a one-line reason.
    3. Push the fixes and rerun `aiur pre-pr` (or the repository's tests) at the new head.
    #{review_submission_steps(GitHubConfig.daemon_publication?())}

    """
  end

  # #5701: `tracker.github.publication` decides who submits the review.
  defp review_submission_steps(true) do
    String.trim_trailing("""
    4. Submit the findings through `aiur_publish` action `review`, with `branch`, `base_sha`, `head_sha`, `pull_request_number`,
       `review_body`, and the complete current PR `body`. Start `review_body` with `Agent review at <full-head-SHA>`,
       then one entry per finding: priority, `file:line`, and `fixed` or `declined: <reason>`; write `No findings.` when there are none.
       In the PR body include `## Agent review` with `Reviewed head: <full-head-SHA>`, `Skill: ce-code-review`, and `Review: pending`.
       Aiur submits the review with its daemon credential, replaces the pending review link, and verifies the updated body.
    5. Hand off without pushing. `aiur_set_ticket_state` refuses the handoff until both name the PR head. Never run `gh pr merge`; Aiur arms auto-merge.
    A later push disarms auto-merge; repeat steps 1-5 for the new head.
    """)
  end

  defp review_submission_steps(false) do
    String.trim_trailing("""
    4. Post the findings as a PR review comment: `gh pr review <N> --comment --body-file <file>`. First line `Agent review at <full-head-SHA>`,
       then one entry per finding: priority, `file:line`, and `fixed` or `declined: <reason>`; write `No findings.` when there are none.
    5. Add `## Agent review` to the PR body with `Reviewed head: <full-head-SHA>`, `Skill: ce-code-review` and `Review: <review comment URL>`.
    6. Hand off without pushing. `aiur_set_ticket_state` refuses the handoff until both name the PR head. Never run `gh pr merge`; Aiur arms auto-merge.
    A later push disarms auto-merge; repeat steps 1-6 for the new head.
    """)
  end

  defp self_review_submission(true) do
    String.trim_trailing("""
    Submit the review through `aiur_publish` action `review`, with `branch`, `base_sha`, `head_sha`, `pull_request_number`,
    `review_body`, and the complete PR `body`. Start `review_body` with `Aiur self-review at <full-head-SHA>:` and
    include the review result. In the PR body, include `## Agent review`, `Reviewed head: <full-head-SHA>`, and `Review: pending`.
    Aiur submits the comment review with its daemon credential and replaces the pending review link.
    """)
  end

  defp self_review_submission(false),
    do: "Use `gh pr review <N> --comment --body-file <file>`, then confirm GitHub recorded the review at that same SHA."

  defp gate_instructions(ticket) do
    case Aiur.ReviewPolicy.current(ticket) do
      %{mode: "off"} = policy ->
        """
        ## Review policy

        Effective policy is #{Aiur.ReviewPolicy.describe(policy)}. Before handoff, complete worker code review on the pushed head.
        Submit a COMMENT review as the PR author with first line `Aiur self-review at <full-head-SHA>: <what you checked and the outcome>`.
        #{self_review_submission(GitHubConfig.daemon_publication?())}
        Repeat after any push. The landing watcher uses this evidence and required CI. Existing blocking Commands and functional QA still apply.

        """

      %{mode: "required"} = policy ->
        """
        ## Review policy

        Effective policy is #{Aiur.ReviewPolicy.describe(policy)}. Complete worker code review before handoff.
        An allowlisted human must approve the current PR head before merging.

        """

      _ ->
        ""
    end
  end

  defp instructions("all"), do: "Before marking the PR ready, run the full local test suite for this repo. Record each command and its result in the PR body."

  defp instructions("partial") do
    "Run only tests relevant to your change: tests you changed, the mirror test of each changed source file, " <>
      "tests of direct callers of changed modules, and tests that still use a name you deleted. " <>
      "If the change touches shared test support, build files, dependency files or runtime config, or selection is unsafe for unknown file types, run the full suite instead. " <>
      "Use the target repository's setup notes to choose its test-selection tool and commands."
  end

  defp instructions("none"), do: "Run compile and format checks. CI is the test gate."

  defp ci_note("pending_ok") do
    "Your PR may merge before CI finishes, on this evidence. A missing or stale `Local tests` section makes it wait for CI."
  end

  defp ci_note("external") do
    "CI is external: GitHub check results are not a gate here and Aiur does not watch them. " <>
      "When the work is complete and the PR is ready, move straight to `agent:human-review`; do not use `agent:ci-wait`."
  end

  defp ci_note("wait"), do: "Full required CI must pass before human-review handoff."
end

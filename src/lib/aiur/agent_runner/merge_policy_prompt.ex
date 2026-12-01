defmodule Aiur.AgentRunner.MergePolicyPrompt do
  @moduledoc false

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
    `aiur_set_ticket_state` refuses `ci-wait` and `human-review` while the body fails `mix pr_body.check` at the PR head, a stale `Tested head` included.
    #{ci_note(policy.ci)}
    Merge mode is `#{Map.get(policy, :merge, "human_review")}`. With `on_green`, the daemon queues a ready, non-draft PR when required CI passes; do not wait for a human review handoff after the checks pass.

    """
  end

  @spec review_instructions(String.t() | nil) :: String.t()
  def review_instructions(ticket) do
    case Aiur.ReviewPolicy.current(ticket) do
      %{mode: "off"} = policy ->
        """
        ## Review policy

        Effective policy is #{Aiur.ReviewPolicy.describe(policy)}. Before handoff, complete worker code review on the pushed head.
        Submit a COMMENT review as the PR author with first line `Aiur self-review at <full-head-SHA>: <what you checked and the outcome>`.
        Use `gh pr review <N> --comment --body-file <file>`, then confirm GitHub recorded the review at that same SHA.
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

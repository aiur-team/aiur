defmodule Aiur.Orchestrator.CiLifecycle.ApprovedHeadConflict do
  @moduledoc false

  alias Aiur.LandingWatch.AgentReviewRecovery
  alias Aiur.ReviewPolicy

  @spec primary_owns?(map()) :: boolean()
  def primary_owns?(%{head_sha: head} = result) when is_binary(head) do
    (human_at_head?(result, head) or agent_head?(result, head, [])) and Aiur.Config.booted_instance_role() == "primary"
  end

  def primary_owns?(_result), do: false

  defp human_at_head?(result, head), do: result[:review_decision] == "APPROVED" and result[:approved_review_head_sha] == head

  @spec note_agent_recovery(map(), keyword()) :: map()
  def note_agent_recovery(%{head_sha: head} = result, opts) when is_binary(head) do
    if agent_head?(result, head, opts), do: Map.put(result, :agent_recovery_authorized?, true), else: result
  end

  def note_agent_recovery(result, _opts), do: result

  # This only defers rework. The watcher checks the worker's comment and path policy before any write.
  defp agent_head?(result, head, opts) do
    result[:review_decision] != "CHANGES_REQUESTED" and ReviewPolicy.reviewed_head(result[:pr_body]) == head and
      is_map(ReviewPolicy.current_agent_review()) and
      AgentReviewRecovery.authorized?(%{number: result[:pr_number], head: head, auto_merge_request: result[:auto_merge_request]}, opts)
  end
end

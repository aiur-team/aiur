defmodule Aiur.Orchestrator.CiLifecycle.ApprovedHeadConflict do
  @moduledoc false

  alias Aiur.ReviewPolicy

  @spec primary_owns?(map()) :: boolean()
  def primary_owns?(%{head_sha: head} = result) when is_binary(head) do
    (human_at_head?(result, head) or armed_agent_head?(result, head)) and Aiur.Config.booted_instance_role() == "primary"
  end

  def primary_owns?(_result), do: false

  defp human_at_head?(result, head), do: result[:review_decision] == "APPROVED" and result[:approved_review_head_sha] == head

  # This only defers rework. The watcher checks the worker's comment and path policy before any write.
  defp armed_agent_head?(result, head) do
    result[:review_decision] != "CHANGES_REQUESTED" and is_map(result[:auto_merge_request]) and
      ReviewPolicy.reviewed_head(result[:pr_body]) == head and is_map(ReviewPolicy.current_agent_review())
  end
end

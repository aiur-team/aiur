defmodule Aiur.AgentTools.PublicationErrors do
  @moduledoc false

  @spec payload(term()) :: map()
  def payload(:base_commit_changed),
    do: error(:base_commit_changed, "Base moved. Rebase, rerun checks and `aiur pre-pr`, then retry with the new base SHA.")

  def payload(:pull_request_base_changed),
    do: error(:pull_request_base_changed, "PR base moved. Refresh the base SHA, rebase if needed, rerun checks and `aiur pre-pr`, refresh the body, and retry.")

  def payload(:pull_request_head_repository_mismatch),
    do: error(:pull_request_head_repository_mismatch, "PR head is not from the configured repository; choose the ticket branch PR created by Aiur.")

  def payload(:review_url_placeholder_missing),
    do: error(:review_url_placeholder_missing, "Add `Review: pending` under `## Agent review` in the full PR body, then retry.")

  def payload(reason),
    do: %{"error" => %{"reason" => "publication_#{inspect(reason)}", "message" => "Daemon publication failed; the branch was not handed off as a ready pull request."}}

  defp error(reason, message),
    do: %{"error" => %{"reason" => "publication_#{reason}", "message" => message}}
end

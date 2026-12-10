defmodule Aiur.GitHub.HumanReviewEvidence do
  @moduledoc false

  alias Aiur.{LocalTestEvidence, PrePrEvidence}

  @spec verify(map()) :: :ok | {:error, term()}
  def verify(%{"head" => %{"sha" => head}} = pr) when is_binary(head) do
    body = pr["body"]

    case LocalTestEvidence.verify_tested_head(body, head) do
      :ok -> verify_pre_pr(pr, body, head)
      {:error, tested_head} -> stale(pr, head, tested_head, "Local tests Tested head does not match PR head")
    end
  end

  def verify(%{"number" => number}),
    do: {:error, {:stale_pr_body_evidence, %{pr_number: number, reason: "PR head or body is missing"}}}

  defp verify_pre_pr(pr, body, head) do
    case PrePrEvidence.verify(get_in(pr, ["base", "repo", "full_name"]), body, head) do
      :ok -> :ok
      {:error, reason} -> {:error, {reason, PrePrEvidence.repair_instructions()}}
    end
  end

  defp stale(pr, head, tested_head, reason) do
    {:error, {:stale_pr_body_evidence, %{pr_number: pr["number"], head_sha: head, tested_head: tested_head, body_update_line: "Tested head: #{head}", reason: reason}}}
  end
end

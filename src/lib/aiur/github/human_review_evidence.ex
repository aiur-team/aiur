defmodule Aiur.GitHub.HumanReviewEvidence do
  @moduledoc false

  alias Aiur.{LocalTestEvidence, PrePrEvidence}

  @spec verify(map()) :: :ok | {:error, term()}
  def verify(%{"head" => %{"sha" => head}, "body" => body} = pr)
      when is_binary(head) and is_binary(body) do
    case LocalTestEvidence.parse(body) do
      {:ok, evidence} ->
        with :ok <- compare_head(pr, evidence.tested_head, head), do: verify_pre_pr(pr, body, head)

      :missing ->
        stale(pr, head, nil, "Local tests section is missing")

      {:error, reason} ->
        stale(pr, head, nil, reason)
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

  defp compare_head(pr, tested_head, head) do
    if String.downcase(tested_head) == String.downcase(head),
      do: :ok,
      else: stale(pr, head, tested_head, "Local tests Tested head does not match PR head")
  end

  defp stale(pr, head, tested_head, reason) do
    {:error, {:stale_pr_body_evidence, %{pr_number: pr["number"], head_sha: head, tested_head: tested_head, body_update_line: "Tested head: #{head}", reason: reason}}}
  end
end

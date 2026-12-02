defmodule Aiur.PrePrEvidence do
  @moduledoc "Checks the repository-specific pre-PR receipt against the current PR head."

  @block ~r/^--- aiur pre-pr result(?: \(paste into the PR body\))? ---\r?\n(.*?)^--- end aiur pre-pr result ---\r?$/ms
  @sha ~r/\A[0-9a-f]{40}\z/

  @spec verify(term(), term(), term()) :: :ok | {:error, :missing_passing_pre_pr}
  def verify(repo, body, head) do
    if required?(repo), do: verify_block(body, head), else: :ok
  end

  @spec required?(term()) :: boolean()
  def required?(repo), do: is_binary(repo) and String.downcase(repo) == "aiur-team/aiur"

  defp verify_block(body, head) do
    with true <- is_binary(body) and is_binary(head) and Regex.match?(@sha, head),
         [[_, block]] <- Regex.scan(@block, body),
         lines = String.split(block, ~r/\r?\n/),
         ["Head SHA: " <> ^head] <- Enum.filter(lines, &String.starts_with?(&1, "Head SHA:")),
         ["Result: " <> result] when result in ["PASS", "PASS (full CI suite not run)"] <- Enum.filter(lines, &String.starts_with?(&1, "Result:")),
         true <- "PASS lint-guards" in lines and "FAIL lint-guards" not in lines do
      :ok
    else
      _ -> {:error, :missing_passing_pre_pr}
    end
  end

  @spec verify_ready(term(), term(), term()) :: :ok | {:error, term()}
  def verify_ready(repo, body, head) do
    with :ok <- Aiur.LocalTestEvidence.verify_tested_head(body, head), do: verify(repo, body, head)
  end

  @spec repair_instructions() :: String.t()
  def repair_instructions, do: "Run `aiur pre-pr`, replace the result block in the PR body with the passing output, and retry without pushing."
end

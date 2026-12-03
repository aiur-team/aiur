defmodule Aiur.AgentRunner.AgentReviewHandoff do
  @moduledoc """
  With `merge_policy.review_policy.reviewer: agent`, the worker is the reviewer (#8555).

  A ci-wait or human-review handoff needs the PR body's `## Agent review` block and the
  worker's `Agent review at <head>` PR review comment, both naming the current head.
  Aiur PRs also need a passing pre-PR lint receipt on the snapshot being armed.
  Once the handoff is written, Aiur (not the worker) arms auto-merge pinned to that head.
  A PR that touches an `always_human_paths` glob, or carries a current-head
  CHANGES_REQUESTED review, keeps the human gate.
  """

  require Logger

  alias Aiur.Alerts
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.MergePolicy
  alias Aiur.Orchestrator.ReworkGate
  alias Aiur.PrePrEvidence
  alias Aiur.ReviewPolicy

  @type decision :: :skip | {:arm, map()}

  @spec check(Aiur.Issue.t(), String.t(), keyword()) :: {:ok, decision()} | {:refused, atom(), String.t()}
  def check(issue, state, opts) when state in ["ci-wait", "human-review"] do
    with %{} = review <- Keyword.get_lazy(opts, :agent_review, &ReviewPolicy.current_agent_review/0),
         {:ok, pr} <- ReworkGate.open_pr(issue.identifier, opts),
         head when is_binary(head) <- ReworkGate.head_sha(pr),
         {:ok, paths} <- changed_paths(pr, opts),
         false <- MergePolicy.any_path_matches?(review.always_human_paths, paths),
         {:ok, reviews} <- reviews(pr, opts) do
      case {evidence_error(pr, head, reviews), changes_requested_at?(reviews, head)} do
        {nil, true} -> {:ok, :skip}
        {nil, false} -> arm_decision(pr, head)
        {reason, _} -> {:refused, :agent_review_evidence_missing, refusal(issue.identifier, state, pr, head, reason)}
      end
    else
      # No agent mode, no PR, an always-human path, or an unreadable PR: the human gate stays.
      _ -> {:ok, :skip}
    end
  end

  def check(_issue, _state, _opts), do: {:ok, :skip}

  # Use the same PR snapshot for this receipt and GitHub's expectedHeadOid.
  defp arm_decision(pr, head) do
    case PrePrEvidence.verify(get_in(pr, ["base", "repo", "full_name"]), pr["body"], head) do
      :ok -> {:ok, {:arm, pr}}
      {:error, reason} -> {:refused, reason, "Cannot arm auto-merge for PR ##{pr["number"]} at #{head}. #{PrePrEvidence.repair_instructions()}"}
    end
  end

  @spec arm(decision(), Aiur.Issue.t(), keyword()) :: :ok
  def arm(:skip, _issue, _opts), do: :ok

  def arm({:arm, pr}, issue, opts) do
    with {:ok, id} <- node_id(pr, opts),
         :ok <- Keyword.get(opts, :arm_auto_merge, &GitHubClient.enable_auto_merge/3).(id, ReworkGate.head_sha(pr), opts) do
      :ok
    else
      :missing -> unarmed(issue, pr, "PR node id missing", opts)
      {:error, reason} -> unarmed(issue, pr, inspect(reason), opts)
    end
  end

  defp node_id(%{"node_id" => id}, _opts) when is_binary(id) and id != "", do: {:ok, id}

  defp node_id(%{"number" => number}, opts) when is_integer(number) and number > 0 do
    case GitHubClient.fetch_open_pull_request(number, opts) do
      {:ok, %{"node_id" => id}} when is_binary(id) and id != "" -> {:ok, id}
      {:ok, _pr} -> :missing
      {:error, reason} -> {:error, {:pr_node_id_lookup, reason}}
    end
  end

  defp node_id(_pr, _opts), do: :missing

  # The handoff stands; an unarmed agent-reviewed PR would otherwise sit unseen in human-review.
  defp unarmed(issue, pr, reason, opts) do
    message = "Agent review passed on PR ##{pr["number"]} at #{ReworkGate.head_sha(pr)}, but Aiur could not arm auto-merge (#{reason})."
    Logger.warning(message)

    Keyword.get(opts, :alert_fun, &Alerts.emit_custom/3).("ticket.#{issue.identifier}.agent.attention.agent_review_unarmed", message,
      issue: issue,
      reason: "Arm auto-merge on the PR head by hand, or review and merge it.",
      needs_attention: true,
      severity: "warning"
    )

    :ok
  end

  @doc "Missing-evidence reason for the PR head, or nil when the body block and review comment both name it."
  @spec evidence_error(map(), String.t(), [map()]) :: String.t() | nil
  def evidence_error(pr, head, reviews) do
    cond do
      not same_sha?(ReviewPolicy.reviewed_head(pr["body"]), head) -> "the `## Agent review` block's `Reviewed head:` is missing or stale"
      not Enum.any?(reviews, &worker_review_at?(&1, head, get_in(pr, ["user", "login"]))) -> "no `Agent review at #{head}` PR review comment from the PR author"
      true -> nil
    end
  end

  defp worker_review_at?(review, head, author) do
    is_binary(author) and review["commit_id"] == head and get_in(review, ["user", "login"]) == author and
      String.starts_with?(review["body"] || "", "Agent review at #{head}")
  end

  defp changes_requested_at?(reviews, head), do: Enum.any?(reviews, &(&1["state"] == "CHANGES_REQUESTED" and &1["commit_id"] == head))

  defp same_sha?(sha, head) when is_binary(sha), do: String.downcase(sha) == String.downcase(head)
  defp same_sha?(_sha, _head), do: false

  defp refusal(identifier, state, pr, head, reason) do
    "Cannot hand ticket #{identifier} to #{state}: agent review is required and #{reason} for PR ##{pr["number"]} head #{head}. " <>
      "Run `ce-code-review` on this head, post the findings with `gh pr review #{pr["number"]} --comment` starting `Agent review at #{head}`, " <>
      "set `Reviewed head: #{head}` under `## Agent review` in the PR body, then hand off without pushing."
  end

  # Strict: the file cache is keyed by PR, not head, and a rework push can add an always-human path.
  defp changed_paths(%{"number" => number}, opts),
    do: Keyword.get(opts, :changed_paths_fetcher, &GitHubClient.fetch_pull_request_changed_paths(&1, freshness: :strict)).(number)

  defp reviews(%{"number" => number}, opts) do
    case Keyword.get(opts, :reviews_fetcher, &GitHubClient.fetch_pull_request_reviews/1).(number) do
      {:ok, reviews, _etag} -> {:ok, reviews}
      {:ok, reviews} -> {:ok, reviews}
      other -> other
    end
  end
end

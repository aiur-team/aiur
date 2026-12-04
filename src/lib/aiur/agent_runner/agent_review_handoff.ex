defmodule Aiur.AgentRunner.AgentReviewHandoff do
  @moduledoc """
  With `merge_policy.review_policy.reviewer: agent`, the worker is the reviewer (#8555).

  A ci-wait or human-review handoff needs the PR body's `## Agent review` block and the
  worker's `Agent review at <head>` PR review comment, both naming the current head.
  Aiur PRs also need a passing pre-PR lint receipt on the snapshot being armed.
  Aiur makes eligible drafts ready before writing the handoff, then arms auto-merge pinned to that head.
  A PR that touches an `always_human_paths` glob, or carries a current-head
  CHANGES_REQUESTED review, keeps the human gate.
  """

  require Logger

  alias Aiur.Alerts
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.MergePolicy
  alias Aiur.Orchestrator.{ReworkGate, TicketTransition}
  alias Aiur.PrePrEvidence
  alias Aiur.ReviewPolicy

  @type decision :: :skip | :no_pr | {:human, map()} | {:arm, map()}

  @spec check(Aiur.Issue.t(), String.t(), keyword()) :: {:ok, decision()} | {:refused, atom(), String.t()}
  def check(issue, state, opts) when state in ["ci-wait", "human-review"] do
    case Keyword.get_lazy(opts, :agent_review, &ReviewPolicy.current_agent_review/0) do
      nil -> {:ok, :skip}
      policy -> check_agent_review(issue, state, policy, opts)
    end
  end

  def check(_issue, _state, _opts), do: {:ok, :skip}

  defp check_agent_review(issue, state, policy, opts) do
    with {:ok, pr} <- ReworkGate.open_pr(issue.identifier, opts),
         {:ok, number, head} <- pr_identity(pr),
         {:ok, paths} when is_list(paths) <- changed_paths(number, opts) do
      if MergePolicy.any_path_matches?(policy.always_human_paths, paths),
        do: {:ok, {:human, pr}},
        else: review_evidence(issue.identifier, state, pr, head, opts)
    else
      {:skip, :no_open_pr} -> {:ok, :no_pr}
      _ -> unavailable(issue.identifier, state)
    end
  end

  defp review_evidence(identifier, state, pr, head, opts) do
    with {:ok, reviews} when is_list(reviews) <- reviews(pr["number"], opts),
         nil <- evidence_error(pr, head, reviews) do
      arm_decision(pr, head, reviews)
    else
      reason when is_binary(reason) -> {:refused, :agent_review_evidence_missing, refusal(identifier, state, pr, head, reason)}
      _ -> unavailable(identifier, state)
    end
  end

  defp unavailable(identifier, state) do
    {:refused, :pr_evidence_unavailable, "Cannot hand ticket #{identifier} to #{state}: the current PR head, changed paths, or reviews could not be read. Retry the handoff."}
  end

  @doc false
  @spec verify_snapshot(decision(), map() | nil) :: :ok | {:error, term()}
  def verify_snapshot(:skip, _current), do: :ok
  def verify_snapshot(:no_pr, nil), do: :ok

  def verify_snapshot({_decision, checked}, current) do
    if pr_identity(checked) == pr_identity(current) and checked["body"] == current["body"], do: :ok, else: snapshot_changed()
  end

  def verify_snapshot(:no_pr, _current), do: snapshot_changed()

  defp snapshot_changed do
    {:error, {:agent_review_evidence_missing, "The PR head or body changed while checking agent review evidence. Retry the handoff on the current head."}}
  end

  defp pr_identity(%{"number" => number} = pr) when is_integer(number) and number > 0 do
    case ReworkGate.head_sha(pr) do
      head when is_binary(head) and head != "" -> {:ok, number, head}
      _ -> :missing
    end
  end

  defp pr_identity(_pr), do: :missing

  # Use the same PR snapshot for this receipt and GitHub's expectedHeadOid.
  defp arm_decision(pr, head, reviews) do
    case PrePrEvidence.verify(get_in(pr, ["base", "repo", "full_name"]), pr["body"], head) do
      :ok -> if changes_requested_at?(reviews, head), do: {:ok, {:human, pr}}, else: {:ok, {:arm, pr}}
      {:error, reason} -> {:refused, reason, "Cannot arm auto-merge for PR ##{pr["number"]} at #{head}. #{PrePrEvidence.repair_instructions()}"}
    end
  end

  @doc false
  @spec prepare(decision(), String.t(), keyword()) :: {:ok, map() | nil} | {:error, term()}
  def prepare({:arm, pr} = decision, identifier, opts), do: prepare(decision, pr, identifier, opts)
  def prepare(_decision, _identifier, _opts), do: {:ok, nil}

  @doc false
  @spec prepare(decision(), map() | nil, String.t(), keyword()) :: {:ok, map() | nil} | {:error, term()}
  def prepare({:arm, checked}, %{"draft" => true} = pr, identifier, opts) do
    with {:ok, id} <- node_id(Map.merge(checked, pr), opts),
         :ok <- TicketTransition.check_worker_ownership(identifier, opts),
         :ok <- GitHubClient.mark_pull_request_ready(id, ReworkGate.head_sha(pr), opts) do
      {:ok, %{pr | "draft" => false}}
    else
      reason ->
        {:error, {:agent_review_mark_ready_failed, "Could not confirm PR ##{pr["number"]} ready on the reviewed head (#{inspect(reason)}). Retry the handoff."}}
    end
  end

  def prepare(_decision, pr, _identifier, _opts), do: {:ok, pr}

  @spec arm(decision(), Aiur.Issue.t(), keyword()) :: :ok
  def arm(decision, _issue, _opts) when decision in [:skip, :no_pr], do: :ok
  def arm({:human, _pr}, _issue, _opts), do: :ok

  def arm({:arm, pr}, issue, opts) do
    with {:ok, id} <- node_id(pr, opts),
         :ok <- Keyword.get(opts, :arm_auto_merge, &GitHubClient.enable_auto_merge/3).(id, ReworkGate.head_sha(pr), opts) do
      :ok
    else
      :missing -> unarmed(issue, pr, "PR node id missing", opts)
      {:error, reason} -> maybe_retry_arm(issue, pr, reason, opts)
    end
  end

  defp maybe_retry_arm(issue, pr, {:aiur, :locally_held, %{reset_at: %DateTime{} = reset_at}} = hold, opts) do
    with false <- Keyword.get(opts, :agent_review_retry?, false),
         :ok <- TicketTransition.schedule_agent_review_arm_retry(pr["number"], ReworkGate.head_sha(pr), reset_at, opts) do
      :ok
    else
      true -> unarmed(issue, pr, inspect(hold), opts)
      {:error, reason} -> unarmed(issue, pr, inspect({hold, :retry_schedule_failed, reason}), opts)
    end
  end

  defp maybe_retry_arm(issue, pr, {:github, :local_hold, %{hold: %{reset_at: %DateTime{}} = hold}}, opts),
    do: maybe_retry_arm(issue, pr, {:aiur, :locally_held, hold}, opts)

  defp maybe_retry_arm(issue, pr, reason, opts), do: unarmed(issue, pr, inspect(reason), opts)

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
  defdelegate evidence_error(pr, head, reviews), to: ReviewPolicy

  defp changes_requested_at?(reviews, head), do: Enum.any?(reviews, &(&1["state"] == "CHANGES_REQUESTED" and &1["commit_id"] == head))

  # #5701: who submits the review follows `tracker.github.publication`.
  defp review_submission(number) do
    if GitHubConfig.daemon_publication?(),
      do: "submit the findings with `aiur_publish` action `review`",
      else: "post the findings with `gh pr review #{number} --comment`"
  end

  defp refusal(identifier, state, pr, head, reason) do
    "Cannot hand ticket #{identifier} to #{state}: agent review is required and #{reason} for PR ##{pr["number"]} head #{head}. " <>
      "Run `ce-code-review` on this head, #{review_submission(pr["number"])} starting `Agent review at #{head}`, " <>
      "set `Reviewed head: #{head}` under `## Agent review` in the PR body, then hand off without pushing."
  end

  # Strict: the file cache is keyed by PR, not head, and a rework push can add an always-human path.
  defp changed_paths(number, opts),
    do: Keyword.get(opts, :changed_paths_fetcher, &GitHubClient.fetch_pull_request_changed_paths(&1, freshness: :strict)).(number)

  defp reviews(number, opts) do
    case Keyword.get(opts, :reviews_fetcher, &GitHubClient.fetch_pull_request_reviews/1).(number) do
      {:ok, reviews, _etag} -> {:ok, reviews}
      {:ok, reviews} -> {:ok, reviews}
      other -> other
    end
  end
end

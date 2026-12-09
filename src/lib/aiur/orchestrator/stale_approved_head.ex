defmodule Aiur.Orchestrator.StaleApprovedHead do
  @moduledoc """
  The one check that an armed or queued PR still has the head its approval names.

  A push that changes the PR's contribution dequeues the PR, disarms auto-merge
  and returns the ticket to its reviewer. A merge from the base carries the
  approval. The synchronize webhook (`reconcile/3`) and the landing watcher
  (`LandingWatch.ApprovalGuard`) both call `enforce/3`.
  """

  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.LandingWithdrawal
  alias Aiur.Orchestrator.StaleApprovedHead.ReviewReturn
  alias Aiur.Signal

  @read_retries 2
  @read_retry_delay_ms 200

  @spec reconcile(String.t(), integer(), keyword()) :: :ok
  def reconcile(ticket, pr_number, opts \\ []) do
    _ = enforce(ticket, pr_number, opts)
    :ok
  end

  @doc "`:withdrawn` means the caller must not arm or enqueue this PR."
  @spec enforce(String.t(), integer(), keyword()) :: :current | :withdrawn | :unverified
  def enforce(ticket, pr_number, opts \\ []) do
    if Aiur.Instance.skip?(ticket, nil, :stale_approved_head), do: :current, else: check(ticket, pr_number, opts)
  end

  defp check(ticket, pr_number, opts) do
    opts = Keyword.put_new_lazy(opts, :agent_review?, fn -> Aiur.ReviewPolicy.current_agent_review() != nil end)

    case read_approved_head(pr_number, opts, @read_retries) do
      {:ok, heads} ->
        act(ticket, pr_number, heads, classify(heads, pr_number, opts), opts)

      :not_applicable ->
        :current

      {:error, reason} ->
        if Keyword.get(opts, :alert_read_failure?, true), do: emit_check_failure(ticket, pr_number, reason)
        :unverified
    end
  end

  # An Aiur agent review is tied to its head's lint receipt, so any push disarms a
  # PR still waiting to enter the queue. Only a changed contribution returns it to review.
  # The watcher passes `push_event?: false`: it must not undo a re-arm after a base merge.
  defp act(ticket, pr_number, %{agent_review: :at_arm} = heads, :identical, opts) when not is_map_key(heads, :queued?) do
    if Keyword.get(opts, :push_event?, true),
      do: withdraw(ticket, pr_number, heads, {:agent_review_head_changed, []}, false, opts),
      else: :current
  end

  defp act(_ticket, _pr_number, _heads, :identical, _opts), do: :current

  defp act(ticket, pr_number, heads, {:changed, %{reason: reason, hunks: hunks}}, opts),
    do: withdraw(ticket, pr_number, heads, {reason, hunks}, true, opts)

  @spec task_start_failed(String.t(), integer(), term()) :: :ok
  def task_start_failed(ticket, pr_number, reason) do
    emit_check_failure(ticket, pr_number, {:task_start, reason})
  end

  defp read_approved_head(pr_number, opts, retries_left) do
    case LandingWithdrawal.approved_auto_merge_head(pr_number, opts) do
      {:error, _reason} when retries_left > 0 ->
        Process.sleep(Keyword.get(opts, :read_retry_delay_ms, @read_retry_delay_ms))
        read_approved_head(pr_number, opts, retries_left - 1)

      result ->
        result
    end
  end

  defp withdraw(ticket, pr_number, heads, {reason, hunks}, return?, opts) do
    %{approved_head_sha: approved, head_sha: head} = heads

    case LandingWithdrawal.withdraw(pr_number, Keyword.put(opts, :caller, "stale_approved_head")) do
      {:ok, []} ->
        :withdrawn

      {:ok, _actions} ->
        # An agent-reviewed head needs no Executor: the worker is woken to review it (#8555).
        unless Map.has_key?(heads, :agent_review), do: emit_stale(ticket, pr_number, approved, head, reason, hunks)
        if return?, do: ReviewReturn.run(ticket, pr_number, heads, opts)
        :withdrawn

      {:error, withdrawal_reason, _actions} ->
        emit_withdrawal_failure(ticket, pr_number, withdrawal_reason)
        :unverified
    end
  end

  defp classify(%{approved_head_sha: approved, head_sha: head}, pr_number, opts) do
    classifier = Keyword.get(opts, :contribution_classifier, &GithubCIPoller.classify_contribution/4)
    classifier.(approved, head, pr_number, opts)
  end

  defp emit_stale(ticket, pr_number, approved, head, reason, hunks) do
    files = Enum.map_join(hunks, ", ", & &1.file)
    details = if files == "", do: "Comparison reason: #{inspect(reason)}", else: "Changed files: #{files}"

    Signal.alert("ticket.#{ticket}.agent.attention.stale_approved_pr_head",
      issue: ticket,
      message: "PR ##{pr_number} was withdrawn from landing after a push changed its approved contribution.",
      reason: "Approved commit `#{approved}` was replaced by `#{head}`. Review the new head and approve it again to land it. #{details}",
      needs_attention: true,
      severity: "critical",
      central: true,
      head_sha: head
    )
  end

  defp emit_withdrawal_failure(ticket, pr_number, reason) do
    Signal.alert("ticket.#{ticket}.agent.attention.landing_withdrawal_failed",
      issue: ticket,
      message: "Could not dequeue or disable auto-merge on PR ##{pr_number} after its approved contribution changed",
      reason: "Dequeue it and disable auto-merge before the new head can merge (#{inspect(reason)}).",
      needs_attention: true,
      severity: "critical",
      central: true
    )
  end

  defp emit_check_failure(ticket, pr_number, reason) do
    Signal.alert("ticket.#{ticket}.agent.attention.landing_withdrawal_failed",
      issue: ticket,
      message: "Could not verify or protect auto-merge on PR ##{pr_number} after a synchronize event",
      reason: "Review the PR's current head and disable auto-merge if it has not been approved (#{inspect(reason)}).",
      needs_attention: true,
      severity: "critical",
      central: true
    )
  end
end

defmodule Aiur.LandingWatch.ApprovedRecovery do
  @moduledoc false

  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.{CiReadiness, Client}
  alias Aiur.LandingWatch.{AgentReviewRecovery, Classifier, ConflictRouting, ConflictUpdate, LocalRead, PolicyLanding, StuckApproval, TicketRouting}

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{state: "OPEN", draft?: false, base: base} = observation, opts) do
    if base == Aiur.Config.base_branch(opts) do
      observe(observation, opts)
    else
      :continue
    end
  end

  def process(_observation, _opts), do: :continue

  defp observe(observation, opts) do
    human? = Classifier.approved_at_head?(Map.get(observation, :raw, %{}))
    managed? = PolicyLanding.managed?(observation, opts)
    conflict? = observation[:mergeable] == "CONFLICTING"
    red? = observation[:ci_rollup] in ["ERROR", "FAILURE"]
    blocked? = observation[:merge_state_status] == "BLOCKED"

    with {:ok, review} <- candidate_review(observation, opts, not human? and (conflict? or red? or blocked?)),
         approved? = human? or review == :verified,
         :ok <- StuckApproval.observe(observation, approved?, opts) do
      recover(observation, opts, %{active?: approved? and (managed? or not human?), conflict?: conflict?, red?: red?, review: review, human?: human?})
    end
  end

  defp candidate_review(observation, opts, true) do
    if observation[:review_decision] == "CHANGES_REQUESTED", do: {:ok, nil}, else: AgentReviewRecovery.mode(observation, opts)
  end

  defp candidate_review(_observation, _opts, false), do: {:ok, nil}

  defp recover(%{merge_queue_entry: nil} = observation, opts, %{active?: true, conflict?: true} = candidate) do
    ConflictRouting.route(observation, &TicketRouting.rework/3, review_opts(opts, candidate))
  end

  defp recover(%{merge_queue_entry: nil} = observation, opts, %{active?: true, red?: true} = candidate) do
    required_checks = Keyword.get(opts, :required_checks_fun, &CiReadiness.fetch_required_checks/1)
    ci_status = Keyword.get(opts, :ci_status_fun, &Client.fetch_commit_ci_status/2)

    with {:ok, required} <- Keyword.get_lazy(opts, :required_checks_snapshot, fn -> LocalRead.run(required_checks, [opts], opts) end),
         {:ok, %{check_runs: runs, commit_status: commit_status}} <- LocalRead.run(ci_status, [observation.head, opts], opts) do
      result = Classifier.ci_verdict(runs, commit_status, observation.rest, required_checks: {:ok, required})
      refresh(observation, result, review_opts(opts, candidate))
    end
  end

  defp recover(_observation, _opts, _candidate), do: :continue

  defp review_opts(opts, %{human?: true}), do: opts
  defp review_opts(opts, %{review: review}), do: Keyword.put(opts, :recovery_review, review)

  @spec refresh(map(), map(), keyword()) :: :continue | :ok | {:error, term()}
  def refresh(%{merge_queue_entry: nil} = observation, %{decision: :failed, failures: failures}, opts) do
    if GithubCIPoller.stale_base?(observation, failures, opts) do
      case ConflictUpdate.attempt(observation, Keyword.put(opts, :stale_base_update, true)) do
        {:error, _} = error -> error
        _ -> :ok
      end
    else
      :continue
    end
  end

  def refresh(_observation, _result, _opts), do: :continue
end

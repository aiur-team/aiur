defmodule Aiur.LandingWatch.ApprovedRecovery do
  @moduledoc false

  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.{CiReadiness, Client}
  alias Aiur.LandingWatch.{AgentReviewArmRetry, AgentReviewRecovery, Classifier, ConflictRouting, ConflictUpdate, LocalRead, MainRedRearm, PolicyLanding, StuckApproval, TicketLookup, TicketRouting}

  alias Aiur.ReviewPolicy

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{state: "OPEN", base: base} = observation, opts) do
    if observation[:draft?] == false and base == Aiur.Config.base_branch(opts) and TicketLookup.same_repo?(observation) do
      with :continue <- AgentReviewArmRetry.process(observation, opts),
           :continue <- MainRedRearm.process(observation, opts),
           :continue <- AgentReviewRecovery.check_stale(observation, opts),
           do: observe(observation, opts)
    else
      with :ok <- StuckApproval.observe(observation, false, opts), do: :continue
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
      candidate = %{active?: approved? and (managed? or not human?), conflict?: conflict?, red?: red?, review: review, human?: human?}
      recover_candidate(observation, opts, candidate, managed?)
    end
  end

  defp candidate_review(%{head: head, rest: pr} = observation, opts, true) do
    if observation[:review_decision] != "CHANGES_REQUESTED" and ReviewPolicy.reviewed_head(pr["body"]) == head and AgentReviewRecovery.authorized?(observation, opts),
      do: AgentReviewRecovery.mode(observation, opts),
      else: {:ok, nil}
  end

  defp candidate_review(_observation, _opts, _enabled), do: {:ok, nil}

  defp recover_candidate(%{merge_queue_entry: nil} = observation, opts, %{active?: true} = candidate, managed?)
       when candidate.conflict? or candidate.red? do
    case TicketLookup.fetch(observation, opts) do
      {:ok, _issue, state, _, _} when state not in ["foreign", "other"] ->
        recover(observation, opts, candidate, managed?)

      {:error, :pull_request_not_linked_to_ticket_branch} ->
        :continue

      {:error, _} = error ->
        error

      _ ->
        :continue
    end
  end

  defp recover_candidate(_observation, _opts, _candidate, _managed?), do: :continue

  defp protect_managed(observation, true, opts) do
    with :ok <- AgentReviewRecovery.preserve_authorization(observation, opts[:recovery_review], opts),
         :ok <- AgentReviewRecovery.disarm(observation, opts) do
      {:ok, Map.put(observation, :auto_merge_request, nil)}
    end
  end

  defp protect_managed(observation, false, _opts), do: {:ok, observation}

  defp recover(observation, opts, %{conflict?: true} = candidate, managed?) do
    opts = review_opts(opts, candidate)

    with {:ok, protected} <- protect_managed(observation, managed?, opts) do
      ConflictRouting.route(protected, &TicketRouting.rework/3, opts)
    end
  end

  defp recover(observation, opts, %{red?: true} = candidate, managed?) do
    required_checks = Keyword.get(opts, :required_checks_fun, &CiReadiness.fetch_required_checks/1)
    ci_status = Keyword.get(opts, :ci_status_fun, &Client.fetch_commit_ci_status/2)

    with {:ok, required} <- Keyword.get_lazy(opts, :required_checks_snapshot, fn -> LocalRead.run(required_checks, [opts], opts) end),
         {:ok, %{check_runs: runs, commit_status: commit_status}} <- LocalRead.run(ci_status, [observation.head, opts], opts) do
      result = Classifier.ci_verdict(runs, commit_status, observation.rest, required_checks: {:ok, required})
      refresh(observation, result, review_opts(opts, candidate), managed?)
    end
  end

  defp review_opts(opts, %{human?: true}), do: opts
  defp review_opts(opts, %{review: review}), do: Keyword.put(opts, :recovery_review, review)

  @spec refresh(map(), map(), keyword()) :: :continue | :ok | {:error, term()}
  def refresh(observation, result, opts), do: refresh(observation, result, opts, false)

  defp refresh(%{merge_queue_entry: nil} = observation, %{decision: :failed, failures: failures} = result, opts, managed?) do
    if GithubCIPoller.stale_base?(observation, Map.get(result, :required_failures, failures), opts) do
      with {:ok, protected} <- protect_managed(observation, managed?, opts) do
        update_stale(protected, opts)
      end
    else
      :continue
    end
  end

  defp refresh(_observation, _result, _opts, _managed?), do: :continue

  defp update_stale(observation, opts) do
    case ConflictUpdate.attempt(observation, Keyword.put(opts, :stale_base_update, true)) do
      {:error, _} = error -> error
      _ -> :ok
    end
  end
end

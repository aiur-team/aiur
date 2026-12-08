defmodule Aiur.LandingWatch.AgentReviewRecovery do
  @moduledoc false

  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.{Client, LandingWithdrawal}
  alias Aiur.LandingWatch.{Classifier, Journal, TicketLookup, TicketRouting}
  alias Aiur.{MergePolicy, PrePrEvidence, ReviewPolicy, TicketBranch}

  @spec check_stale(map(), keyword()) :: :continue | :ok | {:error, term()}
  def check_stale(%{merge_queue_entry: nil, auto_merge_request: nil, head: head, rest: rest} = observation, opts) do
    with ^head <- get_in(rest, ["head", "sha"]),
         false <- Classifier.approved_at_head?(observation.raw),
         %{} = policy <- agent_policy(opts),
         {:ok, issue, state, _paused?, false} when state in ["human-review", "ci-wait", "merging", "rework"] <- TicketLookup.fetch(observation, opts),
         true <- newest_ticket_pr?(observation.number, issue, opts),
         {:ok, :agent} <- reviewer_for_paths(observation, policy, opts),
         {:ok, reviewed} when is_binary(reviewed) <- previous_reviewed_head(observation, opts) do
      TicketRouting.request_agent_review(observation, issue, Keyword.put(opts, :stale_review_head, reviewed))
    else
      {:error, :pull_request_not_linked_to_ticket_branch} -> :continue
      {:error, _} = error -> error
      _ -> :continue
    end
  end

  def check_stale(_observation, _opts), do: :continue

  defp newest_ticket_pr?(number, issue, opts) do
    not Enum.any?(Keyword.get(opts, :all_observations, []), fn candidate ->
      candidate[:number] > number and candidate[:state] == "OPEN" and TicketLookup.same_repo?(candidate) and
        TicketBranch.ticket_id(get_in(candidate, [:rest, "head", "ref"])) == issue
    end)
  end

  @spec mode(map(), keyword()) :: {:ok, :human | :verified | :missing} | {:error, term()}
  def mode(observation, opts) do
    case reviewer(observation, opts) do
      {:ok, :agent} -> check_evidence(observation, opts)
      result -> result
    end
  end

  defp reviewer(observation, opts) do
    case agent_policy(opts) do
      nil -> {:ok, :human}
      policy -> reviewer_for_paths(observation, policy, opts)
    end
  end

  defp agent_policy(opts), do: Keyword.get_lazy(opts, :agent_review, &ReviewPolicy.current_agent_review/0)

  defp previous_reviewed_head(observation, opts) do
    %{head: head, rest: rest, number: number} = observation
    reviewed = ReviewPolicy.reviewed_head(rest["body"])
    stale_body = if is_binary(reviewed) and String.downcase(reviewed) != head, do: reviewed

    if stale_body && observation[:review_decision] != "CHANGES_REQUESTED" do
      {:ok, stale_body}
    else
      with {:ok, reviews} <- fetch_reviews(number, opts),
           do: {:ok, previous_review_from_comments(rest, head, stale_body, reviews)}
    end
  end

  defp previous_review_from_comments(pr, head, stale_body, reviews) do
    unless Enum.any?(reviews, &(&1["state"] == "CHANGES_REQUESTED" and &1["commit_id"] == head)),
      do: stale_body || ReviewPolicy.previous_reviewed_head(pr, head, reviews)
  end

  defp reviewer_for_paths(observation, policy, opts) do
    paths = Keyword.get(opts, :review_paths_fun, &Client.fetch_pull_request_changed_paths/2)

    case paths.(observation.number, Keyword.put(opts, :freshness, :strict)) do
      {:ok, paths} when is_list(paths) -> {:ok, if(MergePolicy.any_path_matches?(policy.always_human_paths, paths), do: :human, else: :agent)}
      {:error, _} = error -> error
      _ -> {:error, :agent_review_paths_unavailable}
    end
  end

  defp check_evidence(%{rest: rest, head: head, number: number}, opts) do
    with {:ok, reviews} <- fetch_reviews(number, opts),
         do: {:ok, if(ReviewPolicy.evidence_error(rest, head, reviews), do: :missing, else: :verified)}
  end

  defp fetch_reviews(number, opts) do
    reviews = Keyword.get(opts, :review_comments_fun, &Client.fetch_pull_request_reviews/2)

    case reviews.(number, opts) do
      {:ok, rows, _etag} when is_list(rows) -> {:ok, rows}
      {:error, _} = error -> error
      _ -> {:error, :agent_review_comments_unavailable}
    end
  end

  @spec restore(map(), map(), String.t(), keyword(), (-> :ok | {:error, term()})) :: :ok | {:error, term()}
  def restore(observation, row, issue, opts, arm) do
    classify = Keyword.get(opts, :approval_carry_classifier, &GithubCIPoller.classify_contribution/4)

    with "verified" <- row["agent_review"],
         :ok <- PrePrEvidence.verify(get_in(observation.rest, ["base", "repo", "full_name"]), observation.rest["body"], observation.head),
         :identical <- classify.(row["from"], observation.head, observation.number, opts) do
      arm.()
    else
      _ -> request_review(observation, issue, opts)
    end
  end

  @doc "Re-arms a human approval only while the contribution it approved is unchanged."
  @spec restore_human(map(), map(), keyword(), (-> :ok | {:error, term()})) :: :ok | {:error, term()}
  def restore_human(observation, row, opts, arm) do
    classify = Keyword.get(opts, :approval_carry_classifier, &GithubCIPoller.classify_contribution/4)

    case classify.(row["from"], observation.head, observation.number, opts) do
      :identical -> arm.()
      _changed -> :ok
    end
  end

  @spec request_review(map(), String.t(), keyword()) :: :ok | {:error, term()}
  def request_review(observation, issue, opts) do
    with :ok <- disarm(observation, opts) do
      TicketRouting.request_agent_review(observation, issue, opts)
    end
  end

  @spec authorized?(map(), keyword()) :: boolean()
  def authorized?(%{auto_merge_request: %{}}, _opts), do: true

  def authorized?(%{number: number, head: head}, opts) do
    case Journal.state(opts) do
      {:ok, state} -> get_in(state, ["#{number}:#{head}", "recovery_agent_review"]) == true
      _ -> false
    end
  end

  def authorized?(_, _opts), do: false

  @spec preserve_authorization(map(), atom(), keyword()) :: :ok | {:error, term()}
  def preserve_authorization(%{number: number, head: head, auto_merge_request: %{}}, :verified, opts) do
    Journal.update(opts, fn state ->
      key = "#{number}:#{head}"
      {:ok, Map.update(state, key, %{"recovery_agent_review" => true}, &Map.put(&1, "recovery_agent_review", true))}
    end)
  end

  def preserve_authorization(_, _, _), do: :ok

  @spec disarm(map(), keyword()) :: :ok | {:error, term()}
  def disarm(%{number: number, auto_merge_request: %{}}, opts) do
    case Keyword.get(opts, :disable_auto_merge_fun, &LandingWithdrawal.disable_auto_merge/2).(number, opts) do
      {:ok, _actions} -> :ok
      {:error, reason, _actions} -> {:error, reason}
    end
  end

  def disarm(_observation, _opts), do: :ok
end

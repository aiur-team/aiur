defmodule Aiur.LandingWatch.AgentReviewRecovery do
  @moduledoc false

  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.{Client, LandingWithdrawal}
  alias Aiur.LandingWatch.TicketRouting
  alias Aiur.{MergePolicy, PrePrEvidence, ReviewPolicy}

  @spec mode(map(), keyword()) :: {:ok, :human | :verified | :missing} | {:error, term()}
  def mode(observation, opts) do
    case Keyword.get_lazy(opts, :agent_review, &ReviewPolicy.current_agent_review/0) do
      nil -> {:ok, :human}
      %{} = policy -> agent_review(observation, policy, opts)
    end
  end

  defp agent_review(observation, policy, opts) do
    paths = Keyword.get(opts, :review_paths_fun, &Client.fetch_pull_request_changed_paths/2)

    with {:ok, paths} when is_list(paths) <- paths.(observation.number, Keyword.put(opts, :freshness, :strict)),
         false <- MergePolicy.any_path_matches?(policy.always_human_paths, paths) do
      check_evidence(observation, opts)
    else
      true -> {:ok, :human}
      {:error, _} = error -> error
      _ -> {:error, :agent_review_paths_unavailable}
    end
  end

  defp check_evidence(%{rest: rest, head: head, number: number}, opts) do
    reviews = Keyword.get(opts, :review_comments_fun, &Client.fetch_pull_request_reviews/2)

    case reviews.(number, opts) do
      {:ok, rows, _etag} when is_list(rows) ->
        comments = Enum.filter(rows, &(&1["state"] == "COMMENTED"))
        {:ok, if(ReviewPolicy.evidence_error(rest, head, comments), do: :missing, else: :verified)}

      {:error, _} = error ->
        error

      _ ->
        {:error, :agent_review_comments_unavailable}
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

  @spec request_review(map(), String.t(), keyword()) :: :ok | {:error, term()}
  def request_review(observation, issue, opts) do
    with :ok <- disarm(observation, opts) do
      TicketRouting.request_agent_review(observation, issue, opts)
    end
  end

  @spec disarm(map(), keyword()) :: :ok | {:error, term()}
  def disarm(%{number: number, auto_merge_request: %{}}, opts) do
    case Keyword.get(opts, :disable_auto_merge_fun, &LandingWithdrawal.disable_auto_merge/2).(number, opts) do
      {:ok, _actions} -> :ok
      {:error, reason, _actions} -> {:error, reason}
    end
  end

  def disarm(_observation, _opts), do: :ok
end

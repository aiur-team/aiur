defmodule Aiur.GitHub.LandingWithdrawal do
  alias Aiur.GitHub.Access
  alias Aiur.{PrePrEvidence, ReviewPolicy}

  @moduledoc """
  Takes a pull request out of the merge queue and turns its auto-merge off.

  A `CHANGES_REQUESTED` review does not touch the queue on GitHub's side, so a
  rejected PR keeps its slot and its group keeps failing (#4676). An Executor
  approval later lands the PR through the normal merge path.
  """

  @type action :: :dequeued | :auto_merge_disabled

  @doc """
  The armed or queued PR's head and the head its approval names. With `agent_review?: true`,
  Aiur PRs prefer the PR author's agent review in effect when auto-merge was armed.
  Other repositories use the latest agent review when the PR has no approval.
  A queued PR carries `queued?: true`; GitHub clears its auto-merge request, so
  its enqueue time stands in for the arm time.
  """
  @spec approved_auto_merge_head(integer(), keyword()) ::
          {:ok, %{required(:head_sha) => String.t(), required(:approved_head_sha) => String.t(), optional(:agent_review) => :at_arm | :latest, optional(:queued?) => true}}
          | :not_applicable
          | {:error, term()}
  def approved_auto_merge_head(pr_number, opts \\ []) when is_integer(pr_number) do
    query =
      "query AiurStaleApprovedHead($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { state headRefOid reviewDecision author { login } autoMergeRequest { enabledAt } mergeQueueEntry { enqueuedAt } reviews(states: APPROVED, last: 1) { nodes { commit { oid } } } agentReviews: reviews(states: COMMENTED, last: 50) { nodes { body author { login } commit { oid } submittedAt } } } } }"

    with {:ok, token} <- Access.require_token(opts),
         {:ok, {owner, name}} <- Access.parse_repo(),
         {:ok, body} <-
           Access.github_graphql(Keyword.get(opts, :request_fun, &Access.default_request_fun/1), token, query, %{"owner" => owner, "name" => name, "number" => pr_number},
             caller: "stale_approved_head"
           ) do
      agent_review = agent_review_mode(Keyword.get(opts, :agent_review?, false), owner, name)
      body |> get_in(["data", "repository", "pullRequest"]) |> landing_heads(agent_review)
    else
      {:error, _reason} = error -> error
    end
  end

  defp agent_review_mode(false, _owner, _name), do: :disabled
  defp agent_review_mode(true, owner, name), do: if(PrePrEvidence.required?("#{owner}/#{name}"), do: :at_arm, else: :latest)

  defp landing_heads(%{"state" => "OPEN", "mergeQueueEntry" => %{} = entry} = pr, agent_review) do
    armed = pr["autoMergeRequest"] || %{"enabledAt" => entry["enqueuedAt"]}

    case approved_auto_merge_heads(Map.put(pr, "autoMergeRequest", armed), agent_review) do
      {:ok, heads} -> {:ok, Map.put(heads, :queued?, true)}
      other -> other
    end
  end

  defp landing_heads(pr, agent_review), do: approved_auto_merge_heads(pr, agent_review)

  defp approved_auto_merge_heads(nil, _agent_review?), do: :not_applicable

  defp approved_auto_merge_heads(%{"state" => state}, _agent_review?) when state != "OPEN", do: :not_applicable
  defp approved_auto_merge_heads(%{"state" => "OPEN", "autoMergeRequest" => nil}, _agent_review?), do: :not_applicable

  # An approval at the current head wins over an older agent review.
  defp approved_auto_merge_heads(%{"reviewDecision" => "APPROVED", "headRefOid" => head, "reviews" => %{"nodes" => [%{"commit" => %{"oid" => head}}]}}, _agent_review?)
       when is_binary(head),
       do: :not_applicable

  defp approved_auto_merge_heads(%{"state" => "OPEN", "headRefOid" => head} = pr, :at_arm) when is_binary(head) do
    case agent_reviewed_head(pr, :at_arm) do
      nil -> approved_auto_merge_heads(pr, :disabled)
      reviewed -> agent_review_heads(head, reviewed, :at_arm)
    end
  end

  defp approved_auto_merge_heads(%{"state" => "OPEN", "reviewDecision" => decision, "headRefOid" => head} = pr, :latest)
       when decision != "APPROVED" and is_binary(head),
       do: agent_review_heads(head, agent_reviewed_head(pr, :latest), :latest)

  defp approved_auto_merge_heads(%{"state" => "OPEN", "reviewDecision" => decision}, _agent_review?) when decision != "APPROVED",
    do: :not_applicable

  defp approved_auto_merge_heads(
         %{
           "state" => "OPEN",
           "headRefOid" => head,
           "reviewDecision" => "APPROVED",
           "autoMergeRequest" => %{},
           "reviews" => %{"nodes" => [%{"commit" => %{"oid" => approved}}]}
         },
         _agent_review?
       )
       when is_binary(head) and is_binary(approved) do
    if head == approved, do: :not_applicable, else: {:ok, %{head_sha: head, approved_head_sha: approved}}
  end

  defp approved_auto_merge_heads(_incomplete, _agent_review?), do: {:error, :approval_or_auto_merge_unconfirmed}

  defp agent_review_heads(head, reviewed, mode) when is_binary(reviewed) and reviewed != head,
    do: {:ok, %{head_sha: head, approved_head_sha: reviewed, agent_review: mode}}

  defp agent_review_heads(_head, _reviewed, _mode), do: :not_applicable

  defp agent_reviewed_head(pr, mode) do
    author = get_in(pr, ["author", "login"])
    enabled_at = get_in(pr, ["autoMergeRequest", "enabledAt"])

    (get_in(pr, ["agentReviews", "nodes"]) || [])
    |> Enum.filter(&(agent_review_by?(&1, author) and review_eligible?(&1, enabled_at, mode)))
    |> List.last()
    |> case do
      %{"commit" => %{"oid" => oid}} -> oid
      nil -> nil
    end
  end

  defp review_eligible?(_review, _enabled_at, :latest), do: true

  defp review_eligible?(%{"submittedAt" => submitted_at}, enabled_at, :at_arm) when is_binary(submitted_at) and is_binary(enabled_at) do
    with {:ok, submitted, _} <- DateTime.from_iso8601(submitted_at),
         {:ok, enabled, _} <- DateTime.from_iso8601(enabled_at) do
      DateTime.compare(submitted, enabled) != :gt
    else
      _ -> false
    end
  end

  defp review_eligible?(_review, _enabled_at, :at_arm), do: false

  defp agent_review_by?(%{"author" => %{"login" => login}, "commit" => %{"oid" => oid}, "body" => body}, author)
       when is_binary(author) and login == author and is_binary(oid) and is_binary(body),
       do: ReviewPolicy.review_body_at?(body, oid)

  defp agent_review_by?(_review, _author), do: false

  @auto_merge "mutation AiurAgentReviewAutoMerge($id: ID!, $head: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, expectedHeadOid: $head}) { pullRequest { number } } }"
  @mark_ready "mutation AiurAgentReviewMarkReady($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { isDraft headRefOid } } }"

  @doc "Marks a draft ready and confirms GitHub still reports the reviewed head."
  @spec mark_pull_request_ready(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def mark_pull_request_ready(node_id, head, opts) do
    with {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

      case Access.github_graphql(request_fun, token, @mark_ready, %{"id" => node_id}, caller: "agent_review_mark_ready") do
        {:ok, %{"data" => %{"markPullRequestReadyForReview" => %{"pullRequest" => %{"isDraft" => false, "headRefOid" => ^head}}}}} -> :ok
        {:ok, _} -> {:error, :ready_or_reviewed_head_unconfirmed}
        {:error, _} = error -> error
      end
    end
  end

  @doc "Arms auto-merge pinned to `head`; GitHub refuses it if the PR has moved on."
  @spec enable_auto_merge(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def enable_auto_merge(node_id, head, opts \\ []) do
    with {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

      case Access.github_graphql(request_fun, token, @auto_merge, %{"id" => node_id, "head" => head}, caller: Keyword.get(opts, :caller, "agent_review_auto_merge")) do
        {:ok, %{"data" => %{"enablePullRequestAutoMerge" => %{}}}} -> :ok
        {:ok, _} -> {:error, :auto_merge_unconfirmed}
        {:error, _} = error -> error
      end
    end
  end

  @spec withdraw(integer(), keyword()) :: {:ok, [action()]} | {:error, term(), [action()]}
  def withdraw(pr_number, opts \\ []) when is_integer(pr_number) do
    withdraw(pr_number, opts, :queue_and_auto_merge)
  end

  @spec disable_auto_merge(integer(), keyword()) :: {:ok, [action()]} | {:error, term(), [action()]}
  def disable_auto_merge(pr_number, opts \\ []) when is_integer(pr_number) do
    withdraw(pr_number, opts, :auto_merge_only)
  end

  defp withdraw(pr_number, opts, mode) do
    with {:ok, token} <- Access.require_token(opts),
         {:ok, {owner, name}} <- Access.parse_repo() do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      caller = Keyword.get(opts, :caller, "landing_withdrawal")
      graphql = fn query, variables -> Access.github_graphql(request_fun, token, query, variables, caller: caller) end
      withdraw_read(graphql, fn -> read(graphql, owner, name, pr_number) end, mode)
    else
      {:error, reason} -> {:error, reason, []}
    end
  end

  defp withdraw_read(graphql, read, mode) do
    with {:ok, pr} <- read.(),
         {:ok, dequeued} <- if(mode == :auto_merge_only, do: {:ok, []}, else: dequeue(graphql, pr)) do
      # Dequeuing can clear the auto-merge request itself, so re-read before disabling it.
      with {:ok, pr} <- reread(dequeued, pr, read),
           {:ok, disabled} <- disable_auto_merge_request(graphql, pr) do
        {:ok, dequeued ++ disabled}
      else
        {:error, reason} -> {:error, reason, dequeued}
      end
    else
      {:error, reason} -> {:error, reason, []}
    end
  end

  defp reread([], pr, _read), do: {:ok, pr}
  defp reread(_dequeued, _pr, read), do: read.()

  defp read(graphql, owner, name, number) do
    query = """
    query AiurLandingWithdrawal($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) { pullRequest(number: $number) { id mergeQueueEntry { id } autoMergeRequest { enabledAt } } }
    }
    """

    case graphql.(query, %{"owner" => owner, "name" => name, "number" => number}) do
      {:ok, %{"data" => %{"repository" => %{"pullRequest" => %{"id" => id} = pr}}}} when is_binary(id) -> {:ok, pr}
      {:ok, _body} -> {:error, :invalid_pull_request}
      {:error, _reason} = error -> error
    end
  end

  defp dequeue(graphql, %{"id" => id, "mergeQueueEntry" => %{}}) do
    query = "mutation AiurDequeuePullRequest($id: ID!) { dequeuePullRequest(input: {id: $id}) { mergeQueueEntry { id } } }"

    case graphql.(query, %{"id" => id}) do
      {:ok, %{"data" => %{"dequeuePullRequest" => %{}}}} -> {:ok, [:dequeued]}
      {:ok, _body} -> {:error, :dequeue_unconfirmed}
      {:error, _reason} = error -> error
    end
  end

  defp dequeue(_graphql, _pr), do: {:ok, []}

  defp disable_auto_merge_request(graphql, %{"id" => id, "autoMergeRequest" => %{}}) do
    query = "mutation AiurDisableAutoMerge($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { pullRequest { id } } }"

    case graphql.(query, %{"id" => id}) do
      {:ok, %{"data" => %{"disablePullRequestAutoMerge" => %{}}}} -> {:ok, [:auto_merge_disabled]}
      {:ok, _body} -> {:error, :disable_auto_merge_unconfirmed}
      {:error, _reason} = error -> error
    end
  end

  defp disable_auto_merge_request(_graphql, _pr), do: {:ok, []}
end

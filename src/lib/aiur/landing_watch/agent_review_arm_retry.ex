defmodule Aiur.LandingWatch.AgentReviewArmRetry do
  @moduledoc false

  alias Aiur.AgentRunner.AgentReviewHandoff
  alias Aiur.GitHub.CIRecovery
  alias Aiur.Issue
  alias Aiur.LandingWatch.{Journal, TicketLookup}
  alias Aiur.Orchestrator.ReworkGate

  @field "agent_review_arm_retry"

  @spec schedule(pos_integer(), String.t(), DateTime.t(), keyword()) :: :ok | {:error, term()}
  def schedule(number, head, reset_at, opts) do
    key = "#{number}:#{head}"
    deadline = DateTime.to_unix(reset_at, :millisecond)

    Journal.update(opts, fn state ->
      if get_in(state, [key, @field]) == "attempted",
        do: {:error, :agent_review_retry_exhausted},
        else: {:ok, Map.update(state, key, %{@field => deadline}, &Map.update(&1, @field, deadline, fn current -> max(current, deadline) end))}
    end)
  end

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{number: number, head: head, merge_queue_entry: nil, auto_merge_request: nil} = observation, opts) do
    key = "#{number}:#{head}"
    now = Keyword.get_lazy(opts, :now_ms, fn -> System.system_time(:millisecond) end)

    with {:ok, state} <- Journal.state(opts),
         due when is_integer(due) and due <= now <- get_in(state, [key, @field]),
         false <- get_in(state, ["merge_group_head_holds", key]) == true,
         {:ok, ticket, status, false, false} when status in ["ci-wait", "human-review", "merging"] <- TicketLookup.fetch(observation, opts) do
      retry(observation, %Issue{identifier: ticket}, key, due, opts)
    else
      {:error, _} = error -> error
      _ -> :continue
    end
  end

  def process(_observation, _opts), do: :continue

  defp retry(%{number: number} = observation, issue, key, due, opts) do
    with {:ok, {:arm, %{"number" => ^number} = pr} = decision} <- AgentReviewHandoff.check(issue, "human-review", opts),
         true <- same_head_and_base?(pr, observation),
         :ok <- verify_live(observation, opts),
         {:ok, true} <- claim(key, due, opts) do
      AgentReviewHandoff.arm(decision, issue, Keyword.put(opts, :agent_review_retry?, true))
    else
      {:refused, :pr_evidence_unavailable, _} -> {:error, :agent_review_retry_evidence_unavailable}
      {:error, _} = error -> error
      _ -> :continue
    end
  end

  defp same_head_and_base?(pr, observation) do
    ReworkGate.head_sha(pr) == observation.head and get_in(pr, ["base", "ref"]) == observation.base
  end

  defp verify_live(%{number: number, head: head, base: base}, opts) do
    observe = Keyword.get(opts, :agent_arm_observe_fun, &CIRecovery.observe/2)

    case observe.(number, Keyword.put(opts, :caller, "agent_review_arm_retry")) do
      {:ok, %{"state" => "OPEN", "headRefOid" => ^head, "baseRefName" => ^base, "isDraft" => false, "mergeQueueEntry" => nil, "autoMergeRequest" => nil}} -> :ok
      {:ok, _} -> :changed
      {:error, _} = error -> error
    end
  end

  defp claim(key, due, opts) do
    Journal.update(opts, fn state ->
      if get_in(state, [key, @field]) == due and get_in(state, ["merge_group_head_holds", key]) != true,
        do: {:ok, put_in(state, [key, @field], "attempted"), true},
        else: {:ok, state, false}
    end)
  end
end

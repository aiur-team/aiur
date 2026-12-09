defmodule Aiur.LandingWatch.MainRedRearm do
  @moduledoc """
  Re-arms agent-reviewed PRs that lost auto-merge while main was red (#8709).

  `open_window/2` records the recovery on `system.main.ci.failed.resolved`; for
  `@window_ms` afterwards each poll re-arms covered PRs, at most `@per_pace` per
  `@pace_ms`. A PR whose head moved only by a base merge reuses the
  `AgentReviewRecovery.restore/5` path used by the conflict update; one with new
  non-merge commits gets a review request from that same path.
  """

  alias Aiur.GitHub.LandingWithdrawal
  alias Aiur.LandingWatch.{AgentReviewRecovery, Classifier, Journal, TicketLookup}
  alias Aiur.ReviewPolicy

  @key "main_red_rearm"
  @window_ms 6 * 3_600_000
  @pace_ms 15 * 60_000
  @per_pace 4

  @spec open_window({integer(), integer()}, keyword()) :: :ok | {:error, term()}
  def open_window({_red_since, recovered_at}, opts) do
    Journal.update(opts, &{:ok, Map.put(&1, @key, %{"recovered_at" => recovered_at, "armed" => []})})
  end

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{merge_queue_entry: nil, auto_merge_request: nil, draft?: false, number: number, head: head, rest: rest, raw: raw} = observation, opts) do
    now = Keyword.get_lazy(opts, :now_ms, fn -> System.system_time(:millisecond) end)

    with true <- observation[:review_decision] != "CHANGES_REQUESTED" and not Classifier.approved_at_head?(raw),
         true <- TicketLookup.same_repo?(observation),
         {:ok, %{@key => %{"recovered_at" => at}}} when now - at < @window_ms <- Journal.state(opts),
         reviewed when is_binary(reviewed) <- ReviewPolicy.reviewed_head(rest["body"]),
         {:ok, mode} when mode == :verified or (mode == :missing and reviewed != head) <- AgentReviewRecovery.mode(observation, opts),
         {:ok, issue, state, false, false} when state in ["human-review", "ci-wait", "merging"] <- TicketLookup.fetch(observation, opts),
         false <- Journal.merge_group_head_held?(number, head, opts) == {:ok, true},
         true <- Keyword.get(opts, :worker_live_fun, &TicketLookup.live_worker?/1).(issue) == false,
         {:ok, true} <- claim(now, opts) do
      rearm(observation, mode, reviewed, issue, opts)
    else
      {:error, _} = error -> error
      _ -> :continue
    end
  end

  def process(_observation, _opts), do: :continue

  defp rearm(observation, :verified, _reviewed, _issue, opts), do: arm(observation, opts)

  defp rearm(observation, :missing, reviewed, issue, opts),
    do: AgentReviewRecovery.restore(observation, %{"agent_review" => "verified", "from" => reviewed}, issue, opts, fn -> arm(observation, opts) end)

  defp arm(%{node_id: id, head: head}, opts) when is_binary(id),
    do: Keyword.get(opts, :auto_merge_fun, &LandingWithdrawal.enable_auto_merge/3).(id, head, opts)

  defp arm(_observation, _opts), do: {:error, :missing_pull_request_node_id}

  defp claim(now, opts) do
    Journal.update(opts, fn state ->
      row = Map.fetch!(state, @key)
      recent = Enum.filter(row["armed"] || [], &(&1 > now - @pace_ms))

      if length(recent) < @per_pace,
        do: {:ok, Map.put(state, @key, Map.put(row, "armed", [now | recent])), true},
        else: {:ok, state, false}
    end)
  end
end

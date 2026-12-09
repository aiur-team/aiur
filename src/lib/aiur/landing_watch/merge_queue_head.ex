defmodule Aiur.LandingWatch.MergeQueueHead do
  @moduledoc "Observes the GitHub merge queue head and repairs missing Actions suites."

  require Logger

  alias Aiur.{Config, LandingWatch}
  alias Aiur.GitHub.Client
  alias Aiur.LandingWatch.{Classifier, Journal, MergeGroupJournal, MergeQueueWatchdogRecovery, Observer}

  @threshold_ms 20 * 60_000
  @snapshot_key "merge_queue_head"
  @attempt_key "missing_actions_recovery"
  @alert_marker "missing-merge-group-actions"

  @spec reconcile([map()], boolean(), keyword()) :: :ok | {:error, term()}
  def reconcile(observations, recover?, opts) do
    base = Keyword.get_lazy(opts, :base_branch, &Config.base_branch/0)
    now = Keyword.get(opts, :now_ms, System.system_time(:millisecond))
    pr = Enum.find(observations, &queue_head?(&1, base))
    snapshot = observe(pr, now, opts)

    with {:ok, {snapshot, journal}} <- record(pr, snapshot, opts),
         :ok <- report_interrupted(observations, journal, now, opts) do
      if recover?, do: maybe_recover(pr, snapshot, now, opts), else: :ok
    end
  end

  @spec snapshot(map()) :: map() | nil
  def snapshot(journal), do: Map.get(journal, @snapshot_key)

  defp queue_head?(%{base: base, merge_queue_entry: %{"position" => 1}}, base), do: true
  defp queue_head?(_, _), do: false

  defp observe(nil, now, _opts), do: %{"observed_at_ms" => now, "state" => "empty"}

  defp observe(pr, now, opts) do
    entry = pr.merge_queue_entry
    group = group_head(pr)

    %{
      "number" => pr.number,
      "entry_id" => entry["id"],
      "state" => entry["state"],
      "group" => group,
      "enqueued_at_ms" => timestamp(entry["enqueuedAt"]),
      "observed_at_ms" => now,
      "actions" => suite_status(group, opts)
    }
  end

  defp timestamp(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, datetime, _offset} -> DateTime.to_unix(datetime, :millisecond)
      _ -> nil
    end
  end

  defp timestamp(_), do: nil

  defp group_head(%{head: head, merge_queue_entry: %{"headCommit" => %{"oid" => oid}}}) when is_binary(oid) and oid != head, do: oid
  defp group_head(_), do: nil

  defp suite_status(group, opts) when is_binary(group) do
    case Observer.actions_check_suites(group, opts) do
      {:ok, statuses} ->
        statuses

      {:error, reason} ->
        Logger.warning("merge queue head Actions suites unavailable for #{group}: #{inspect(reason)}")
        nil
    end
  end

  defp suite_status(_, _), do: nil

  defp record(pr, snapshot, opts) do
    Journal.update(opts, fn journal ->
      previous = Map.get(journal, @snapshot_key, %{})
      snapshot = Map.put(snapshot, "missing_since_ms", missing_since(snapshot, previous))
      row = Map.get(journal, pr_key(pr), %{})
      due? = recovery_action(row, snapshot["observed_at_ms"]) != :stop
      {:ok, Map.put(journal, @snapshot_key, snapshot), {Map.put(snapshot, "attempt_due?", due?), journal}}
    end)
  end

  defp missing_since(%{"state" => "AWAITING_CHECKS", "actions" => [], "entry_id" => id, "group" => group} = snapshot, previous)
       when is_binary(id) and is_binary(group) do
    case previous do
      %{"entry_id" => ^id, "group" => ^group, "missing_since_ms" => since} when is_integer(since) -> since
      _ -> snapshot["observed_at_ms"]
    end
  end

  defp missing_since(_, _), do: nil

  defp pr_key(%{number: number, head: head}), do: "#{number}:#{head}"
  defp pr_key(_), do: nil

  defp recovery_action(%{"alerts" => %{@alert_marker => true}}, _now), do: :stop
  defp recovery_action(%{@attempt_key => %{"attempted_at_ms" => at}}, now) when now - at >= @threshold_ms, do: :alert
  defp recovery_action(%{@attempt_key => _}, _now), do: :stop
  defp recovery_action(_, _now), do: :recover

  defp maybe_recover(pr, %{"missing_since_ms" => since, "attempt_due?" => true} = snapshot, now, opts) when is_integer(since) and now - since >= @threshold_ms do
    with {:ok, fresh} <- revalidate(pr, opts),
         :ok <- confirm_missing(fresh, snapshot, opts),
         {:ok, action} <- claim(fresh, snapshot, now, opts) do
      perform(action, fresh, snapshot, now, opts)
    else
      {:skip, _} -> :ok
      {:error, _} = error -> error
    end
  end

  defp maybe_recover(_pr, _snapshot, _now, _opts), do: :ok

  defp confirm_missing(pr, snapshot, opts) do
    case suite_status(snapshot["group"], opts) do
      [] -> :ok
      actions -> record_changed_suites(pr, snapshot, actions, opts)
    end
  end

  defp record_changed_suites(pr, snapshot, actions, opts) do
    with {:ok, _} <- record(pr, Map.put(snapshot, "actions", actions), opts), do: {:skip, :missing_suites_not_confirmed}
  end

  defp revalidate(pr, opts) do
    refresh = Keyword.get(opts, :live_observations_fun, &Observer.refresh_queue/2)

    with {:ok, [fresh]} <- refresh.([pr], opts),
         true <- same_candidate?(fresh, pr),
         true <- review_allows_recovery?(fresh.raw, pr.review_decision) do
      {:ok, fresh}
    else
      {:error, _} = error -> error
      _ -> {:skip, :queue_head_changed}
    end
  end

  # An unchanged queue admission can come from agent review or GitHub without
  # mandatory approvals. A changed review decision requires a new observation.
  defp review_allows_recovery?(%{"reviewDecision" => "APPROVED"} = pr, "APPROVED"), do: Classifier.approved_at_head?(pr)
  defp review_allows_recovery?(%{"reviewDecision" => decision}, decision) when decision in [nil, "REVIEW_REQUIRED"], do: true
  defp review_allows_recovery?(_, _), do: false

  defp same_candidate?(
         %{state: "OPEN", draft?: false, mergeable: mergeable, node_id: id, head: head, merge_queue_entry: %{"id" => entry, "state" => "AWAITING_CHECKS"}} = fresh,
         %{node_id: id, head: head, base: base, merge_queue_entry: %{"id" => entry}} = pr
       )
       when is_binary(id) and is_binary(head) and mergeable in ["MERGEABLE", "UNKNOWN"] do
    queue_head?(fresh, base) and group_head(fresh) == group_head(pr)
  end

  defp same_candidate?(_, _), do: false

  defp claim(pr, snapshot, now, opts) do
    Journal.update(opts, fn journal ->
      key = pr_key(pr)
      row = Map.get(journal, key, %{})

      case recovery_action(row, now) do
        :recover -> reserve(journal, key, row, snapshot, now)
        action -> {:ok, journal, action}
      end
    end)
  end

  defp reserve(journal, key, row, snapshot, now) do
    case MergeGroupJournal.take_requeue_slot(journal, now) do
      {:ok, journal, :ok} ->
        attempt = %{"attempted_at_ms" => now, "entry_id" => snapshot["entry_id"], "group" => snapshot["group"]}
        {:ok, Map.put(journal, key, Map.put(row, @attempt_key, attempt)), :recover}

      {:error, :merge_group_requeue_limit_reached} ->
        {:ok, journal, :stop}
    end
  end

  defp perform(:stop, _pr, _snapshot, _now, _opts), do: :ok

  defp perform(:alert, pr, snapshot, _now, opts) do
    alert(pr, snapshot, "still has zero GitHub Actions check suites after one recovery attempt", opts)
  end

  defp perform(:recover, pr, snapshot, now, opts) do
    case MergeQueueWatchdogRecovery.dequeue_for_missing_checks(pr.node_id, opts) do
      :ok -> rearm(pr, snapshot, opts)
      :held -> release_unsent_attempt(pr, now, opts)
      {:error, _} = error -> report_failure(pr, snapshot, error, opts)
    end
  end

  defp rearm(pr, snapshot, opts) do
    with :ok <- Client.enable_auto_merge(pr.node_id, pr.head, Keyword.put(opts, :caller, "landing_watch_queue_head_auto_merge")),
         :ok <- record_rearm(pr, opts) do
      Logger.info("merge queue head PR ##{pr.number} auto-merge re-enabled after missing Actions suites on #{snapshot["group"]}")
      :ok
    else
      {:error, _} = error -> report_failure(pr, snapshot, error, opts)
    end
  end

  defp report_failure(pr, snapshot, {:error, reason} = error, opts) do
    with :ok <- alert(pr, snapshot, "recovery could not be confirmed (#{inspect(reason)})", opts), do: error
  end

  defp release_unsent_attempt(pr, now, opts) do
    Journal.update(opts, fn journal ->
      key = pr_key(pr)

      case get_in(journal, [key, @attempt_key]) do
        %{"attempted_at_ms" => ^now} ->
          {_attempt, journal} = pop_in(journal, [key, @attempt_key])
          {:ok, Map.update!(journal, "merge_group_requeues", &List.delete(&1, now))}

        _ ->
          {:ok, journal}
      end
    end)
  end

  defp record_rearm(pr, opts) do
    Journal.update(opts, fn journal -> {:ok, put_in(journal, [pr_key(pr), @attempt_key, "rearmed"], true)} end)
  end

  # Catch a stopped poll between the two GitHub mutations without replaying either.
  defp report_interrupted(observations, journal, now, opts) do
    Enum.reduce_while(observations, :ok, fn pr, :ok ->
      attempt = interrupted_attempt(pr, Map.get(journal, pr_key(pr)), now)

      case alert_interrupted(pr, attempt, opts) do
        :ok -> {:cont, :ok}
        {:error, _} = error -> {:halt, error}
      end
    end)
  end

  defp alert_interrupted(_pr, nil, _opts), do: :ok
  defp alert_interrupted(pr, attempt, opts), do: alert(pr, attempt, "is outside the queue and auto-merge was not confirmed", opts)

  defp interrupted_attempt(%{state: "OPEN", merge_queue_entry: nil, auto_merge_request: nil}, row, now) do
    case row do
      %{"alerts" => %{@alert_marker => true}} -> nil
      %{@attempt_key => %{"rearmed" => true}} -> nil
      %{@attempt_key => %{"attempted_at_ms" => at} = attempt} when now - at >= @threshold_ms -> attempt
      _ -> nil
    end
  end

  defp interrupted_attempt(_, _, _), do: nil

  defp alert(pr, snapshot, detail, opts) do
    message =
      "Merge queue head PR ##{pr.number} (entry #{snapshot["entry_id"]}, merge-group SHA #{snapshot["group"]}) #{detail}. Automatic retries stopped."

    LandingWatch.emit_once(pr, @alert_marker, "system.pr.landing.merge_queue_recovery_gave_up", message, "missing_merge_group_actions_suites", true, opts)
  end
end

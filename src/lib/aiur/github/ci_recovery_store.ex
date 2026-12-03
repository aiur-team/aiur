defmodule Aiur.GitHub.CIRecoveryStore do
  @moduledoc "Strict, daemon-private journal of CI recovery attempts and failed handoffs."
  alias Aiur.{CIApprovalStore, JsonStore}

  @spec read(String.t(), integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def read(target, pr, opts) do
    case JsonStore.read(path(opts), %{}) do
      {:ok, entries} when is_map(entries) ->
        entry = Map.get(entries, target, %{})
        normalize(entry, pr)

      {:error, _} = error ->
        error

      _ ->
        {:error, :invalid_ci_recovery_journal}
    end
  end

  defp normalize(%{"pr" => pr, "cycles" => cycles, "heads" => heads} = entry, pr) when is_integer(cycles) and cycles >= 0 and is_map(heads) do
    if valid_attempts?(heads, entry) and valid_cancelled_runs?(entry["cancelled_runs"]) and valid_hold?(entry["hold"]) and
         valid_limit_hold?(entry["limit_hold"]) and valid_landing_reruns?(Map.get(entry, "landing_reruns", %{})) and is_list(Map.get(entry, "attentions", [])),
       do: {:ok, entry},
       else: {:error, :invalid_ci_recovery_entry}
  end

  defp normalize(%{"pr" => pr}, pr), do: {:error, :invalid_ci_recovery_entry}
  defp normalize(entry, pr) when is_map(entry), do: {:ok, %{"pr" => pr, "cycles" => 0, "heads" => %{}}}
  defp normalize(_, _), do: {:error, :invalid_ci_recovery_entry}

  defp valid_attempts?(heads, entry), do: valid_heads?(heads) and valid_interrupted_heads?(Map.get(entry, "interrupted_heads", %{}))

  defp valid_heads?(heads) when is_map(heads), do: Enum.all?(heads, fn {sha, attempt} -> is_binary(sha) and valid_attempt?(attempt) end)

  defp valid_interrupted_heads?(heads) when is_map(heads) do
    Enum.all?(heads, fn {sha, entry} -> is_binary(sha) and (valid_attempt?(entry) or valid_lookup?(entry)) end)
  end

  defp valid_interrupted_heads?(_), do: false

  defp valid_landing_reruns?(claims) when is_map(claims) do
    Enum.all?(claims, fn {head, ids} -> is_binary(head) and is_list(ids) and Enum.all?(ids, &(is_integer(&1) and &1 > 0)) end)
  end

  defp valid_landing_reruns?(_), do: false

  defp valid_lookup?(%{"lookup_at" => time} = lookup) when is_integer(time) do
    Enum.all?(Map.keys(lookup), &(&1 in ["lookup_at", "missing_since", "missing_alerted"])) and
      (is_nil(lookup["missing_since"]) or is_integer(lookup["missing_since"])) and is_boolean(Map.get(lookup, "missing_alerted", false))
  end

  defp valid_lookup?(_), do: false

  defp valid_hold?(nil), do: true

  defp valid_hold?(%{"sha" => sha, "reason" => reason, "tests" => tests, "mode" => mode}),
    do: is_binary(sha) and is_binary(reason) and is_binary(tests) and mode in ["hold", "fallback", "landing", "transient", "base"]

  defp valid_hold?(_), do: false
  defp valid_limit_hold?(nil), do: true
  defp valid_limit_hold?(%{"sha" => sha, "retry_at" => retry_at}), do: is_binary(sha) and is_integer(retry_at)
  defp valid_limit_hold?(_), do: false
  defp valid_attempt?(%{"runs" => [_ | _] = runs} = attempt), do: valid_time?(attempt) and is_list(attempt["checks"]) and Enum.all?(runs, &valid_run?/1)
  defp valid_attempt?(_), do: false
  defp valid_time?(%{"requested_at" => time} = attempt), do: is_integer(time) and (not Map.has_key?(attempt, "error") or is_binary(attempt["error"]))
  defp valid_time?(_), do: false
  defp valid_run?(%{"id" => id, "attempt" => attempt}), do: is_integer(id) and id > 0 and is_integer(attempt) and attempt > 0
  defp valid_run?(_), do: false

  defp valid_cancelled_runs?(nil), do: true
  defp valid_cancelled_runs?(runs) when is_list(runs), do: Enum.all?(runs, &valid_cancelled_run?/1)
  defp valid_cancelled_runs?(_), do: false
  defp valid_cancelled_run?(%{"id" => id, "sha" => sha}) when is_integer(id) and id > 0 and is_binary(sha), do: true
  defp valid_cancelled_run?(_), do: false

  @doc "Records Actions runs cancelled by Aiur so CI recovery will not restart them."
  @spec record_cancelled_run(String.t(), integer(), String.t(), integer(), keyword()) :: :ok | {:error, term()}
  def record_cancelled_run(target, pr, sha, run_id, opts) do
    case update(
           target,
           pr,
           fn entry ->
             runs = Enum.reject(entry["cancelled_runs"] || [], &(&1["id"] == run_id))
             Map.put(entry, "cancelled_runs", [%{"id" => run_id, "sha" => sha} | runs] |> Enum.take(100))
           end,
           opts
         ) do
      {:ok, _} -> :ok
      {:error, _} = error -> error
    end
  end

  @spec forget_cancelled_run(String.t(), integer(), integer(), keyword()) :: :ok | {:error, term()}
  def forget_cancelled_run(target, pr, run_id, opts) do
    case update(
           target,
           pr,
           fn entry ->
             runs = Enum.reject(entry["cancelled_runs"] || [], &(&1["id"] == run_id))
             Map.put(entry, "cancelled_runs", runs)
           end,
           opts
         ) do
      {:ok, _} -> :ok
      {:error, _} = error -> error
    end
  end

  @spec claim_landing_rerun(String.t(), integer(), String.t(), pos_integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def claim_landing_rerun(target, pr, head, run_id, opts) do
    update(
      target,
      pr,
      fn entry ->
        runs = get_in(entry, ["interrupted_heads", head, "runs"]) || []
        claims = Map.get(entry, "landing_reruns", %{})

        if Enum.any?(runs, &(&1["id"] == run_id)) do
          {:error, :interrupted_attempt_already_claimed}
        else
          # The landing journal owns submission. Its write can fail after this claim is saved.
          updated = Map.update(claims, head, [run_id], &Enum.uniq([run_id | &1]))
          Map.put(entry, "landing_reruns", updated)
        end
      end,
      opts
    )
  end

  @spec update(String.t(), integer(), (map() -> map() | {:error, term()}), keyword()) :: {:ok, map()} | {:error, term()}
  def update(target, pr, fun, opts) do
    journal = path(opts)

    :global.trans({{__MODULE__, journal}, self()}, fn ->
      with {:ok, entries} when is_map(entries) <- JsonStore.read(journal, %{}),
           {:ok, prior} <- read(target, pr, opts),
           %{} = entry <- fun.(prior) do
        JsonStore.write!(journal, Map.put(entries, target, entry))
        {:ok, entry}
      else
        {:error, _} = error -> error
        _ -> {:error, :invalid_ci_recovery_journal}
      end
    end)
  rescue
    error -> {:error, {:ci_recovery_journal_failed, Exception.message(error)}}
  end

  @spec reserve_reruns(term(), pos_integer(), pos_integer(), pos_integer(), keyword()) :: :ok | {:error, :limit_reached | term()}
  def reserve_reruns(poll_id, count, per_poll, per_hour, opts) do
    journal = path(opts)
    now = Keyword.get(opts, :ci_recovery_now, System.system_time(:second))

    :global.trans({{__MODULE__, journal}, self()}, fn ->
      case JsonStore.read(journal, %{}) do
        {:ok, entries} when is_map(entries) -> reserve_from_journal(entries, poll_id, count, now, per_poll, per_hour, journal)
        {:error, _} = error -> error
        _ -> {:error, :invalid_ci_recovery_journal}
      end
    end)
  rescue
    error -> {:error, {:ci_recovery_journal_failed, Exception.message(error)}}
  end

  defp reserve_from_journal(entries, poll_id, count, now, per_poll, per_hour, journal) do
    reruns = get_in(entries, ["_limits", "reruns"]) || []

    case Enum.all?(reruns, &(is_map(&1) and is_integer(&1["at"]) and is_binary(&1["poll"]))) do
      true -> reserve_recent_rerun(entries, reruns, poll_id, count, now, per_poll, per_hour, journal)
      false -> {:error, :invalid_ci_recovery_limits}
    end
  end

  defp reserve_recent_rerun(entries, reruns, poll_id, count, now, per_poll, per_hour, journal) do
    recent = Enum.filter(reruns, &(now - &1["at"] < 3_600))
    poll_key = inspect(poll_id)

    current_poll = Enum.count(recent, &(&1["poll"] == poll_key))

    cond do
      count > per_poll or count > per_hour ->
        {:error, :ticket_exceeds_rerun_limit}

      current_poll + count > per_poll ->
        {:error, :poll_limit_reached}

      length(recent) + count > per_hour ->
        retry_at = recent |> Enum.min_by(& &1["at"]) |> Map.fetch!("at") |> Kernel.+(3_600)
        {:error, {:hour_limit_reached, retry_at}}

      true ->
        reservations = List.duplicate(%{"at" => now, "poll" => poll_key}, count)
        updated = Map.put(entries, "_limits", %{"reruns" => reservations ++ recent})
        JsonStore.write!(journal, updated)
        :ok
    end
  end

  @spec evidence_path(keyword()) :: Path.t()
  def evidence_path(opts), do: path(opts) <> ".evidence"

  defp path(opts), do: Keyword.get(opts, :ci_recovery_path, CIApprovalStore.path_for() <> ".recovery")
end

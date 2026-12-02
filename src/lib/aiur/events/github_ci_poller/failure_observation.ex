defmodule Aiur.Events.GithubCIPoller.FailureObservation do
  @moduledoc "Stable failed-check identity for suppressing replayed CI observations."

  alias Aiur.GitHub.CIRecoveryStore

  @fields [:id, :name, :kind, :result, :started_at, :completed_at, :url]
  @version "ci-failure:v1:"

  @spec handled?(map(), map()) :: boolean()
  def handled?(entry, %{head_sha: head_sha, failures: failures}), do: entry["last_cycle"] == signature(head_sha, failures)

  @spec route(map(), map(), (map() -> map())) :: map()
  def route(result, entry, on_new) do
    if handled?(entry, result),
      do: result |> Map.put(:decision, :pending) |> Map.put(:pending_reason, :ci_recovery) |> Map.put(:recovery, "handled_failure"),
      else: on_new.(result)
  end

  @spec signature(String.t(), [map()]) :: String.t()
  def signature(head_sha, failures) when is_binary(head_sha) and is_list(failures) do
    evidence = failures |> Enum.map(&projection/1) |> Enum.sort()
    digest = :crypto.hash(:sha256, :erlang.term_to_binary({head_sha, evidence}, [:deterministic]))
    @version <> Base.encode16(digest, case: :lower)
  end

  defp projection(failure), do: @fields |> Enum.map(&field(failure, &1)) |> List.to_tuple()
  defp field(failure, key), do: Map.get(failure, key, Map.get(failure, Atom.to_string(key)))

  @spec record_pass(map(), map(), keyword(), function()) :: :ok | {:error, term()}
  def record_pass(issue, %{pr_number: number} = result, opts, attention) when is_integer(number) do
    case update(issue, result, &(&1 |> Map.put("cycles", 0) |> Map.delete("last_cycle") |> Map.delete("hold") |> Map.delete("limit_hold") |> Map.put("attentions", [])), opts) do
      {:ok, _} ->
        :ok

      {:error, error} ->
        attention.(issue, result, "journal_failed", error, opts)
        {:error, error}
    end
  end

  def record_pass(_, _, _, _), do: :ok

  @spec record_failure(map(), map(), keyword(), function()) :: :ok | {:error, term()}
  def record_failure(issue, result, opts, attention) do
    token = signature(result.head_sha, result.failures)

    case update(issue, result, &count_cycle(&1, token), opts) do
      {:ok, entry} ->
        if entry["cycles"] >= 3, do: attention.(issue, result, "loop", "#{entry["cycles"]} failed CI/rework cycles", opts)
        :ok

      {:error, error} ->
        attention.(issue, result, "journal_failed", error, opts)
        {:error, error}
    end
  end

  defp count_cycle(entry, token) do
    if entry["last_cycle"] == token, do: entry, else: entry |> Map.put("last_cycle", token) |> Map.update!("cycles", &(&1 + 1))
  end

  defp update(issue, result, fun, opts), do: CIRecoveryStore.update(to_string(issue.identifier || issue.id), result.pr_number, fun, opts)
end

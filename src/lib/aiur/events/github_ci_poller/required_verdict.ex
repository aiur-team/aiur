defmodule Aiur.Events.GithubCIPoller.RequiredVerdict do
  @moduledoc """
  Narrows a raw CI evaluation to what the required checks decide (#4200).

  A failing check that no ruleset or branch protection requires cannot block a
  merge, so it must not send the ticket to rework. A cancelled run with no
  newer run is missing CI, not failed CI.

  A cancelled run stays pending so the recovery layer can make one bounded
  rerun attempt for the current head.
  """

  alias Aiur.Events.GithubCIPoller.CancelledRun

  @spec settle(map(), [map()], String.t(), keyword()) :: map()
  def settle(result, runs, head_sha, opts) do
    if required_checks_unavailable?(opts),
      do: unavailable(result, opts),
      else: settle_known(result, runs, head_sha, opts)
  end

  defp settle_known(%{decision: decision, failures: failures} = result, all_runs, _head_sha, opts) when decision in [:pending, :failed] do
    required = Enum.filter(failures, &required_failure?([&1], opts))
    result = Map.put(result, :required_failures, required)
    runs = Map.get(result, :check_runs, all_runs)
    cancelled = cancelled_checks(all_runs, runs, required)

    cond do
      cancelled != [] ->
        Map.merge(result, %{decision: :pending, pending_reason: :ci_cancelled, failures: [], cancelled_checks: cancelled})

      terminal_incomplete_failure?(result, runs, required) ->
        result |> Map.put(:decision, :failed) |> Map.delete(:pending_reason)

      decision == :failed and required == [] ->
        %{result | decision: :passed, failures: []}

      true ->
        result
    end
  end

  defp settle_known(result, _all_runs, _head_sha, _opts), do: result

  defp terminal_incomplete_failure?(%{decision: :pending, pending_reason: :check_runs_incomplete}, runs, [_ | _]), do: cancelled_only?(runs)
  defp terminal_incomplete_failure?(_result, _runs, _required), do: false

  defp cancelled_checks(_all_runs, runs, []) do
    if cancelled_only?(runs), do: Enum.filter(runs, &(&1["conclusion"] == "cancelled")), else: []
  end

  defp cancelled_checks(all_runs, _runs, failures) do
    groups =
      all_runs
      |> Enum.group_by(&CancelledRun.run_key/1)
      |> Map.values()
      |> Enum.filter(&CancelledRun.cancelled?(%{"event" => "pull_request"}, &1))

    if Enum.all?(failures, fn failure -> Enum.any?(groups, &contains_failure?(&1, failure)) end) do
      for group <- groups, Enum.any?(failures, &contains_failure?(group, &1)), check <- group, check["conclusion"] == "cancelled", do: check
    else
      []
    end
  end

  defp contains_failure?(group, failure) do
    failure[:kind] != "commit_status" and
      Enum.any?(group, &(&1["conclusion"] == "failure" and &1["name"] == failure.name and &1["id"] == failure[:id]))
  end

  defp required_checks_unavailable?(opts),
    do: match?({:error, _}, Keyword.fetch!(opts, :required_checks))

  defp unavailable(result, opts) do
    {:error, reason} = Keyword.fetch!(opts, :required_checks)

    Map.merge(result, %{
      decision: :pending,
      pending_reason: :required_checks_unavailable,
      failures: [],
      error: reason
    })
  end

  @spec passed?(%{name: String.t(), app_id: integer() | nil}, [map()], [map()]) :: boolean()
  def passed?(%{name: name, app_id: app_id}, runs, statuses) do
    Enum.any?(runs, fn run ->
      Map.get(run, "name") == name and Map.get(run, "status") == "completed" and
        Map.get(run, "conclusion") in ~w(success neutral) and
        (app_id in [nil, -1] or get_in(run, ["app", "id"]) == app_id)
    end) or
      (app_id in [nil, -1] and
         Enum.any?(
           statuses,
           &(Map.get(&1, "context") == name and Map.get(&1, "state") == "success")
         ))
  end

  @doc """
  Required checks that finished without passing (skipped and the like), as
  failures. A required check with no run yet is not listed: it may still start.
  """
  @spec finished_unpassed([map()], [map()], [map()]) :: [map()]
  def finished_unpassed(required, runs, statuses) do
    for check <- required,
        not passed?(check, runs, statuses),
        run <- [Enum.find(runs, &unpassed_run?(&1, check))],
        run != nil do
      %{
        id: run["id"],
        name: check.name,
        kind: "check_run",
        result: run["conclusion"] || "unknown",
        completed_at: run["completed_at"],
        url: run["details_url"] || run["html_url"],
        excerpt: nil
      }
    end
  end

  defp unpassed_run?(run, %{name: name, app_id: app_id}) do
    Map.get(run, "name") == name and Map.get(run, "status") == "completed" and
      Map.get(run, "conclusion") not in ~w(success neutral) and
      (app_id in [nil, -1] or get_in(run, ["app", "id"]) == app_id)
  end

  # With no required checks configured, every failure decides. A failed read
  # is quarantined before this fallback can classify any failure.
  @doc false
  @spec required_failure?([map()], keyword()) :: boolean()
  def required_failure?(failures, opts) do
    case Keyword.fetch!(opts, :required_checks) do
      {:ok, [_ | _] = required} ->
        names = MapSet.new(required, & &1.name)
        Enum.any?(failures, &(&1.name in names))

      _ ->
        failures != []
    end
  end

  defp cancelled_only?(runs) do
    Enum.all?(runs, &(Map.get(&1, "status") == "completed")) and
      Enum.any?(runs, &(Map.get(&1, "conclusion") == "cancelled"))
  end
end

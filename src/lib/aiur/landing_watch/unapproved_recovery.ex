defmodule Aiur.LandingWatch.UnapprovedRecovery do
  @moduledoc false

  alias Aiur.GitHub.Client
  alias Aiur.LandingWatch.{ConflictRouting, LocalRead, PrRerun, PrRerunClassifier, TicketLookup}
  alias Aiur.Orchestrator.TicketTransition

  @spec process(map(), keyword()) :: :ok | {:error, term()}
  def process(%{draft?: true}, _opts), do: :ok
  def process(%{review_decision: "CHANGES_REQUESTED"}, _opts), do: :ok
  def process(%{raw: %{"isDraft" => true}}, _opts), do: :ok
  def process(%{raw: %{"reviewDecision" => "CHANGES_REQUESTED"}}, _opts), do: :ok

  def process(observation, opts) do
    with {red_since, recovered_at} = window
         when is_integer(red_since) and is_integer(recovered_at) <-
           Keyword.get(opts, :main_ci_recovery_window),
         false <- ConflictRouting.conflicting?(observation),
         {:ok, runs} <-
           Keyword.get(opts, :recovery_runs_fun, &recovery_runs/2).(observation, opts),
         in_window <-
           Enum.filter(runs, fn run ->
             recovery_run_in_window?(run, window) and stale_merge_ref?(run, opts)
           end),
         true <- in_window != [],
         :submitted <- PrRerun.recover_main_ci(observation, in_window, window, opts) do
      recover_error_ticket(observation, in_window, opts)
    else
      false -> :ok
      _ -> :ok
    end
  end

  defp stale_merge_ref?(run, opts),
    do: Keyword.get(opts, :stale_merge_ref_fun, &PrRerunClassifier.stale_merge_ref?/2).(run, opts)

  defp recover_error_ticket(observation, runs, opts) do
    case Keyword.get(opts, :ticket_lookup_fun, &TicketLookup.fetch/2).(observation, opts) do
      {:ok, issue, "error", false, false} ->
        transition =
          Keyword.get(opts, :transition_fun, fn identifier, target, options ->
            TicketTransition.write_state(identifier, target, options)
          end)

        case transition.(issue, "rework", writer: :landing_watch, expected_state: "error") do
          :ok ->
            names = Enum.map_join(runs, ", ", &Map.get(&1, "name", "CI"))
            base_branch = Keyword.get_lazy(opts, :base_branch, &Aiur.Config.base_branch/0)

            message =
              "Ticket #{issue} moved from agent:error to agent:rework after #{base_branch} CI recovered; failed checks were rerun: #{names}."

            Keyword.get(opts, :alert_emitter, &Aiur.Alerts.emit_system/2).(
              "system.pr.landing.recovery",
              central: true,
              needs_attention: false,
              message: message,
              reason: message
            )

          {:error, _} = error ->
            error

          _ ->
            {:error, :ticket_recovery_transition_unconfirmed}
        end

      _ ->
        :ok
    end
  end

  defp recovery_run_in_window?(run, {red_since, recovered_at}) do
    case DateTime.from_iso8601(run["started_at"] || "") do
      {:ok, started, _} ->
        timestamp = DateTime.to_unix(started, :millisecond)

        run["status"] == "completed" and
          run["conclusion"] in ["failure", "timed_out", "startup_failure"] and
          timestamp >= red_since and timestamp <= recovered_at

      _ ->
        false
    end
  end

  defp recovery_runs(%{head: head}, opts) do
    with {:ok, %{check_runs: runs}} <-
           LocalRead.run(
             Keyword.get(opts, :ci_status_fun, &Client.fetch_commit_ci_status/2),
             [head, opts],
             opts
           ) do
      failed =
        Enum.filter(
          runs,
          &(&1["status"] == "completed" and
              &1["conclusion"] in ["failure", "timed_out", "startup_failure"])
        )

      Keyword.get(opts, :hydrate_failed_jobs_fun, &Aiur.LandingWatch.hydrate_failed_jobs/2).(
        failed,
        opts
      )
    end
  end
end

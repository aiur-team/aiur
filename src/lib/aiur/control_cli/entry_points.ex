defmodule Aiur.ControlCLI.EntryPoints do
  @moduledoc false
  alias Aiur.AnalyticsCLI
  alias Aiur.BuildOrder.EstimateCLI
  alias Aiur.BuildOrdersCLI
  alias Aiur.CommandsCLI
  alias Aiur.ControlCall.Audit
  alias Aiur.ControlCLI.CallerContext
  alias Aiur.ControlCLI.ExecutorRequest
  alias Aiur.ExecutorCommandCLI
  alias Aiur.GitHubCostCLI
  alias Aiur.GitHubUsageCLI
  alias Aiur.Orchestrator.StatusReport
  alias Aiur.Ownership.CLI, as: OwnershipCLI
  alias Aiur.Ownership.ExternalClaimsCLI
  alias Aiur.Ownership.MigrateCLI
  alias Aiur.Ownership.RemoteRework
  alias Aiur.UnitsCLI
  alias Aiur.Workspace.Ownership
  alias Aiur.Workspace.Ownership.HoldStatus
  import Aiur.Orchestrator.ControlCLI.Output, only: [print_failure: 3]
  import Aiur.ControlCLI.Protocol, only: [control_error: 1, exit_marker: 1, guarded: 2]

  @spec commands(keyword()) :: :ok
  def commands(opts \\ []) do
    guarded("commands", fn -> CommandsCLI.run(opts) |> exit_marker() end)
  end

  @spec commands_repair(keyword()) :: :ok
  def commands_repair(opts \\ []) do
    guarded("commands repair", fn -> CommandsCLI.Repair.run(opts) |> exit_marker() end)
  end

  @spec operator_relay_answer(keyword()) :: :ok
  def operator_relay_answer(opts) when is_list(opts) do
    guarded("operator-relay-answer", fn ->
      case CallerContext.check(opts) do
        :ok -> opts |> Keyword.drop(CallerContext.keys()) |> Aiur.OperatorRelayCLI.answer(error_fun: &control_error/1) |> exit_marker()
        {:error, reason} -> refuse_relay(opts, reason)
      end
    end)
  end

  # Only the attended Executor may relay operator answers; the daemon decides from caller evidence, not the CLI's environment.
  defp refuse_relay(opts, reason) do
    _ =
      Audit.append(%{
        at: DateTime.utc_now() |> DateTime.to_iso8601(),
        event: "operator_relay_refused",
        call: "Aiur.AgentControlCLI.operator_relay_answer/1",
        actor: Aiur.ControlCall.actor(),
        decision_id: opts[:decision_id],
        relayed_by: opts[:relayed_by],
        outcome: "refused",
        reason: Atom.to_string(reason)
      })

    message =
      if reason == :agent_workspace,
        do: "relayed operator answers are refused from agent workspaces; only the attended Executor may relay",
        else: "relayed operator answers require caller context from the aiur CLI"

    control_error("aiur: operator-relay-answer #{message}")
    exit_marker(1)
  end

  @spec executor_ack(keyword()) :: :ok
  def executor_ack(opts) when is_list(opts) do
    guarded("executor-ack", fn -> opts |> ExecutorCommandCLI.ack(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec executor_claim_decision(keyword()) :: :ok
  def executor_claim_decision(opts) when is_list(opts) do
    guarded("executor-claim-decision", fn -> opts |> ExecutorCommandCLI.claim(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec executor_release_decision(keyword()) :: :ok
  def executor_release_decision(opts) when is_list(opts) do
    guarded("executor-release-decision", fn -> opts |> ExecutorCommandCLI.release(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec command_request(keyword()) :: :ok
  def command_request(opts) do
    guarded("command request", fn -> opts |> ExecutorRequest.request(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec command_cancel(keyword()) :: :ok
  def command_cancel(opts) do
    guarded("command cancel", fn -> opts |> ExecutorRequest.cancel(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec executor_answer(keyword()) :: :ok
  def executor_answer(opts) when is_list(opts) do
    guarded("executor-answer", fn -> opts |> ExecutorCommandCLI.answer(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec operator_answer(keyword()) :: :ok
  def operator_answer(opts) when is_list(opts) do
    guarded("answer", fn -> opts |> Aiur.OperatorAnswerCLI.answer() |> exit_marker() end)
  end

  @spec operator_answer_preview(keyword()) :: :ok
  def operator_answer_preview(opts) when is_list(opts) do
    guarded("answer preview", fn -> opts |> Aiur.OperatorAnswerCLI.preview() |> exit_marker() end)
  end

  @spec executor_escalate(keyword()) :: :ok
  def executor_escalate(opts) when is_list(opts) do
    guarded("executor-escalate", fn -> opts |> ExecutorCommandCLI.escalate(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec executor_reclassify(keyword()) :: :ok
  def executor_reclassify(opts) when is_list(opts), do: guarded("executor-reclassify", fn -> opts |> ExecutorCommandCLI.reclassify(error_fun: &control_error/1) |> exit_marker() end)
  @spec executor_moot(keyword()) :: :ok
  def executor_moot(opts) when is_list(opts) do
    guarded("executor-moot", fn -> opts |> ExecutorCommandCLI.moot(error_fun: &control_error/1) |> exit_marker() end)
  end

  @spec units(keyword()) :: :ok
  def units(opts \\ []), do: UnitsCLI.run(opts) |> exit_marker()

  @spec feature(keyword()) :: :ok
  def feature(opts \\ []), do: guarded("feature", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.FeatureCLI.run() |> exit_marker() end)

  @spec lane(keyword()) :: :ok
  def lane(opts \\ []), do: guarded("lane", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.LaneCLI.run() |> exit_marker() end)

  @spec epic(keyword()) :: :ok
  def epic(opts \\ []), do: guarded("epic", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.EpicCLI.run() |> exit_marker() end)

  @spec build_orders(keyword()) :: :ok
  def build_orders(opts \\ []), do: guarded("build-orders", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> BuildOrdersCLI.run() |> exit_marker() end)

  @spec ticket_estimate(keyword()) :: :ok
  def ticket_estimate(opts \\ []), do: guarded("ticket estimate", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> EstimateCLI.run() |> exit_marker() end)

  @spec ticket_reopen(keyword()) :: :ok
  def ticket_reopen(opts), do: guarded("ticket reopen", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.TicketReopen.run() |> exit_marker() end)

  @spec ticket_consolidate(keyword()) :: :ok
  def ticket_consolidate(opts), do: guarded("ticket consolidate", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.TicketConsolidation.run() |> exit_marker() end)

  @spec ticket_owner(keyword()) :: :ok
  def ticket_owner(opts), do: guarded("ticket owner", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> OwnershipCLI.owner() |> exit_marker() end)

  @spec ticket_assign(keyword()) :: :ok
  def ticket_assign(opts), do: guarded("ticket assign", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> OwnershipCLI.assign() |> exit_marker() end)

  @spec claim_ticket(keyword()) :: :ok
  def claim_ticket(opts), do: guarded("claim", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> ExternalClaimsCLI.run() |> exit_marker() end)

  @spec receive_remote_rework(keyword()) :: :ok
  def receive_remote_rework(opts) do
    guarded("remote rework", fn ->
      case RemoteRework.receive_message(opts) do
        {:ok, id} ->
          IO.puts("queued rework request #{id}")
          exit_marker(0)

        {:error, :delivery_uncertain} ->
          IO.puts("__AIUR_REWORK_UNCERTAIN__")
          control_error("aiur: remote rework outcome is uncertain; inspect the retained request")
          exit_marker(75)

        {:error, reason} ->
          control_error("aiur: remote rework refused: #{inspect(reason)}")
          exit_marker(75)
      end
    end)
  end

  @spec ownership_migrate(keyword()) :: :ok
  def ownership_migrate(opts), do: guarded("ownership migrate", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> MigrateCLI.run() |> exit_marker() end)

  @spec queue(keyword()) :: :ok
  def queue(opts \\ []), do: guarded("queue", fn -> opts |> add_queue_capacity() |> Keyword.put(:error_fun, &control_error/1) |> Aiur.BuildQueueCLI.run() |> exit_marker() end)

  defp add_queue_capacity(opts) do
    if Keyword.get(opts, :verb, :show) == :show,
      do: Keyword.put_new(opts, :capacity, StatusReport.snapshot_api()),
      else: opts
  end

  @spec analytics(keyword()) :: :ok
  def analytics(opts \\ []), do: guarded("analytics", fn -> AnalyticsCLI.run(opts) |> exit_marker() end)

  @spec github_cost(keyword()) :: :ok
  def github_cost(opts \\ []), do: guarded("github-cost", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> GitHubCostCLI.run() |> exit_marker() end)

  @spec workflows(keyword()) :: :ok
  def workflows(opts), do: guarded("workflows", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.WorkflowEngine.CLI.run() |> exit_marker() end)

  @spec experiments(keyword()) :: :ok
  def experiments(opts \\ []), do: guarded("experiments", fn -> opts |> Keyword.put(:error_fun, &control_error/1) |> Aiur.ExperimentsCLI.run() |> exit_marker() end)

  @spec capabilities(keyword()) :: :ok
  def capabilities(opts \\ []), do: guarded("capabilities", fn -> Aiur.CapabilitiesCLI.run(opts) |> exit_marker() end)

  @spec github_usage(keyword()) :: :ok
  def github_usage(opts \\ []), do: guarded("github-usage", fn -> GitHubUsageCLI.run(opts) |> exit_marker() end)

  @doc """
  Releases one workspace ownership generation after the daemon verifies
  independent local provider-exit proof. The caller must name the generation
  shown by status so a stale recovery command cannot release a replacement.
  """
  @spec recover_workspace(String.t(), pos_integer()) :: :ok
  def recover_workspace(ticket, generation) when is_binary(ticket) and is_integer(generation) and generation > 0 do
    guarded("workspace-recover", fn ->
      ticket_key = workspace_recovery_ticket_key(ticket)

      {proof, check_failed} =
        case HoldStatus.for_ticket(ticket_key) do
          %{proof: value, check_failed: failed_check} -> {value, failed_check}
          _ -> {:unavailable, :hold_unavailable}
        end

      result = Ownership.recover_hold(ticket_key, generation, Aiur.Orchestrator.server())
      reconcile_workspace_wait(ticket_key, result)
      status = %{identifier: ticket, issue_id: ticket}

      report_workspace_recovery(result, ticket, generation, status, proof, check_failed)
    end)
  end

  defp reconcile_workspace_wait(ticket, result) when result in [:not_found, {:error, :generation_mismatch}] do
    GenServer.cast(Aiur.Orchestrator.server(), {:reconcile_workspace_wait, ticket})
  end

  defp reconcile_workspace_wait(_ticket, _result), do: :ok

  defp report_workspace_recovery({:ok, proof}, ticket, generation, _status, _previous_proof, _check_failed) do
    IO.puts("aiur: released workspace hold for #{ticket} generation #{generation} proof=#{proof}")
    exit_marker(0)
  end

  defp report_workspace_recovery(
         {:error, {:audit_write_failed, reason}},
         _ticket,
         _generation,
         _status,
         _proof,
         _check_failed
       ) do
    IO.puts("__AIUR_CONTROL_ERROR__:aiur: workspace recovery was not performed because its durable audit write failed (#{inspect(reason)})")
    exit_marker(1)
  end

  defp report_workspace_recovery(result, _ticket, _generation, status, proof, check_failed) do
    reason = if result == :not_found, do: :not_found, else: recovery_failure_reason(result)
    print_failure(:workspace_recover, status, reason)

    if reason == :cannot_release_without_proof do
      IO.puts("aiur: release check failed: #{recovery_check_description(check_failed)} (check_failed=#{check_failed}, proof=#{proof})")
    end

    exit_marker(1)
  end

  defp recovery_failure_reason(:not_held_for_reaping), do: :not_held_for_reaping
  defp recovery_failure_reason({:error, reason}), do: reason

  defp recovery_check_description(:pid_alive), do: "the recorded owner pid is still running"
  defp recovery_check_description(:start_time_within_tolerance), do: "the pid start time is within the live-owner tolerance"
  defp recovery_check_description(:owner_matches_daemon), do: "the daemon-owned workspace could not be verified idle"
  defp recovery_check_description(:owner_not_stale), do: "the lock file names a different owner"
  defp recovery_check_description(:lock_unreadable), do: "the lock file could not be verified"
  defp recovery_check_description(:proc_unreadable), do: "the process start time could not be verified"
  defp recovery_check_description(:pid_missing), do: "the lock has no owner pid"
  defp recovery_check_description(:lock_identity_unavailable), do: "the lock identity could not be verified"
  defp recovery_check_description(:host_lock_missing), do: "the hold has no recorded host lock"
  defp recovery_check_description(:remote_provider), do: "the provider is remote"
  defp recovery_check_description(:provider_still_tracked), do: "the provider is still tracked as running"
  defp recovery_check_description(:provider_exit_not_recorded), do: "provider exit was not recorded"
  defp recovery_check_description(:boot_probe_unavailable), do: "the host boot id could not be verified"
  defp recovery_check_description(_reason), do: "independent owner-exit proof is unavailable"

  defp workspace_recovery_ticket_key(ticket) do
    case Regex.run(~r/^(?:[^#\/]+\/[^#\/]+#|#)(\d+)$/, ticket) do
      [_, issue_number] -> issue_number
      _ -> ticket
    end
  end
end

defmodule Aiur.AgentControlCLI do
  @moduledoc false
  alias Aiur.Application.StartupChecks
  alias Aiur.Orchestrator.StatusCLI

  defdelegate prepare_handoff(opts \\ []), to: Aiur.Handoff, as: :prepare

  @spec status(keyword()) :: :ok
  def status(opts \\ []) do
    StatusCLI.print_status_wake_hint(opts)

    # `--json` stdout is one JSON object: the per-project rows, without the secrets notice.
    if opts[:json] do
      status_projects_json()
    else
      case StartupChecks.validate_hosted_secrets() do
        :ok -> :ok
        {:error, messages} -> Enum.each(messages, &IO.puts/1)
      end

      StatusCLI.status(opts)
    end
  end

  defdelegate status_projects_json(), to: Aiur.Project.StatusRows, as: :print
  defdelegate main_watch_state(), to: Aiur.MainWatch, as: :state
  defdelegate main_watch_inherited?(check, merge_base), to: Aiur.MainWatch, as: :inherited?
  defdelegate agents(opts \\ []), to: Aiur.Orchestrator.StatusCLI
  defdelegate watch(opts \\ []), to: Aiur.Orchestrator.StatusCLI
  defdelegate ledger(opts \\ []), to: Aiur.TicketLedger.CLI, as: :run
  defdelegate alerts(opts \\ []), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_sweep(opts), to: Aiur.ExecutorSweep.CLI, as: :rpc
  defdelegate commands(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate commands_repair(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  @spec command_request(keyword()) :: :ok
  defdelegate command_request(opts), to: Aiur.ControlCLI.EntryPoints
  @spec command_cancel(keyword()) :: :ok
  defdelegate command_cancel(opts), to: Aiur.ControlCLI.EntryPoints

  defdelegate operator_relay_answer(opts), to: Aiur.ControlCLI.EntryPoints
  @spec executor_ack(keyword()) :: :ok
  defdelegate executor_ack(opts), to: Aiur.ControlCLI.EntryPoints

  @spec executor_claim_decision(keyword()) :: :ok
  defdelegate executor_claim_decision(opts), to: Aiur.ControlCLI.EntryPoints

  @spec executor_release_decision(keyword()) :: :ok
  defdelegate executor_release_decision(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate executor_answer(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate operator_answer(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate operator_answer_preview(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate executor_escalate(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate executor_reclassify(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate executor_moot(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate units(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate feature(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate lane(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate epic(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate workflows(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate build_orders(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate ticket_estimate(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate ticket_reopen(opts), to: Aiur.ControlCLI.EntryPoints
  @spec ticket_consolidate(keyword()) :: :ok
  defdelegate ticket_consolidate(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate ticket_owner(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate ticket_assign(opts), to: Aiur.ControlCLI.EntryPoints
  @spec claim_ticket(keyword()) :: :ok
  defdelegate claim_ticket(opts), to: Aiur.ControlCLI.EntryPoints
  @spec receive_remote_rework(keyword()) :: :ok
  defdelegate receive_remote_rework(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate ownership_migrate(opts), to: Aiur.ControlCLI.EntryPoints
  defdelegate queue(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate analytics(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  @spec history_label_writes(keyword()) :: :ok
  defdelegate history_label_writes(opts), to: Aiur.HistoryLabelWritesCLI, as: :rpc
  defdelegate github_cost(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate experiments(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate capabilities(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate github_usage(opts \\ []), to: Aiur.ControlCLI.EntryPoints
  defdelegate executor_emit(topic, payload_json), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_say(text, attachment_paths), to: Aiur.Executor.ThreadCLI, as: :say
  defdelegate notify(kind, text, ticket, url), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_subscribe(topic), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_unsubscribe(topic), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_subscriptions(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_listen(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_listen(opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_wait(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_wait(opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_fast_forward(wake_id), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_fast_forward(wake_id, opts), to: Aiur.ExecutorAttention.CLI
  @spec executor_check(keyword()) :: :ok
  defdelegate executor_check(opts), to: Aiur.ControlCLI.ExecutorAttach, as: :check

  @spec executor_attach(keyword()) :: :ok
  defdelegate executor_attach(opts), to: Aiur.ControlCLI.ExecutorAttach, as: :attach
  @spec executor_detach(keyword()) :: :ok
  defdelegate executor_detach(opts), to: Aiur.Executor.AttachCLI, as: :detach
  @spec executor_session(keyword()) :: :ok
  defdelegate executor_session(opts), to: Aiur.Executor.SessionCLI, as: :rpc
  defdelegate executor_roster(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_roster(opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_claim(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_claim(opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_release(), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_release(opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_revoke(owner_id), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_revoke(owner_id, opts), to: Aiur.ExecutorAttention.CLI
  defdelegate executor_listen_validate(topic), to: Aiur.ExecutorAttention.CLI
  defdelegate todo(issue_ids, opts \\ []), to: Aiur.Orchestrator.TodoCLI
  defdelegate reset_budget(targets), to: Aiur.Orchestrator.ControlCLI
  defdelegate pause_global(), to: Aiur.Orchestrator.ControlCLI
  defdelegate resume_global(), to: Aiur.Orchestrator.ControlCLI
  defdelegate pause_project(project_id), to: Aiur.Project.Pause, as: :cli_pause
  defdelegate resume_project(project_id), to: Aiur.Project.Pause, as: :cli_resume
  defdelegate pause_fleet(opts \\ []), to: Aiur.ControlCLI.FleetPause, as: :pause_all
  defdelegate resume_fleet(opts \\ []), to: Aiur.ControlCLI.FleetPause, as: :resume_all
  defdelegate apply_fleet_pause_change(json), to: Aiur.ControlCLI.FleetPause, as: :apply_remote_change
  defdelegate set_max_agents(n), to: Aiur.Orchestrator.ControlCLI
  defdelegate set_setting(key, json_value), to: Aiur.ControlCLI.Settings, as: :set
  defdelegate set_setting(key, json_value, opts), to: Aiur.ControlCLI.Settings, as: :set
  defdelegate list_settings(opts \\ []), to: Aiur.ControlCLI.Settings, as: :list
  defdelegate unset_setting(key), to: Aiur.ControlCLI.Settings, as: :unset
  defdelegate unset_setting(key, opts), to: Aiur.ControlCLI.Settings, as: :unset
  defdelegate message(issue, text, message_id \\ nil), to: Aiur.Orchestrator.ControlCLI.Message
  @spec message_status(pos_integer()) :: :ok
  defdelegate message_status(request_id), to: Aiur.Orchestrator.ControlCLI.Message, as: :status
  defdelegate pause(targets), to: Aiur.Orchestrator.ControlCLI
  defdelegate resume(targets), to: Aiur.Orchestrator.ControlCLI

  defdelegate redispatch(targets, backend), to: Aiur.AgentControlCLI.Redispatch
  defdelegate rework(issue, reason), to: Aiur.AgentControlCLI.Rework
  defdelegate rework(issue, reason, opts), to: Aiur.AgentControlCLI.Rework
  defdelegate park(targets), to: Aiur.ControlCLI.Park, as: :run

  @spec clear_park([String.t()]) :: :ok
  defdelegate clear_park(targets), to: Aiur.ControlCLI.Park, as: :clear
  defdelegate blocker(opts), to: Aiur.ControlCLI.Blocker, as: :run
  defdelegate take(targets, owner), to: Aiur.ControlCLI.ExecutorOwnership, as: :take
  defdelegate release(targets, owner), to: Aiur.ControlCLI.ExecutorOwnership, as: :release
  defdelegate recover_workspace(ticket, generation), to: Aiur.ControlCLI.EntryPoints
  defdelegate usage(server \\ Aiur.ProviderMeterProjection, opts \\ []), to: Aiur.Accounting.CLI
  defdelegate accounts(json, harness \\ nil), to: Aiur.Accounting.CLI
  defdelegate usage_bar(percent), to: Aiur.ProviderMeters.CLI
end

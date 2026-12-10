defmodule Aiur.AgentRunner.ToolExecutor do
  @moduledoc """
  Binds dynamic tool execution to an agent issue and worker context.
  The executor namespaces alerts and events, manages subscriptions, and keeps
  blocker declaration immediately subscribed for prompt resume behavior.
  """

  alias Aiur.AgentRunner.{
    DecisionAttention,
    DeclaredBlockers,
    EpicSetter,
    FeatureWriter,
    ToolCoordination,
    ToolEvents
  }

  alias Aiur.AgentRunner.NoChangeHandoff
  alias Aiur.AgentRunner.ToolExecutor.TicketStateSetter

  alias Aiur.{Commands, CoordinationTasks, EventPublicationLog, Issue, Signal}

  alias Aiur.AgentTools.Dispatch
  alias Aiur.BuildOrder.HistoryBackfill
  alias Aiur.Events
  alias Aiur.GitHub.{IssueDependencies, Publication, TicketIntake}
  alias Aiur.{Orchestrator, Orchestrator.TicketTransition}

  alias Aiur.CodingAgent.Backend.ToolInvocation

  @doc false
  @spec execute((String.t(), term() -> map()), String.t() | nil, term(), term()) :: map()
  defdelegate execute(executor, tool, arguments, invocation_id), to: ToolInvocation

  @doc false
  @spec invocation_id() :: term()
  defdelegate invocation_id(), to: ToolInvocation

  @spec build(Issue.t(), Path.t() | nil, String.t() | nil, map(), keyword()) :: (String.t(), map() ->
                                                                                   map())
  def build(issue, workspace, worker_host, app_session \\ %{}, opts \\ []) do
    attempt_id = Keyword.get(opts, :attempt_id)
    handoff_server = Orchestrator.server()

    coordination = %{
      enqueue:
        Keyword.get(opts, :coordination_enqueuer, fn key, operation, enqueue_opts ->
          CoordinationTasks.enqueue(key, operation, CoordinationTasks, enqueue_opts)
        end),
      run:
        Keyword.get(opts, :coordination_runner, fn key, operation, run_opts ->
          CoordinationTasks.run(key, operation, CoordinationTasks, run_opts)
        end),
      declare_dependency: Keyword.get(opts, :dependency_declarer, &IssueDependencies.declare/2),
      unblock_dependency: Keyword.get(opts, :dependency_unblocker, &IssueDependencies.unblock/2),
      dependency_present: Keyword.get(opts, :dependency_present, &IssueDependencies.declared?/2),
      subscribe_blocker: Keyword.get(opts, :blocker_subscriber, &Orchestrator.subscribe_for_declared_blocker/2),
      unsubscribe_blocker: Keyword.get(opts, :blocker_unsubscriber, &Orchestrator.unsubscribe_for_declared_blocker/2),
      # `aiur_set_ticket_state` (#2805) re-reads the issue and makes the target the sole `agent:*` state label —
      # Agents need not guess the label to remove.
      set_ticket_state:
        Keyword.get(
          opts,
          :ticket_state_writer,
          &TicketTransition.write_state(&1, &2,
            writer: :agent_tool,
            identifier: issue.identifier,
            handoff_server: handoff_server
          )
        ),
      outcome_gate_labels: Map.get(issue, :labels, []) || [],
      outcome_gate_identifier: issue.identifier,
      handoff_command_retry: Keyword.get_lazy(opts, :handoff_command_retry, fn -> :atomics.new(2, []) end),
      outcome_decisions_fun: opts[:outcome_decisions_fun],
      open_commands_fun: opts[:open_commands_fun],
      outcome_outage_opts: Keyword.merge([decision_store: Keyword.get(opts, :decision_store, Commands.default_store()), ticket: issue], opts[:outcome_outage_opts] || []),
      merged_pr_finder: opts[:merged_pr_finder],
      ci_wait_pr_fetcher:
        Keyword.get(
          opts,
          :ci_wait_pr_fetcher,
          &Aiur.CodeHost.fetch_open_pull_request_for_branch/1
        )
    }

    event_handlers = %{
      decision_requester: Keyword.get(opts, :decision_requester, &Commands.request/2),
      settled_finder: &Commands.settled_answer(&1, issue, workspace, worker_host, Keyword.get(opts, :settled_answer_opts, [])),
      decision_lifecycle_recorder: Keyword.get(opts, :decision_lifecycle_recorder, &Commands.agent_lifecycle/3),
      attention_enricher: Keyword.get(opts, :attention_enricher, &Commands.enrich_attention/2),
      attention_opener: Keyword.get(opts, :attention_opener, &Commands.open_attention_with_decision/6),
      attention_resolver: Keyword.get(opts, :attention_resolver, &Commands.resolve_attention/2)
    }

    event_context = %{
      app_session: app_session,
      attempt_id: attempt_id,
      event_handlers: event_handlers,
      dependency_declarer: coordination.declare_dependency,
      dependency_subscriber: coordination.subscribe_blocker,
      enqueue: coordination.enqueue,
      run: coordination.run,
      issue: issue,
      publish: Keyword.get(opts, :event_bus_publisher, &Events.publish/3),
      publication_recorder:
        Keyword.get(opts, :event_publication_recorder, fn record ->
          EventPublicationLog.write(workspace, record)
        end),
      worker_host: worker_host,
      workspace: workspace
    }

    fn tool, arguments ->
      Dispatch.execute(
        tool,
        arguments,
        ticket_follow_up: &TicketIntake.follow_up(&1, issue, Keyword.get(opts, :ticket_intake_opts, [])),
        workflow_stage: workflow_stage(issue, opts[:workflow_stages]),
        message_reader:
          Keyword.get(opts, :message_reader, fn max ->
            Orchestrator.read_held_messages(issue.identifier, max)
          end),
        alert_emitter: fn name, message, reason, needs_attention, severity ->
          # Agent-emitted alerts are always per-ticket — namespace under
          # `ticket.<id>.agent.<name>` so subscribers can bind by ticket
          # (and so the alert log lines a single ticket together).
          # Names that already start with `ticket.` or `system.` pass
          # through unchanged so orchestrator-side callsites (which
          # pre-build the full topic) aren't double-prefixed.
          topic = ToolEvents.prefix_with_ticket_namespace(name, issue)

          Signal.agent_alert(topic, message,
            issue: issue,
            workspace: workspace,
            worker_host: worker_host,
            reason: reason,
            needs_attention: needs_attention,
            severity: severity,
            observation_identity: Issue.tracker_identity(issue),
            observation_source: %{kind: :agent_alert, name: name},
            observation_provenance: DecisionAttention.observation_provenance(app_session, attempt_id),
            occurred_at: DateTime.utc_now()
          )
        end,
        event_publisher: fn name, message, payload ->
          ToolEvents.emit_agent_event(event_context, name, message, payload)
        end,
        subscriber: fn pattern -> ToolCoordination.subscribe_for_issue(issue, pattern) end,
        unsubscriber: fn pattern -> ToolCoordination.unsubscribe_for_issue(issue, pattern) end,
        blocker_declarer: fn blocker_number ->
          issue
          |> ToolCoordination.declare_blocker_for_issue(blocker_number, coordination)
          |> DeclaredBlockers.after_declare(issue, blocker_number)
        end,
        unblocker: fn blocker_number ->
          issue
          |> ToolCoordination.unblock_for_issue(blocker_number, coordination)
          |> DeclaredBlockers.after_unblock(issue, blocker_number)
        end,
        history_exporter: fn args ->
          HistoryBackfill.tool_call(issue, args, Keyword.get(opts, :history_export_opts, []))
        end,
        feature_writer: fn args ->
          FeatureWriter.write(issue, args, Keyword.get(opts, :feature_opts, []))
        end,
        epic_setter: fn args -> EpicSetter.set(issue, args, Keyword.get(opts, :epic_opts, [])) end,
        ticket_state_setter: fn state_name, review_findings, outside_blocker ->
          TicketStateSetter.write(
            issue,
            state_name,
            coordination,
            workspace,
            worker_host,
            opts
            |> Keyword.put(:review_findings, review_findings)
            |> Keyword.put(:outside_blocker, outside_blocker),
            &ToolCoordination.ticket_coordination_key/1,
            &ToolCoordination.coordination_operation_opts/1
          )
        end,
        no_change_finisher: fn evidence, _tool_opts ->
          NoChangeHandoff.finish(issue, evidence, workspace, opts)
        end,
        publisher: fn request ->
          Publication.publish(issue, workspace, worker_host, request, opts)
        end,
        status_publisher: fn request ->
          Publication.pull_request_status(issue, request, opts)
        end,
        ready_publisher: fn request ->
          Publication.mark_ready(issue, workspace, worker_host, request, opts)
        end,
        review_publisher: fn request ->
          Publication.submit_review(issue, request, opts)
        end,
        comment_publisher: fn request ->
          Publication.write_comment(issue, request, opts)
        end
      )
    end
  end

  # The dispatcher names the workflow engine module, so this component holds no reference to it (#8294).
  defp workflow_stage(%Issue{id: id}, engine) when is_atom(engine) and not is_nil(engine), do: &engine.worker_stage(id, &1)
  defp workflow_stage(_issue, _engine), do: nil
end

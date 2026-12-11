defmodule Aiur.Application.ProjectChildren do
  @moduledoc """
  The child list of one project tree, in the relative order of the machine list.

  Only modules that register through `Aiur.Project.via/1` or `name/2` belong here
  (MPG-303..305): two trees of an unmigrated module would collide on its bare name.
  Unmigrated per-project modules stay machine-level and serve the daemon config.
  """

  alias Aiur.AgentEnvironment.UserSlice.Supervisor, as: SliceSupervisor
  alias Aiur.Application.WorkflowRequest
  alias Aiur.Orchestrator.QueueShare, as: Share
  alias Aiur.Project.Supervisors, as: ProjectSupervisors
  alias Aiur.TicketLedger.ReasonLabelRetirement

  @doc "Repository-scoped workers that projects mode starts in each project tree."
  @spec pollers() :: [module()]
  def pollers,
    do: [
      Aiur.LocalMergeQueue,
      Aiur.LandingWatch.BaseConflictNotice,
      Aiur.WorkflowEngine,
      Aiur.GitHub.Listeners,
      Aiur.Orchestrator.OperatorHoldSweep,
      Aiur.OverlapReviewer,
      Aiur.OverlapReviewer.Live,
      Share,
      Aiur.Orchestrator,
      Aiur.AgentTriggers,
      Aiur.Retention.Runner,
      Aiur.Workspace.Trash.Sweeper | List.wrap(Aiur.BuildQueue.child(true))
    ]

  @doc false
  @spec machine_children(boolean()) :: [Supervisor.child_spec() | module() | {module(), keyword()}]
  def machine_children(recording?) do
    [
      Supervisor.child_spec(SliceSupervisor, restart: :temporary),
      Aiur.Gateway.Capacity,
      ProjectSupervisors,
      {Aiur.Project.Watcher, alert_fun: &Aiur.Alerts.emit_system/2},
      ProjectSupervisors.boot_child_spec(recording?: recording?)
    ]
  end

  @doc false
  @spec local_merge_queue_child(boolean()) :: module() | nil
  def local_merge_queue_child(true), do: Aiur.LocalMergeQueue
  def local_merge_queue_child(false), do: nil

  @doc false
  @spec base_conflict_notice_children(boolean()) :: [module()]
  def base_conflict_notice_children(true), do: [Aiur.LandingWatch.BaseConflictNotice]
  def base_conflict_notice_children(false), do: []

  # Last children of the always-on list; new children append here to keep startup order.
  @doc false
  @spec trailing_children(boolean()) :: [module()]
  def trailing_children(github_tracker?), do: base_conflict_notice_children(github_tracker?) ++ [Aiur.Orchestrator.ConvergenceGuard]

  @doc false
  @spec agent_triggers_child() :: {module(), keyword()} | nil
  def agent_triggers_child do
    case Aiur.Config.settings() do
      {:ok, settings} ->
        trigger_child(Aiur.AgentTriggers.definitions(settings))

      {:error, _reason} ->
        nil
    end
  end

  defp trigger_child([]), do: nil
  defp trigger_child(triggers), do: {Aiur.AgentTriggers, triggers: triggers, start: &start_trigger/2}

  defp start_trigger(%{"native" => "optimizer"} = request, _since), do: Aiur.Optimizer.start(request)
  defp start_trigger(request, since), do: AiurWeb.AgentConversations.start_trigger(request, since)

  @doc "Called from the project root's `init/1`, so name helpers already see its context."
  @spec specs(Aiur.Project.t(), keyword()) :: [Supervisor.child_spec() | {module(), term()} | module()]
  def specs(%Aiur.Project{id: id} = project, opts) do
    [
      Aiur.WorkflowStore,
      Aiur.AgentPubSub.FleetRefresh,
      Aiur.AlertFeed.Backfill,
      Aiur.RepoBase,
      Aiur.Conversation.HeadTable,
      Aiur.Events.project_children(),
      {Aiur.WorkflowEngine, request_time: &WorkflowRequest.time/2},
      Aiur.GitHub.OpenIssueSnapshot,
      ReasonLabelRetirement.project_child(project),
      Aiur.BuildOrder.Features,
      Aiur.Orchestrator.OptimisticLedger,
      Aiur.Orchestrator.TrackedSet,
      Aiur.Orchestrator.Dispatcher.RebaseRework.Marks,
      Aiur.Orchestrator.SnapshotCache,
      Aiur.Orchestrator.SnapshotStore,
      Aiur.Orchestrator.SnapshotPublisher,
      Aiur.PauseContainment,
      # Seed the fail-closed admission table before the Orchestrator's first dispatch.
      Aiur.Orchestrator.SpendCap.Store,
      Aiur.GitHub.Listeners,
      Aiur.Orchestrator.OperatorHoldSweep,
      Aiur.OverlapReviewer,
      Aiur.OverlapReviewer.Live,
      Share.child(Keyword.get(opts, :recording?, true)),
      {Aiur.Orchestrator, name: Aiur.Project.name(Aiur.Orchestrator, id), initial_poll?: Application.get_env(:aiur, :orchestrator_initial_poll?, true)},
      Aiur.LocalMergeQueue,
      Aiur.BuildQueue.child(Keyword.get(opts, :recording?, true)),
      agent_triggers_child(),
      Aiur.LandingWatch.BaseConflictNotice,
      Aiur.Workspace.Trash.Sweeper,
      # Keep index restarts from cascading through the rest of the project.
      AiurWeb.Build.IndexSupervisor,
      Aiur.Retention.Runner
    ]
    |> List.flatten()
    |> Enum.reject(&is_nil/1)
  end
end

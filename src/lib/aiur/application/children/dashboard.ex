defmodule Aiur.Application.Children.Dashboard do
  @moduledoc false

  alias Aiur.BuildOrder.Component, as: BuildOrders
  alias Aiur.GitHub.AgentBudgetSocket
  alias Aiur.Instance.LeaseStore
  alias Aiur.Ownership
  alias Aiur.Ownership.{Fence, FenceCommand}

  @spec ownership_view_child([term()], keyword()) :: module() | nil
  def ownership_view_child(projects, opts) do
    if projects != [] or Keyword.get_lazy(opts, :ownership_enabled?, &Ownership.enabled?/0),
      do: Aiur.Ownership.View
  end

  @spec final_children(boolean(), keyword()) :: [term()]
  def final_children(dashboard?, opts) do
    List.wrap(
      if(dashboard?,
        do: [AiurWeb.DashboardAuth.ChallengeStore, AiurWeb.DashboardAuthRateLimit.Store]
      )
    ) ++
      List.wrap(if(LeaseStore.configured?(), do: AgentBudgetSocket)) ++
      fence_children() ++
      BuildOrders.child_specs(:estimates, opts) ++
      List.wrap(if(dashboard?, do: AiurWeb.Build.IndexSupervisor))
  end

  @spec cache_children(boolean(), keyword()) :: [term()]
  def cache_children(dashboard?, opts) do
    List.wrap(
      if(dashboard?,
        do: [
          Aiur.RunTelemetry.RetainedCache,
          Aiur.MainLineBuild.Cache,
          {AiurWeb.OperatorControlCenter.Analytics.Prewarmer, prewarm_on_start: Application.get_env(:aiur, :analytics_prewarm?, true)}
        ]
      )
    ) ++ if(dashboard?, do: BuildOrders.child_specs(:timeline_cache, opts), else: [])
  end

  # Both run whatever `instance.ownership` says: it is hot-reloadable, and a fence started only
  # under `github` left agents with no socket after a reload, refusing every push (#8794).
  defp fence_children do
    [
      Fence,
      Supervisor.child_spec(
        {AgentBudgetSocket, name: Ownership.FenceSocket, socket_path: AgentBudgetSocket.fence_socket_path(), command_fun: &FenceCommand.serve/1},
        id: Ownership.FenceSocket
      )
    ]
  end
end

defmodule AiurWeb.BuildOrder.DataSource do
  @moduledoc """
  Read-only boundary between Build Order LiveView orchestration and supervised
  projections/caches.

  Refresh cadence and provider I/O remain owned by the underlying services.
  This adapter deliberately exposes no provider or mutation callback.

  The two refresh callbacks are the exception that proves the rule: they buy a
  read, they do not write anything. Without a catalog one (#2544) a repository
  with no webhooks configured can only pick up new sub-issue and dependency
  edges by restarting the daemon.
  """

  alias Aiur.AgentPubSub
  alias Aiur.BuildOrder.{AdHocSource, CachedRoot, GraphProjection, PackStatus, SelectedRoot, TicketDetailCoordinator, TicketHistoryProvider}
  alias Aiur.BuildOrder.GraphProjection.Snapshot
  alias Aiur.BuildOrder.TicketDetail.CachedSnapshot
  alias Aiur.CurrentRunMembership
  alias Aiur.Orchestrator.StatusReport
  alias Aiur.TicketActivity
  alias Aiur.TrackerIdentity
  alias AiurWeb.BuildOrder.PackOverlay

  @callback catalog() :: term()
  @callback subscribe_catalog() :: :ok | {:error, term()}
  @callback unsubscribe_catalog(TrackerIdentity.repository()) :: :ok | {:error, term()}
  @callback subscribe_selected(TrackerIdentity.t()) :: :ok | {:error, term()}
  @callback unsubscribe_selected(TrackerIdentity.t()) :: :ok | {:error, term()}
  @callback selected(TrackerIdentity.t()) :: term()
  @callback demand(TrackerIdentity.t()) :: term()
  @callback refresh(TrackerIdentity.t()) :: term()
  @callback refresh_catalog() :: term()
  @callback release(TrackerIdentity.t()) :: term()
  @callback subscribe_sources() :: :ok | {:error, term()}
  @callback load_runtime_sources() :: %{activity: term(), execution: term()}
  @callback load_sources() :: %{activity: term(), execution: term(), adhoc: term()}
  @callback subscribe_context(TrackerIdentity.t()) :: :ok | {:error, term()}
  @callback unsubscribe_context(TrackerIdentity.t()) :: :ok | {:error, term()}
  @callback load_context(TrackerIdentity.t()) :: %{detail: term(), history: term()}

  @spec catalog(keyword()) :: term()
  def catalog(opts \\ []), do: call(dependency(opts, :graph_projection, GraphProjection), :catalog, []) |> PackOverlay.catalog()

  @spec subscribe_catalog(keyword()) :: :ok | {:error, term()}
  def subscribe_catalog(opts \\ []),
    do: call(dependency(opts, :graph_projection, GraphProjection), :subscribe_catalog, [])

  @spec unsubscribe_catalog(TrackerIdentity.repository(), keyword()) :: :ok | {:error, term()}
  def unsubscribe_catalog(repository, opts \\ []) do
    projection = dependency(opts, :graph_projection, GraphProjection)
    unsubscribe(opts).(call(projection, :catalog_topic, [repository]))
  end

  @spec subscribe_selected(TrackerIdentity.t(), keyword()) :: :ok | {:error, term()}
  def subscribe_selected(identity, opts \\ []),
    do: call(dependency(opts, :graph_projection, GraphProjection), :subscribe_selected, [identity])

  @spec unsubscribe_selected(TrackerIdentity.t(), keyword()) :: :ok | {:error, term()}
  def unsubscribe_selected(identity, opts \\ []) do
    projection = dependency(opts, :graph_projection, GraphProjection)
    unsubscribe(opts).(call(projection, :selected_topic, [identity]))
  end

  @spec selected(TrackerIdentity.t(), keyword()) :: term()
  def selected(identity, opts \\ []) do
    projection = dependency(opts, :graph_projection, GraphProjection)
    live = call(projection, :selected, [identity])
    PackOverlay.selected(identity, cached_root(live, projection))
  end

  defp cached_root({:ok, %Snapshot{data: %SelectedRoot{}}} = live, _projection), do: live

  defp cached_root({:ok, %Snapshot{} = snapshot}, projection),
    do: {:ok, CachedRoot.project(snapshot, call(projection, :catalog, []))}

  defp cached_root(live, _projection), do: live

  @spec demand(TrackerIdentity.t(), keyword()) :: term()
  def demand(identity, opts \\ []) do
    projection = dependency(opts, :graph_projection, GraphProjection)
    live = call(projection, :demand, [identity])
    merged = PackOverlay.selected(identity, live)
    if cold_pack?(live, merged), do: call(projection, :refresh, [identity])
    merged
  end

  defp cold_pack?({:ok, %{data: nil}}, {:ok, %{data: data}}), do: not is_nil(data)
  defp cold_pack?(_live, _merged), do: false

  @spec refresh(TrackerIdentity.t(), keyword()) :: term()
  def refresh(identity, opts \\ []),
    do: call(dependency(opts, :graph_projection, GraphProjection), :refresh, [identity])

  @spec refresh_catalog(keyword()) :: term()
  def refresh_catalog(opts \\ []),
    do: call(dependency(opts, :graph_projection, GraphProjection), :refresh_catalog, [])

  @spec release(TrackerIdentity.t(), keyword()) :: term()
  def release(identity, opts \\ []),
    do: call(dependency(opts, :graph_projection, GraphProjection), :release, [identity])

  @spec subscribe_sources(keyword()) :: :ok | {:error, term()}
  def subscribe_sources(opts \\ []) do
    with :ok <- call(dependency(opts, :ticket_activity, TicketActivity), :subscribe, []),
         :ok <- call(dependency(opts, :agent_pubsub, AgentPubSub), :subscribe_running, []),
         :ok <- call(dependency(opts, :adhoc_source, AdHocSource), :subscribe, []),
         :ok <- CurrentRunMembership.subscribe(),
         do: PackStatus.subscribe()
  end

  @spec load_sources(keyword()) :: %{activity: term(), execution: term(), adhoc: term()}
  def load_sources(opts \\ []) do
    Map.put(load_runtime_sources(opts), :adhoc, call(dependency(opts, :adhoc_source, AdHocSource), :snapshot, []))
  end

  @spec load_runtime_sources(keyword()) :: %{activity: term(), execution: term()}
  def load_runtime_sources(opts \\ []) do
    %{
      activity: call(dependency(opts, :ticket_activity, TicketActivity), :snapshots, []),
      execution: call(dependency(opts, :status_report, StatusReport), :snapshot_api, [])
    }
  end

  @spec subscribe_context(TrackerIdentity.t(), keyword()) :: :ok | {:error, term()}
  def subscribe_context(identity, opts \\ []) do
    with :ok <- call(dependency(opts, :ticket_detail_coordinator, TicketDetailCoordinator), :subscribe, [identity]),
         do: call(dependency(opts, :ticket_history_provider, TicketHistoryProvider), :subscribe, [identity])
  end

  @spec unsubscribe_context(TrackerIdentity.t(), keyword()) :: :ok | {:error, term()}
  def unsubscribe_context(identity, opts \\ []) do
    detail = dependency(opts, :ticket_detail_coordinator, TicketDetailCoordinator)
    history = dependency(opts, :ticket_history_provider, TicketHistoryProvider)
    unsubscribe = unsubscribe(opts)

    [
      unsubscribe.(call(detail, :topic, [identity])),
      unsubscribe.(call(history, :topic, [identity]))
    ]
    |> first_error()
  end

  @spec cached_ticket_detail(TrackerIdentity.t()) :: term()
  defdelegate cached_ticket_detail(identity), to: CachedSnapshot, as: :read

  @spec ticket_resource_key(TrackerIdentity.t()) :: Aiur.GitHub.Access.key() | nil
  defdelegate ticket_resource_key(identity), to: CachedSnapshot, as: :key

  @spec load_context(TrackerIdentity.t(), keyword()) :: %{detail: term(), history: term()}
  def load_context(identity, opts \\ []) do
    %{
      detail: call(dependency(opts, :ticket_detail_coordinator, TicketDetailCoordinator), :request, [identity]),
      history: call(dependency(opts, :ticket_history_provider, TicketHistoryProvider), :request, [identity])
    }
  end

  defp dependency(opts, name, default), do: Keyword.get(opts, name, default)
  defp call(module, function, args), do: apply(module, function, args)

  defp unsubscribe(opts) do
    Keyword.get(opts, :unsubscribe, fn topic -> Phoenix.PubSub.unsubscribe(Aiur.PubSub, topic) end)
  end

  defp first_error(results) do
    Enum.find(results, :ok, &(&1 != :ok))
  end
end

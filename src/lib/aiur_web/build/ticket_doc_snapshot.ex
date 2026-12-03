defmodule AiurWeb.Build.TicketDocSnapshot do
  @moduledoc false

  alias Aiur.BuildOrder.{Settings, TicketDetail}
  alias Aiur.BuildOrder.TicketDetail.{Failure, State}
  alias Aiur.GitHub.Access
  alias Aiur.TrackerIdentity

  @spec key(TrackerIdentity.t()) :: Aiur.GitHub.ResourceStore.key() | nil
  def key(%TrackerIdentity{} = identity), do: Access.key(:issue, identity.owner, identity.repository, identity.identifier)

  @spec read(TrackerIdentity.t(), keyword()) :: {:ok, State.t()} | {:error, Failure.t()}
  def read(identity, opts \\ []) do
    with {:ok, identity, _repository} <- TicketDetail.fetchable_identity(identity, opts),
         {:ok, record} <- Access.fetch_resource(key(identity)),
         {:ok, observed} <- DateTime.from_unix(record.full_body_at_ms || record.fetched_at_ms, :millisecond),
         settings = Keyword.get_lazy(opts, :settings, &Settings.build_order_ticket_detail_coordinator_options/0),
         {:ok, detail} <- TicketDetail.snapshot(identity, record.data, Keyword.merge(settings, now: observed, relationships: :unobserved)) do
      now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
      health = if DateTime.diff(now, observed, :millisecond) > settings[:freshness_ms], do: :stale, else: :healthy
      {:ok, %State{identity: identity, generation: :unknown, health: health, detail: detail, last_success_at: observed}}
    else
      {:error, %Failure{}} = failure -> failure
      _ -> {:error, %Failure{kind: :cache_miss}}
    end
  end
end

defmodule Aiur.Orchestrator.UnlabelledSupply do
  @moduledoc "Names open GitHub issues missing dispatch labels when ready work runs out."

  alias Aiur.BuildOrder.CatalogStore
  alias Aiur.Executor.HealthPolicy
  alias Aiur.GitHub.{Access, OpenIssueSnapshot}
  alias Aiur.Issue
  alias Aiur.Orchestrator.DispatchPolicy.Epic
  alias Aiur.Orchestrator.IssueSync.AttentionSnapshot
  alias Aiur.Orchestrator.{PauseGuard, Slots, State}
  alias Aiur.Signal

  @topic "system.dispatch.unlabelled_supply"

  @spec observe(State.t(), [Issue.t()], keyword()) :: :ok
  def observe(state, ready, opts \\ []) do
    snapshot = Keyword.get(opts, :snapshot, &open_issue_rows/1)
    active? = Keyword.get(opts, :active?, &AttentionSnapshot.active_system_attention?/1)
    emit = Keyword.get(opts, :emit, &Signal.alert/2)

    if Keyword.get_lazy(opts, :github?, fn -> Aiur.Config.tracker_kind() == "github" end) do
      transition(tickets(state, ready, snapshot), active?.(@topic), emit)
    end

    :ok
  end

  defp tickets(state, ready, snapshot) do
    cond do
      PauseGuard.paused?(state) -> :unavailable
      ready != [] or Slots.available_slots(state) <= 0 -> {:ok, []}
      true -> read_tickets(snapshot)
    end
  end

  defp read_tickets(snapshot) do
    with {:ok, listing, _observed_at} <- snapshot.(max(60_000, Aiur.Config.poll_interval_seconds() * 2_000)) do
      rows = for %{id: id, labels: labels} = row <- listing, not parent_issue?(row), do: {id, labels || []}
      HealthPolicy.unlabelled_tickets(rows, Aiur.GitHub.Config.label_prefix())
    end
  end

  defp open_issue_rows(max_age_ms) do
    with {:ok, {owner, name}} <- Access.parse_repo(), do: OpenIssueSnapshot.fetch_issue_rows(owner, name, max_age_ms)
  end

  defp parent_issue?(row) do
    labels = row.labels || []
    CatalogStore.root_label() in labels or Epic.issue?(struct(Issue, row)) or Regex.match?(~r/(^BO:|epic:)/i, row.title || "")
  end

  defp transition({:ok, [first | rest]}, false, emit) do
    tickets = [first | rest]
    message = "Open tickets without an agent:* label (#{length(tickets)}): #{Enum.map_join(tickets, ", ", &("#" <> &1))}. See the aiur-run skill."
    emit.(@topic, message: message, reason: message, needs_attention: true, durable: true, exchange_payload: %{tickets: tickets, count: length(tickets)})
  end

  defp transition({:ok, []}, true, emit) do
    message = "Unlabelled ticket supply is no longer blocking idle slots."
    emit.(@topic <> ".resolved", message: message, needs_attention: false, durable: true)
  end

  defp transition(_unknown_or_unchanged, _active?, _emit), do: :ok
end

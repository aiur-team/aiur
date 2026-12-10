defmodule Aiur.ProviderMeterProjection.AccountSummary do
  @moduledoc """
  When an observation may replace another, where one is a per-account summary
  (`source: :usage_api`). Only providers polled per account publish those; a lone
  Codex account never does.
  """

  alias Aiur.Accounts.UsageReadings
  alias Aiur.ProviderMeterSnapshot

  @doc "Whether `snapshot` replaces `previous`."
  @spec replaces?(:claude | :codex, ProviderMeterSnapshot.t(), ProviderMeterSnapshot.t()) :: boolean()
  def replaces?(_provider, %{source: :usage_api} = previous, %{source: :usage_api} = snapshot),
    do: DateTime.compare(ingested_at(snapshot), ingested_at(previous)) != :lt

  def replaces?(_provider, _session, %{source: :usage_api}), do: true

  # Session standings cannot change the subject of the Claude summary.
  def replaces?(:claude, _summary, _session), do: false

  # Codex sessions do report percentages, so they take over once the summary stops
  # being polled (for example after the second account is logged out).
  def replaces?(:codex, previous, session),
    do: DateTime.diff(session.observed_at, ingested_at(previous)) > UsageReadings.max_reading_age_seconds()

  defp ingested_at(snapshot), do: snapshot.ingested_at || snapshot.observed_at
end

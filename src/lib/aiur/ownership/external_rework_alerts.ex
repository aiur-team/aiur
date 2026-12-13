defmodule Aiur.Ownership.ExternalReworkAlerts do
  @moduledoc "Per-message attention for a rework delivery that needs reconciliation."

  @spec emit(String.t(), String.t(), pos_integer(), pos_integer(), keyword()) :: :ok | {:error, term()}
  def emit(repo, ticket, epoch, id, opts \\ []) do
    message = "Rework #{id} for #{repo}##{ticket} may already have been delivered. Inspect claim list and resolve it before replaying."

    Keyword.get(opts, :emit_fun, &Aiur.Alerts.emit_system/2).(topic(repo, ticket, id),
      message: message,
      issue: ticket,
      needs_attention: true,
      severity: "warning",
      dedup_key: {:rework_uncertain, repo, ticket, id, epoch}
    )
  end

  @spec resolve(String.t(), String.t(), pos_integer(), keyword()) :: :ok | {:error, term()}
  def resolve(repo, ticket, id, opts \\ []) do
    Keyword.get(opts, :emit_fun, &Aiur.Alerts.emit_system/2).(topic(repo, ticket, id) <> ".resolved",
      message: "Rework #{id} for #{repo}##{ticket} was reconciled.",
      issue: ticket,
      needs_attention: false,
      severity: "info",
      sound: false
    )
  end

  defp topic(repo, ticket, id) do
    hash = :crypto.hash(:sha256, String.downcase(repo)) |> Base.encode16(case: :lower) |> binary_part(0, 12)
    "system.ownership.rework_uncertain.#{hash}.#{ticket}.#{id}"
  end
end

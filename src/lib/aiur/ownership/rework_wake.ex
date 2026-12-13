defmodule Aiur.Ownership.ReworkWake do
  @moduledoc false

  alias Aiur.Orchestrator.{OverrideRecovery, PauseResume}

  @spec resume(String.t(), keyword()) :: :ok | {:error, term()}
  def resume(ticket, opts \\ []) do
    default = fn id ->
      case opts[:server] do
        nil -> PauseResume.resume_agent(id)
        server -> PauseResume.resume_agent(server, id)
      end
    end

    case Keyword.get(opts, :resume_fun, default).(ticket) do
      {:ok, _} ->
        :ok

      {:error, :globally_paused} ->
        Keyword.get(opts, :deferred_fun, &deferred/1).(ticket)
        :ok

      {:error, reason} ->
        if OverrideRecovery.capacity?(reason), do: :ok, else: {:error, {:resume_failed, reason}}
    end
  end

  defp deferred(ticket) do
    Aiur.Alerts.emit_system("system.ownership.rework_resume_deferred",
      issue: ticket,
      message: "Rework is queued while dispatch is paused. After resuming dispatch, resume this ticket if its worker remains individually paused.",
      dedup_key: {:rework_resume_deferred, ticket},
      needs_attention: true,
      severity: "warning"
    )
  end
end

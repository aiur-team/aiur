defmodule Aiur.Ownership.ReworkWake do
  @moduledoc false

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.{OverrideRecovery, PauseResume}

  @spec resume(String.t(), keyword()) :: :ok | {:error, term()}
  def resume(ticket, opts \\ []) do
    default = fn id ->
      case opts[:server] do
        nil -> PauseResume.resume_agent(id)
        server -> PauseResume.resume_agent(server, id)
      end
    end

    deferred = Keyword.get(opts, :deferred_fun, fn id -> deferred(id, opts) end)

    case Keyword.get(opts, :resume_fun, default).(ticket) do
      {:ok, _} ->
        :ok

      {:error, :globally_paused} ->
        deferred.(ticket)
        :ok

      {:error, reason} ->
        if OverrideRecovery.capacity?(reason), do: :ok, else: {:error, {:resume_failed, reason}}
    end
  end

  defp deferred(ticket, opts) do
    repo = Keyword.get_lazy(opts, :repo, &GitHubConfig.repo/0) || "unknown"
    hash = :crypto.hash(:sha256, String.downcase(repo)) |> Base.encode16(case: :lower) |> binary_part(0, 12)

    Keyword.get(opts, :emit_fun, &Aiur.Alerts.emit_system/2).("system.ownership.rework_resume_deferred.#{hash}.#{ticket}",
      issue: ticket,
      message: "Rework is queued while dispatch is paused. After resuming dispatch, resume this ticket if its worker remains individually paused.",
      dedup_key: {:rework_resume_deferred, repo, ticket},
      needs_attention: true,
      severity: "warning"
    )
  end
end
